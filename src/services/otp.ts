import { getCollections } from '../db';

export interface OTPConfig {
  length?: number;
  expirationMinutes?: number;
  maxAttempts?: number;
  windowMinutes?: number;
}

export interface OTPResult {
  code: string;
  expiresAt: Date;
}

export interface OTPVerifyResult {
  success: boolean;
  error?: string;
}

const DEFAULT_CONFIG: Required<OTPConfig> = {
  length: 6,
  expirationMinutes: 10,
  maxAttempts: 3,
  windowMinutes: 10,
};

/**
 * Génère un code OTP aléatoire
 */
export function generateOTPCode(length: number = DEFAULT_CONFIG.length): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += Math.floor(Math.random() * 10).toString();
  }
  return code;
}

/**
 * Crée et stocke un nouveau code OTP pour un utilisateur
 */
export async function createOTP(
  userId: string,
  config: OTPConfig = {}
): Promise<OTPResult> {
  const finalConfig = { ...DEFAULT_CONFIG, ...config };
  const collections = await getCollections();

  const code = generateOTPCode(finalConfig.length);
  const expiresAt = new Date(Date.now() + finalConfig.expirationMinutes * 60 * 1000);

  // Stocker OTP dans la BD
  await collections.users.updateOne(
    { _id: userId },
    {
      $set: {
        otpCode: code,
        otpExpiresAt: expiresAt,
        otpAttempts: 0,
        otpLastAttemptAt: null,
      },
    }
  );

  return { code, expiresAt };
}

/**
 * Vérifie un code OTP
 */
export async function verifyOTP(
  userId: string,
  code: string,
  config: OTPConfig = {}
): Promise<OTPVerifyResult> {
  const finalConfig = { ...DEFAULT_CONFIG, ...config };
  const collections = await getCollections();
  const now = new Date();

  // Récupérer l'utilisateur
  const user = await collections.users.findOne({ _id: userId });
  if (!user) {
    return { success: false, error: 'User not found' };
  }

  // Vérifier si OTP a expiré
  if (!user.otpExpiresAt || user.otpExpiresAt < now) {
    return { success: false, error: 'OTP has expired' };
  }

  // Vérifier si max attempts dépassé (rate limiting local)
  if (user.otpLastAttemptAt) {
    const windowStart = new Date(now.getTime() - finalConfig.windowMinutes * 60 * 1000);
    if (user.otpLastAttemptAt > windowStart) {
      // On est dans la fenêtre, vérifier les attempts
      if (user.otpAttempts >= finalConfig.maxAttempts) {
        return { success: false, error: 'Too many OTP attempts. Please request a new code.' };
      }
    } else {
      // Fenêtre expirée, reset attempts
      await collections.users.updateOne(
        { _id: userId },
        { $set: { otpAttempts: 0, otpLastAttemptAt: null } }
      );
    }
  }

  // Vérifier le code
  if (user.otpCode !== code) {
    // Incrémenter les tentatives échouées
    await collections.users.updateOne(
      { _id: userId },
      {
        $inc: { otpAttempts: 1 },
        $set: { otpLastAttemptAt: now },
      }
    );
    return { success: false, error: 'Invalid OTP code' };
  }

  // OTP valide - nettoyer les données temporaires
  await collections.users.updateOne(
    { _id: userId },
    {
      $set: {
        otpCode: null,
        otpExpiresAt: null,
        otpAttempts: 0,
        otpLastAttemptAt: null,
      },
    }
  );

  return { success: true };
}

/**
 * Invalide OTP actuel (par ex après vérification)
 */
export async function invalidateOTP(userId: string): Promise<void> {
  const collections = await getCollections();
  await collections.users.updateOne(
    { _id: userId },
    {
      $set: {
        otpCode: null,
        otpExpiresAt: null,
        otpAttempts: 0,
        otpLastAttemptAt: null,
      },
    }
  );
}

/**
 * Récupère les infos OTP d'un utilisateur (pour debug en dev)
 */
export async function getOTPInfo(userId: string): Promise<{
  hasActiveOTP: boolean;
  expiresAt?: Date;
  attempts: number;
  createdAt?: Date;
} | null> {
  const collections = await getCollections();
  const user = await collections.users.findOne({ _id: userId });

  if (!user) return null;

  const now = new Date();
  const hasActiveOTP: boolean = !!(user.otpCode && user.otpExpiresAt && user.otpExpiresAt > now);

  return {
    hasActiveOTP,
    expiresAt: user.otpExpiresAt || undefined,
    attempts: user.otpAttempts || 0,
    createdAt: user.updatedAt,
  };
}
