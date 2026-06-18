// @ts-nocheck
import { createClient } from '@supabase/supabase-js';
import env from '../config';

const supabase = createClient(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!);
const BUCKET = env.SUPABASE_CV_BUCKET;

const SIGNED_URL_TTL = 60 * 60 * 24 * 7; // 7 days in seconds

/**
 * Upload a PDF buffer to Supabase Storage (private bucket) and return a signed URL.
 * Uses upsert so the same path overwrites the previous file.
 */
export async function uploadCvAndGetSignedUrl(
  buffer: Buffer,
  storagePath: string,
  expiresInSeconds = SIGNED_URL_TTL
): Promise<string> {
  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(storagePath, buffer, { contentType: 'application/pdf', upsert: true });

  if (uploadError) {
    throw new Error(`Supabase upload failed: ${uploadError.message}`);
  }

  return createSignedUrl(storagePath, expiresInSeconds);
}

/**
 * Re-generate a fresh signed URL for an already-uploaded path.
 * Call this when the stored URL approaches expiry (after ~6 days).
 */
export async function refreshSignedUrl(
  storagePath: string,
  expiresInSeconds = SIGNED_URL_TTL
): Promise<string> {
  return createSignedUrl(storagePath, expiresInSeconds);
}

async function createSignedUrl(storagePath: string, expiresInSeconds: number): Promise<string> {
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new Error(`Supabase signed URL failed: ${error?.message ?? 'unknown error'}`);
  }

  return data.signedUrl;
}
