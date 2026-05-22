/**
 * Service de gestion des tokens de validation d'email
 * 
 * Génère et valide les tokens pour les liens de confirmation d'email
 */

import jwt from 'jsonwebtoken';
import env from '../config';

export interface EmailValidationToken {
  email: string;
  userId: string;
  iat: number;
  exp: number;
}

/**
 * Génère un token JWT pour la validation d'email
 * Token d'une durée de 24 heures
 */
export function generateEmailValidationToken(
  userId: string,
  email: string,
  expiresIn: string = '24h'
): string {
  if (!env.JWT_SECRET) {
    throw new Error('JWT_SECRET not configured');
  }

  const payload = {
    email,
    userId,
    type: 'email_validation',
  };

  return jwt.sign(payload, env.JWT_SECRET, { expiresIn } as any);
}

/**
 * Valide et decode un token de validation d'email
 */
export function verifyEmailValidationToken(token: string): EmailValidationToken | null {
  try {
    if (!env.JWT_SECRET) {
      throw new Error('JWT_SECRET not configured');
    }

    const secret: string = env.JWT_SECRET;
    const decoded = jwt.verify(token, secret) as any;

    // Vérifier que c'est bien un token de validation d'email
    if (decoded.type !== 'email_validation') {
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
 * Génère une URL de validation d'email
 */
export function generateValidationLink(
  userId: string,
  email: string,
  frontendUrl: string = env.FRONTEND_URL || 'http://localhost:5173'
): { token: string; link: string } {
  const token = generateEmailValidationToken(userId, email);
  const link = `${frontendUrl}/auth/validate-email?token=${encodeURIComponent(token)}`;

  return { token, link };
}
