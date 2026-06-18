// @ts-nocheck
import { v2 as cloudinary } from 'cloudinary';
import env from '../config';

if (!env.CLOUDINARY_URL) {
  console.warn("⚠️  [Cloudinary] CLOUDINARY_URL manquant — l'upload d'avatar échouera.");
} else {
  // Le SDK Cloudinary parse automatiquement cloudinary://KEY:SECRET@CLOUD_NAME
  cloudinary.config({ cloudinary_url: env.CLOUDINARY_URL, secure: true });
  console.log('✅ [Cloudinary] Initialisé via CLOUDINARY_URL');
}

/**
 * Upload un avatar vers Cloudinary et retourne l'URL publique optimisée.
 * L'image est stockée dans le dossier `asuka/avatars/<userId>` avec upsert
 * (même public_id → remplace l'ancienne photo sans créer de doublon).
 */
export async function uploadAvatarToCloudinary(
  buffer: Buffer,
  userId: string,
  mimeType: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const publicId = `asuka/avatars/${userId}`;

    const uploadStream = cloudinary.uploader.upload_stream(
      {
        public_id: publicId,
        overwrite: true,
        resource_type: 'image',
        format: 'jpg',          // JPEG — seul format garanti compatible PDFKit
        transformation: [
          { width: 400, height: 400, crop: 'fill', gravity: 'face' },
          { quality: 'auto' },
        ],
      },
      (error: any, result: any) => {
        if (error) return reject(error);
        if (!result?.secure_url) return reject(new Error('Cloudinary upload returned no URL'));
        resolve(result.secure_url);
      }
    );

    uploadStream.end(buffer);
  });
}
