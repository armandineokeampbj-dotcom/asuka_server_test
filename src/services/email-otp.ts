/**
 * Service de gestion des OTP email
 *
 * Similaire à otp.ts mais spécifiquement pour les OTP par email
 * Utilise le cryptage pour hasher les codes OTP en base de données
 */

import { getCollections } from '../db';
import crypto from 'crypto';

export interface EmailOTPConfig {
  length?: number;
  expirationMinutes?: number;
  maxAttempts?: number;
  windowMinutes?: number;
}

export interface EmailOTPResult {
  code: string;
  expiresAt: Date;
}

export interface EmailOTPVerifyResult {
  success: boolean;
  error?: string;
}

const DEFAULT_CONFIG: Required<EmailOTPConfig> = {
  length: 6,
  expirationMinutes: 10,
  maxAttempts: 3,
  windowMinutes: 10,
};

/**
 * Génère un code OTP aléatoire (6 chiffres)
 */
export function generateEmailOTPCode(length: number = DEFAULT_CONFIG.length): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += Math.floor(Math.random() * 10).toString();
  }
  return code;
}

/**
 * Hash un code OTP avec crypto
 * Utilise SHA256 pour plus de sécurité
 */
function hashOTPCode(code: string): string {
  return crypto.createHash('sha256').update(code).digest('hex');
}

/**
 * Crée et stocke un nouveau code OTP email pour un utilisateur
 *
 * @param email Email de l'utilisateur
 * @param config Configuration OTP
 * @returns Code OTP généré (en clair) et date d'expiration
 */
export async function createEmailOTP(
  email: string,
  config: EmailOTPConfig = {}
): Promise<EmailOTPResult> {
  const finalConfig = { ...DEFAULT_CONFIG, ...config };
  const collections = await getCollections();

  const code = generateEmailOTPCode(finalConfig.length);
  const hashedCode = hashOTPCode(code);
  const expiresAt = new Date(Date.now() + finalConfig.expirationMinutes * 60 * 1000);

  // Stocker OTP hashé en BD
  await collections.users.updateOne(
    { email },
    {
      $set: {
        emailOtpCode: hashedCode,
        emailOtpExpiresAt: expiresAt,
        emailOtpAttempts: 0,
        emailOtpLastAttemptAt: null,
      },
    }
  );

  // Retourner le code en clair (pour l'email)
  return { code, expiresAt };
}

/**
 * Vérifie un code OTP email
 *
 * @param email Email de l'utilisateur
 * @param code Code OTP en clair (à hasher pour comparaison)
 * @param config Configuration OTP
 * @returns Résultat de vérification
 */
export async function verifyEmailOTP(
  email: string,
  code: string,
  config: EmailOTPConfig = {}
): Promise<EmailOTPVerifyResult> {
  const finalConfig = { ...DEFAULT_CONFIG, ...config };
  const collections = await getCollections();
  const now = new Date();

  // Récupérer l'utilisateur
  const user = await collections.users.findOne({ email });
  if (!user) {
    return { success: false, error: 'User not found' };
  }

  // Vérifier si OTP a expiré
  if (!user.emailOtpExpiresAt || user.emailOtpExpiresAt < now) {
    return { success: false, error: 'OTP has expired' };
  }

  // Vérifier si max attempts dépassé (rate limiting local)
  if (user.emailOtpLastAttemptAt) {
    const windowStart = new Date(now.getTime() - finalConfig.windowMinutes * 60 * 1000);
    if (user.emailOtpLastAttemptAt > windowStart) {
      // On est dans la fenêtre, vérifier les attempts
      if (user.emailOtpAttempts >= finalConfig.maxAttempts) {
        return { success: false, error: 'Too many OTP attempts. Please request a new code.' };
      }
    } else {
      // Fenêtre expirée, reset attempts
      await collections.users.updateOne(
        { email },
        {
          $set: {
            emailOtpAttempts: 0,
            emailOtpLastAttemptAt: null,
          },
        }
      );
    }
  }

  // Hash le code fourni pour comparaison
  const hashedProvidedCode = hashOTPCode(code);

  // Comparer les codes hashés
  if (hashedProvidedCode !== user.emailOtpCode) {
    // Incrémenter les tentatives échouées
    const newAttempts = (user.emailOtpAttempts || 0) + 1;
    await collections.users.updateOne(
      { email },
      {
        $set: {
          emailOtpAttempts: newAttempts,
          emailOtpLastAttemptAt: now,
        },
      }
    );

    const remainingAttempts = finalConfig.maxAttempts - newAttempts;
    if (remainingAttempts <= 0) {
      return { success: false, error: 'Too many OTP attempts. Please request a new code.' };
    }

    return { success: false, error: `Invalid OTP. ${remainingAttempts} attempts remaining.` };
  }

  // OTP est valide, l'invalider en BD (le marquer comme utilisé)
  await collections.users.updateOne(
    { email },
    {
      $set: {
        emailOtpCode: null,
        emailOtpExpiresAt: null,
        emailOtpAttempts: 0,
        emailOtpLastAttemptAt: null,
      },
    }
  );

  return { success: true };
}

/**
 * Invalide le code OTP d'un utilisateur
 *
 * @param email Email de l'utilisateur
 */
export async function invalidateEmailOTP(email: string): Promise<void> {
  const collections = await getCollections();

  await collections.users.updateOne(
    { email },
    {
      $set: {
        emailOtpCode: null,
        emailOtpExpiresAt: null,
        emailOtpAttempts: 0,
        emailOtpLastAttemptAt: null,
      },
    }
  );
}
