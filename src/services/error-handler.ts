/**
 * Service de gestion des erreurs standardisé
 * Fournit des réponses d'erreur cohérentes et structurées
 */

import { Response } from "express";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMIT"
  | "SERVER_ERROR"
  | "AUTH_FAILED"
  | "EMAIL_EXISTS"
  | "INVALID_EMAIL"
  | "INVALID_PASSWORD"
  | "WEAK_PASSWORD"
  | "INVALID_PHONE"
  | "INVALID_CREDENTIALS"
  | "ACCOUNT_SUSPENDED"
  | "EMAIL_NOT_VERIFIED"
  | "OTP_INVALID"
  | "OTP_EXPIRED"
  | "OTP_MAX_ATTEMPTS"
  | "EMAIL_SEND_FAILED"
  | "TOKEN_INVALID"
  | "TOKEN_EXPIRED"
  | "USER_NOT_FOUND"
  | "INTERNAL_ERROR";

export interface AppError {
  code: ErrorCode;
  message: string;
  details?: Record<string, any>;
  statusCode: number;
}

export interface ErrorResponse {
  error: {
    code: ErrorCode;
    message: string;
    details?: Record<string, any>;
  };
}

const errorMap: Record<ErrorCode, { statusCode: number; message: string }> = {
  VALIDATION_ERROR: {
    statusCode: 400,
    message: "Les données fournis sont invalides",
  },
  UNAUTHORIZED: {
    statusCode: 401,
    message: "Authentification requise",
  },
  FORBIDDEN: {
    statusCode: 403,
    message: "Accès refusé",
  },
  NOT_FOUND: {
    statusCode: 404,
    message: "Ressource non trouvée",
  },
  CONFLICT: {
    statusCode: 409,
    message: "Cette ressource existe déjà",
  },
  RATE_LIMIT: {
    statusCode: 429,
    message: "Trop de demandes. Veuillez réessayer plus tard",
  },
  SERVER_ERROR: {
    statusCode: 500,
    message: "Erreur du serveur. Veuillez réessayer",
  },
  AUTH_FAILED: {
    statusCode: 401,
    message: "Échec de l'authentification",
  },
  EMAIL_EXISTS: {
    statusCode: 409,
    message: "Cet email est déjà utilisé",
  },
  INVALID_EMAIL: {
    statusCode: 400,
    message: "L'email fourni est invalide",
  },
  INVALID_PASSWORD: {
    statusCode: 400,
    message: "Le mot de passe est invalide",
  },
  INVALID_PHONE: {
    statusCode: 400,
    message: "Le numéro de téléphone est invalide",
  },
  WEAK_PASSWORD: {
    statusCode: 400,
    message: "Le mot de passe est trop faible (minimum 8 caractères)",
  },
  INVALID_CREDENTIALS: {
    statusCode: 401,
    message: "Email ou mot de passe incorrect",
  },
  ACCOUNT_SUSPENDED: {
    statusCode: 403,
    message: "Votre compte a été désactivé",
  },
  EMAIL_NOT_VERIFIED: {
    statusCode: 403,
    message: "Veuillez vérifier votre email pour continuer",
  },
  OTP_INVALID: {
    statusCode: 400,
    message: "Le code OTP est invalide ou a expiré",
  },
  OTP_EXPIRED: {
    statusCode: 400,
    message: "Le code OTP a expiré. Veuillez en demander un nouveau",
  },
  OTP_MAX_ATTEMPTS: {
    statusCode: 429,
    message: "Trop de tentatives. Veuillez demander un nouveau code OTP",
  },
  EMAIL_SEND_FAILED: {
    statusCode: 500,
    message: "Erreur lors de l'envoi de l'email. Veuillez réessayer",
  },
  TOKEN_INVALID: {
    statusCode: 401,
    message: "Token invalide ou expiré",
  },
  TOKEN_EXPIRED: {
    statusCode: 401,
    message: "Votre session a expiré. Veuillez vous reconnecter",
  },
  USER_NOT_FOUND: {
    statusCode: 404,
    message: "Utilisateur non trouvé",
  },
  INTERNAL_ERROR: {
    statusCode: 500,
    message: "Erreur interne du serveur",
  },
};

/**
 * Crée un AppError structuré
 */
export function createError(
  code: ErrorCode,
  customMessage?: string,
  details?: Record<string, any>
): AppError {
  const error = errorMap[code];
  return {
    code,
    message: customMessage || error.message,
    statusCode: error.statusCode,
    details,
  };
}

/**
 * Envoie une réponse d'erreur standardisée
 */
export function sendError(res: Response, error: AppError | ErrorCode): Response {
  const appError =
    typeof error === "string" ? createError(error) : error;

  return res.status(appError.statusCode).json({
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details && { details: appError.details }),
    },
  } as ErrorResponse);
}

/**
 * Valide un email
 */
export function validateEmail(email: string): { valid: boolean; error?: string } {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return { valid: false, error: "Format d'email invalide" };
  }
  return { valid: true };
}

/**
 * Valide un mot de passe
 */
export function validatePassword(password: string): {
  valid: boolean;
  error?: string;
} {
  if (!password || password.length < 8) {
    return { valid: false, error: "Le mot de passe doit contenir au moins 8 caractères" };
  }
  if (password.length > 100) {
    return { valid: false, error: "Le mot de passe est trop long (max 100 caractères)" };
  }
  return { valid: true };
}

/**
 * Valide un nom complet
 */
export function validateFullName(fullName: string): {
  valid: boolean;
  error?: string;
} {
  const trimmed = fullName.trim();
  if (trimmed.length < 2) {
    return { valid: false, error: "Le nom doit contenir au moins 2 caractères" };
  }
  if (trimmed.length > 100) {
    return { valid: false, error: "Le nom est trop long" };
  }
  return { valid: true };
}

/**
 * Valide un numéro de téléphone (optionnel)
 * Format accepté: +XXX XXXXXXXXX ou sans espaces
 */
export function validatePhone(phone?: string): {
  valid: boolean;
  error?: string;
} {
  if (!phone || phone.trim().length === 0) {
    // Le téléphone est optionnel
    return { valid: true };
  }

  const normalizedPhone = phone.replace(/\s+/g, '').trim();
  
  // Doit commencer par + et contenir 7-15 chiffres
  const phoneRegex = /^\+?[1-9]\d{6,14}$/;
  
  if (!phoneRegex.test(normalizedPhone)) {
    return { 
      valid: false, 
      error: "Le numéro de téléphone doit être valide (ex: +226XXXXXXXXXX)" 
    };
  }
  
  return { valid: true };
}
