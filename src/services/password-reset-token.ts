/**
 * Service de gestion des tokens de réinitialisation de mot de passe
 * 
 * Génère et valide les tokens pour les liens de réinitialisation
 */

import jwt from 'jsonwebtoken';
import env from '../config';

export interface PasswordResetToken {
  email: string;
  userId: string;
  iat: number;
  exp: number;
}

/**
 * Génère un token JWT pour la réinitialisation de mot de passe
 * Token d'une durée de 1 heure
 */
export function generatePasswordResetToken(
  userId: string,
  email: string,
  expiresIn: string = '1h'
): string {
  if (!env.JWT_SECRET) {
    throw new Error('JWT_SECRET not configured');
  }

  const payload = {
    email,
    userId,
    type: 'password_reset',
  };

  return jwt.sign(payload, env.JWT_SECRET, { expiresIn } as any);
}

/**
 * Valide et decode un token de réinitialisation de mot de passe
 */
export function verifyPasswordResetToken(token: string): PasswordResetToken | null {
  try {
    if (!env.JWT_SECRET) {
      throw new Error('JWT_SECRET not configured');
    }

    const secret: string = env.JWT_SECRET;
    const decoded = jwt.verify(token, secret) as any;

    // Vérifier que c'est bien un token de réinitialisation
    if (decoded.type !== 'password_reset') {
      return null;
    }

    return {
      email: decoded.email,
      userId: decoded.userId,
      iat: decoded.iat,
      exp: decoded.exp,
    };
  } catch (error) {
    // Token invalide ou expiré
    return null;
  }
}

/**
 * Génère une URL de réinitialisation de mot de passe
 */
export function generatePasswordResetLink(
  userId: string,
  email: string,
  frontendUrl: string = env.FRONTEND_URL || 'http://localhost:5173'
): { token: string; link: string } {
  const token = generatePasswordResetToken(userId, email);
  const link = `${frontendUrl}/auth/reset-password?token=${encodeURIComponent(token)}`;

  return { token, link };
}
