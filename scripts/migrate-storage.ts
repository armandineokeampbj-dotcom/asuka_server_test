// scripts/migrate-storage.ts
// Migration script to move files from Supabase Storage to MongoDB GridFS

import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config();

const API_BASE = process.env.API_URL || "http://localhost:3000";
const JWT_TOKEN = process.env.MIGRATION_TOKEN; // Set this to a valid admin token

interface FileToMigrate {
  userId: string;
  type: "avatar" | "cv";
  supabaseUrl: string;
  filename: string;
}

async function migrateFile(file: FileToMigrate, fileBuffer: Buffer): Promise<boolean> {
  try {
    const formData = new FormData();
    const blob = new Blob([fileBuffer], { type: "application/octet-stream" });
    formData.append("file", blob, file.filename);

    const response = await fetch(`${API_BASE}/api/storage/upload`, {
      method: "POST",
      headers: {
        ...(JWT_TOKEN && { Authorization: `Bearer ${JWT_TOKEN}` }),
      },
      body: formData,
    });

    if (!response.ok) {
      console.error(`Failed to migrate ${file.filename}:`, response.statusText);
      return false;
    }

    const { fileId, url } = await response.json();
    console.log(`✅ Migrated ${file.filename} → ${fileId}`);

    // Update user profile with new URL
    const updateField = file.type === "avatar" ? "avatarUrl" : "cvUrl";
    await fetch(`${API_BASE}/api/profile/${file.userId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...(JWT_TOKEN && { Authorization: `Bearer ${JWT_TOKEN}` }),
      },
      body: JSON.stringify({
        [updateField]: url,
      }),
    });

    return true;
  } catch (err) {
    console.error(`Error migrating ${file.filename}:`, err);
    return false;
  }
}

async function runMigration() {
  console.log("🚀 Starting storage migration from Supabase to MongoDB GridFS...\n");

  if (!JWT_TOKEN) {
    console.error("❌ MIGRATION_TOKEN env var not set. Cannot proceed.");
    process.exit(1);
  }

  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI!);
    console.log("✅ Connected to MongoDB\n");

    // Get all users with avatar_url or cv_url from Supabase
    const db = mongoose.connection.db!;
    const usersCollection = db.collection("users");

    const usersWithFiles = await usersCollection
      .find({
        $or: [
          { avatarUrl: { $exists: true, $ne: null, $regex: "supabase" } },
          { cvUrl: { $exists: true, $ne: null, $regex: "supabase" } },
        ],
      })
      .toArray();

    console.log(`Found ${usersWithFiles.length} users with Supabase files to migrate\n`);

    let migratedCount = 0;
    let failedCount = 0;

    for (const user of usersWithFiles) {
      // Migrate avatar
      if (user.avatarUrl?.includes("supabase")) {
        try {
          const response = await fetch(user.avatarUrl);
          const buffer = await response.arrayBuffer();
          const success = await migrateFile(
            {
              userId: user._id.toString(),
              type: "avatar",
              supabaseUrl: user.avatarUrl,
              filename: `avatar-${user._id}`,
            },
            Buffer.from(buffer)
          );
          if (success) migratedCount++;
          else failedCount++;
        } catch (err) {
          console.error(`Error downloading avatar for ${user._id}:`, err);
          failedCount++;
        }
      }

      // Migrate CV
      if (user.cvUrl?.includes("supabase")) {
        try {
          const response = await fetch(user.cvUrl);
          const buffer = await response.arrayBuffer();
          const success = await migrateFile(
            {
              userId: user._id.toString(),
              type: "cv",
              supabaseUrl: user.cvUrl,
              filename: `cv-${user._id}`,
            },
            Buffer.from(buffer)
          );
          if (success) migratedCount++;
          else failedCount++;
        } catch (err) {
          console.error(`Error downloading CV for ${user._id}:`, err);
          failedCount++;
        }
      }
    }

    console.log(`\n✅ Migration complete!`);
    console.log(`   Migrated: ${migratedCount}`);
    console.log(`   Failed: ${failedCount}`);

    await mongoose.disconnect();
    process.exit(failedCount > 0 ? 1 : 0);
  } catch (err) {
    console.error("❌ Migration error:", err);
    process.exit(1);
  }
}

runMigration();
