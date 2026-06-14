import mongoose from "mongoose";
import { Router, Request, Response } from "express";
import multer from "multer";
import crypto from "crypto";
import { authenticate, AuthRequest } from "../middleware/auth";
import { getCollections, connectDB } from "../db";

const router = Router();

// Configure multer for memory storage (will save to MongoDB)
const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
  fileFilter: (req: any, file: any, cb: any) => {
    const allowed = [
      "image/jpeg", "image/png", "image/webp", "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/msword",
      "text/plain",
    ];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("File type not allowed"));
    }
  }
});

// Create a GridFS bucket for storing files in MongoDB
let bucket: mongoose.mongo.GridFSBucket;

getCollections().then((collections) => {
  if (!bucket) {
    const db = mongoose.connection.db!;
    bucket = new mongoose.mongo.GridFSBucket(db, { bucketName: "files" });
  }
});

/**
 * POST /api/storage/upload
 * Upload a file and store in MongoDB GridFS
 * Returns: { fileId, url, filename, size }
 */
router.post("/upload", authenticate, upload.single("file"), async (req: AuthRequest, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file provided" });
    }

    const userId = req.user!.id;
    const filename = `${userId}-${Date.now()}-${req.file.originalname}`;
    const metadata = {
      userId,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      uploadedAt: new Date(),
    };

    // Upload to GridFS
    const uploadStream = bucket.openUploadStream(filename, {
      metadata,
      contentType: req.file.mimetype,
    });

    uploadStream.end(req.file.buffer, () => {
      const fileId = uploadStream.id;
      const url = `/api/storage/download/${fileId}`;

      res.json({
        fileId: fileId.toString(),
        url,
        filename: req.file!.originalname,
        size: req.file!.size,
      });
    });

    uploadStream.on("error", (err) => {
      console.error("GridFS upload error:", err);
      return res.status(500).json({ error: "Upload failed" });
    });
  } catch (err: any) {
    console.error("Upload error:", err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/storage/download/:fileId
 * Download a file from MongoDB GridFS
 */
router.get("/download/:fileId", async (req: AuthRequest, res: Response) => {
  try {
    const { fileId } = req.params;

    // Validate ObjectId
    if (!mongoose.Types.ObjectId.isValid(fileId)) {
      return res.status(400).json({ error: "Invalid file ID" });
    }

    const downloadStream = bucket.openDownloadStream(new mongoose.Types.ObjectId(fileId));

    downloadStream.on("error", (err) => {
      console.error("GridFS download error:", err);
      res.status(404).json({ error: "File not found" });
    });

    downloadStream.on("file", (file) => {
      const isPdf = file.contentType === 'application/pdf';
      res.setHeader("Content-Type", file.contentType || "application/octet-stream");
      res.setHeader(
        "Content-Disposition",
        isPdf
          ? `attachment; filename="CV.pdf"`
          : `inline; filename="${file.metadata?.originalName || "file"}"`
      );
    });

    downloadStream.pipe(res);
  } catch (err: any) {
    console.error("Download error:", err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/storage/delete/:fileId
 * Delete a file from MongoDB GridFS (only by uploader)
 */
router.delete("/delete/:fileId", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { fileId } = req.params;
    const userId = req.user!.id;

    if (!mongoose.Types.ObjectId.isValid(fileId)) {
      return res.status(400).json({ error: "Invalid file ID" });
    }

    const objectId = new mongoose.Types.ObjectId(fileId);

    // Check if file belongs to user
    const files = await bucket.find({ _id: objectId }).toArray();
    if (files.length === 0) {
      return res.status(404).json({ error: "File not found" });
    }

    const file = files[0];
    if (file.metadata?.userId !== userId) {
      return res.status(403).json({ error: "Unauthorized" });
    }

    // Delete from GridFS
    await bucket.delete(objectId);
    res.json({ message: "File deleted" });
  } catch (err: any) {
    console.error("Delete error:", err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/storage/list
 * List all files for authenticated user
 */
router.get("/list", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;

    const files = await bucket
      .find({ "metadata.userId": userId })
      .toArray();

    const fileList = files.map((f) => ({
      fileId: f._id.toString(),
      originalName: f.metadata?.originalName,
      size: f.length,
      uploadedAt: f.uploadDate,
      url: `/api/storage/download/${f._id}`,
    }));

    res.json({ files: fileList });
  } catch (err: any) {
    console.error("List error:", err);
    res.status(500).json({ error: err.message });
  }
});

export const storageRoutes = router;

// ─── Shared helper ────────────────────────────────────────────────────────────
async function ensureBucket(): Promise<mongoose.mongo.GridFSBucket> {
  if (!bucket) {
    await connectDB();
    const db = mongoose.connection.db!;
    bucket = new mongoose.mongo.GridFSBucket(db, { bucketName: "files" });
  }
  return bucket;
}

export async function getFileBuffer(
  fileId: string
): Promise<{ buffer: Buffer; contentType: string; originalName: string }> {
  if (!mongoose.Types.ObjectId.isValid(fileId)) {
    throw new Error("Invalid file ID");
  }
  const b = await ensureBucket();
  const oid = new mongoose.Types.ObjectId(fileId);

  const files = await b.find({ _id: oid }).toArray();
  if (files.length === 0) throw new Error("File not found");
  const meta = files[0];

  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const stream = b.openDownloadStream(oid);
    stream.on("data", (c: Buffer) => chunks.push(c));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", reject);
  });

  return {
    buffer,
    contentType: meta.contentType || "application/octet-stream",
    originalName: (meta.metadata as any)?.originalName || "file",
  };
}
