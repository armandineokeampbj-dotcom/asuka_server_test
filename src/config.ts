/**
 * Environment Configuration
 * NOTE: dotenv/config is loaded in src/index.ts BEFORE this module is imported
 * Do NOT load dotenv here - it's already loaded
 */

// Validate NODE_ENV
const NODE_ENV = process.env.NODE_ENV;
if (!NODE_ENV) {
  throw new Error('❌ NODE_ENV is not set. Set it in your .env file');
}

if (!['development', 'production', 'test'].includes(NODE_ENV)) {
  throw new Error(`❌ NODE_ENV must be 'development', 'production', or 'test', got: ${NODE_ENV}`);
}

// Validate MONGODB_URI (REQUIRED)
const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) {
  throw new Error('❌ MONGODB_URI is not set. Set it in your .env file');
}

if (!MONGODB_URI.startsWith('mongodb://') && !MONGODB_URI.startsWith('mongodb+srv://')) {
  throw new Error('❌ MONGODB_URI must start with mongodb:// or mongodb+srv://');
}

// Validate JWT_SECRET (REQUIRED)
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('❌ JWT_SECRET is not set. Set it in your .env file');
}

if (JWT_SECRET.length < 32) {
  throw new Error('❌ JWT_SECRET must be at least 32 characters');
}

// Validate PORT (optional, defaults to 3001)
let PORT = 3001;
if (process.env.PORT) {
  const parsed = parseInt(process.env.PORT, 10);
  if (isNaN(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`❌ PORT must be a valid number between 1 and 65535, got: ${process.env.PORT}`);
  }
  PORT = parsed;
}

// Validate FRONTEND_URL (REQUIRED in production)
const FRONTEND_URL = process.env.FRONTEND_URL;
if (NODE_ENV === 'production' && !FRONTEND_URL) {
  throw new Error('❌ FRONTEND_URL is required in production. Set it in your .env file');
}

// Validate BREVO Configuration (for email OTP)
const BREVO_API_KEY = process.env.BREVO_API_KEY;
const BREVO_SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL;
const BREVO_SENDER_NAME = process.env.BREVO_SENDER_NAME || 'Asuka Platform';

// In production, Brevo must be configured
if (NODE_ENV === 'production' && !BREVO_API_KEY) {
  throw new Error('❌ BREVO_API_KEY is required in production for email OTP. Set it in your .env file');
}

if (NODE_ENV === 'production' && !BREVO_SENDER_EMAIL) {
  throw new Error('❌ BREVO_SENDER_EMAIL is required in production. Set it in your .env file');
}

// In development, log a warning if not configured
if (NODE_ENV === 'development' && !BREVO_API_KEY) {
  console.warn('⚠️  BREVO_API_KEY not configured. Email OTP will fail in development.');
}

// Validate Google Gen AI Configuration (REQUIRED)
const GOOGLE_GENAI_API_KEY = process.env.GOOGLE_GENAI_API_KEY;
if (!GOOGLE_GENAI_API_KEY) {
  throw new Error('❌ GOOGLE_GENAI_API_KEY is not set. Set it in your .env file');
}

// Validate Groq Configuration (optional but recommended for fallback)
// Si Groq n'est pas disponible, seul Gemini sera utilisé
const GROQ_API_KEY = process.env.GROQ_API_KEY;
if (!GROQ_API_KEY) {
  console.warn('⚠️  GROQ_API_KEY not configured. Groq fallback will not be available - only Gemini will be used.');
}

// LLM Model names (configurable to avoid redeployment on model changes)
// Groq alternatives: llama-3.1-8b-instant | llama-3.3-70b-versatile (default) | mixtral-8x7b-32768
const GROQ_MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
// Gemini alternatives: gemini-2.0-flash (default) | gemini-2.0-flash-lite | gemini-1.5-flash-latest | gemini-1.5-pro-latest
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.0-flash';

// Redis Configuration (optional for caching)
const REDIS_URL = process.env.REDIS_URL;
if (!REDIS_URL) {
  console.warn('⚠️  REDIS_URL not configured. Cache will be unavailable.');
}

// CV generation rate limit (optional, default: 1 per day per user)
const CV_DAILY_LIMIT = process.env.CV_DAILY_LIMIT ? parseInt(process.env.CV_DAILY_LIMIT, 10) : 1;
if (isNaN(CV_DAILY_LIMIT) || CV_DAILY_LIMIT < 1) {
  throw new Error('❌ CV_DAILY_LIMIT must be a positive integer');
}

// Supabase Storage Configuration (required for CV PDF upload)
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SUPABASE_CV_BUCKET = process.env.SUPABASE_CV_BUCKET || 'cvs';
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.warn('⚠️  Supabase not configured. CV PDF generation/upload will be unavailable. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
}

// Cloudinary Configuration (required for avatar upload)
// Accepts CLOUDINARY_URL (format: cloudinary://API_KEY:API_SECRET@CLOUD_NAME) — fourni par Cloudinary Dashboard
const CLOUDINARY_URL = process.env.CLOUDINARY_URL;
if (!CLOUDINARY_URL) {
  console.warn('⚠️  Cloudinary not configured. Avatar upload will be unavailable. Set CLOUDINARY_URL in .env');
}

// Log loaded configuration (mask sensitive data)
function maskUri(uri: string): string {
  if (!uri) return 'NOT_SET';
  try {
    const url = new URL(uri);
    return `${url.protocol}//${url.hostname}${url.pathname}`;
  } catch {
    return uri.substring(0, 50) + '...';
  }
}

console.log('🔧 Configuration loaded:');
console.log(`   NODE_ENV: ${NODE_ENV}`);
console.log(`   MONGODB_URI: ${MONGODB_URI ? '[CONFIGURED]' : '[NOT SET]'}`);
console.log(`   PORT: ${PORT}`);
console.log(`   JWT_SECRET: [REDACTED - ${JWT_SECRET.length} chars]`);
console.log(`   FRONTEND_URL: ${FRONTEND_URL || 'NOT_SET (defaults to localhost:5173)'}`);
console.log(`   BREVO_API_KEY: ${BREVO_API_KEY ? '[CONFIGURED]' : '[NOT SET]'}`);
console.log(`   BREVO_SENDER_EMAIL: ${BREVO_SENDER_EMAIL || '[NOT SET]'}`);
console.log(`   GOOGLE_GENAI_API_KEY: ${GOOGLE_GENAI_API_KEY ? '[CONFIGURED]' : '[NOT SET]'}`);
console.log(`   GROQ_API_KEY: ${GROQ_API_KEY ? '[CONFIGURED]' : '[NOT SET - Fallback to Gemini only]'}`);
console.log(`   GROQ_MODEL: ${GROQ_MODEL}`);
console.log(`   GEMINI_MODEL: ${GEMINI_MODEL}`);
console.log(`   REDIS_URL: ${REDIS_URL ? '[CONFIGURED]' : '[NOT SET]'}`);
console.log(`   CV_DAILY_LIMIT: ${CV_DAILY_LIMIT}`);
console.log(`   SUPABASE_URL: ${SUPABASE_URL ? '[CONFIGURED]' : '[NOT SET]'}`);
console.log(`   SUPABASE_SERVICE_ROLE_KEY: ${SUPABASE_SERVICE_ROLE_KEY ? '[CONFIGURED]' : '[NOT SET]'}`);
console.log(`   SUPABASE_CV_BUCKET: ${SUPABASE_CV_BUCKET}`);
console.log(`   CLOUDINARY_URL: ${CLOUDINARY_URL ? '[CONFIGURED]' : '[NOT SET]'}`);


const env = {
  NODE_ENV,
  MONGODB_URI,
  PORT,
  JWT_SECRET,
  FRONTEND_URL: FRONTEND_URL || 'http://localhost:5173',
  BREVO_API_KEY,
  BREVO_SENDER_EMAIL,
  BREVO_SENDER_NAME,
  GOOGLE_GENAI_API_KEY,
  GROQ_API_KEY,
  GROQ_MODEL,
  GEMINI_MODEL,
  REDIS_URL,
  CV_DAILY_LIMIT,
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
  SUPABASE_CV_BUCKET,
  CLOUDINARY_URL,
};

export default env;
