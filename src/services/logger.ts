/**
 * Logger centralisé pour les événements d'authentification
 * Production-ready avec structured logging
 */

export type AuthEventType =
  | 'REGISTER_START'
  | 'REGISTER_SUCCESS'
  | 'REGISTER_FAILED'
  | 'SIGNUP_SUCCESS'
  | 'OTP_GENERATED'
  | 'OTP_SENT'
  | 'OTP_SEND_FAILED'
  | 'OTP_VERIFY_START'
  | 'OTP_VERIFY_SUCCESS'
  | 'OTP_VERIFY_FAILED'
  | 'OTP_EXPIRED'
  | 'OTP_ATTEMPTS_EXCEEDED'
  | 'EMAIL_OTP_SEND_FAILED'
  | 'EMAIL_OTP_VERIFY_START'
  | 'EMAIL_OTP_VERIFY_FAILED'
  | 'EMAIL_OTP_VERIFY_SUCCESS'
  | 'EMAIL_OTP_SENT'
  | 'RESEND_EMAIL_OTP'
  | 'EMAIL_INVALID'
  | 'EMAIL_VALIDATION_SENT'
  | 'EMAIL_VALIDATION_SEND_FAILED'
  | 'EMAIL_VALIDATION_TOKEN_INVALID'
  | 'EMAIL_VALIDATION_FAILED'
  | 'EMAIL_ALREADY_VERIFIED'
  | 'EMAIL_LINK_VERIFIED'
  | 'VALIDATION_LINK_INVALID'
  | 'LOGIN_START'
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGIN_UNVERIFIED'
  | 'RESEND_OTP'
  | 'USER_NOT_FOUND'
  | 'ACCOUNT_SUSPENDED'
  | 'LOGOUT'
  | 'TOKEN_INVALID'
  | 'TOKEN_EXPIRED'
  | 'GET_ME_FAILED'
  | 'UPDATE_PROFILE'
  | 'UPDATE_PROFILE_FAILED'
  | 'PASSWORD_CHANGE_FAILED'
  | 'PASSWORD_CHANGED'
  | 'FORGOT_PASSWORD_INITIATED'
  | 'FORGOT_PASSWORD_FAILED'
  | 'PASSWORD_RESET_EMAIL_FAILED'
  | 'PASSWORD_RESET_INITIATED'
  | 'PASSWORD_RESET_TOKEN_INVALID'
  | 'PASSWORD_RESET_TOKEN_MISMATCH'
  | 'PASSWORD_RESET_TOKEN_EXPIRED'
  | 'PASSWORD_RESET_VALIDATION_FAILED'
  | 'PASSWORD_RESET_EMAIL_SENT'
  | 'PASSWORD_RESET_SUCCESS'
  | 'PASSWORD_RESET_FAILED'
  | 'FORGOT_PASSWORD_ERROR'
  | 'RESET_LINK_INVALID'
  | 'PASSWORD_RESET_EMAIL_SEND_FAILED'
  | 'ADMIN_EMAIL_VERIFIED'
  | 'ADMIN_EMAIL_ALREADY_VERIFIED'
  | 'TERMS_ACCEPTED'
  | 'RESEND_VERIFICATION';

export interface AuthLog {
  timestamp: string;
  eventType: AuthEventType;
  userId?: string;
  phone?: string;
  email?: string;
  ipAddress?: string;
  userAgent?: string;
  status: 'success' | 'error' | 'warning';
  message: string;
  details?: Record<string, any>;
  errorCode?: string;
  duration?: number; // ms
}

/**
 * Format un log d'authentification
 */
function formatAuthLog(log: AuthLog): string {
  const statusIcon = {
    success: '✅',
    error: '❌',
    warning: '⚠️ ',
  };

  return `[${log.timestamp}] ${statusIcon[log.status]} ${log.eventType}: ${log.message}`;
}

/**
 * Log un événement d'authentification
 */
export function logAuthEvent(log: Omit<AuthLog, 'timestamp'>): void {
  const fullLog: AuthLog = {
    timestamp: new Date().toISOString(),
    ...log,
  };

  // Format du log pour la console
  const logMessage = formatAuthLog(fullLog);

  if (process.env.NODE_ENV === 'development') {
    console.log(logMessage);
    if (fullLog.details) {
      console.log('  Details:', JSON.stringify(fullLog.details, null, 2));
    }
  } else {
    // Production: log structuré JSON pour ELK/CloudWatch
    console.log(JSON.stringify(fullLog));
  }

  // TODO: Implémenter persistance vers base de données pour audit
  // await saveAuthLog(fullLog);
}

/**
 * Helper pour logger les erreurs d'authentification
 */
export function logAuthError(
  eventType: AuthEventType,
  message: string,
  userId?: string,
  details?: Record<string, any>
): void {
  logAuthEvent({
    eventType,
    userId,
    status: 'error',
    message,
    details,
  });
}

/**
 * Helper pour logger les succès d'authentification
 */
export function logAuthSuccess(
  eventType: AuthEventType,
  message: string,
  userId?: string,
  details?: Record<string, any>,
  duration?: number
): void {
  logAuthEvent({
    eventType,
    userId,
    status: 'success',
    message,
    details,
    duration,
  });
}

/**
 * Helper pour logger les avertissements
 */
export function logAuthWarning(
  eventType: AuthEventType,
  message: string,
  userId?: string,
  details?: Record<string, any>
): void {
  logAuthEvent({
    eventType,
    userId,
    status: 'warning',
    message,
    details,
  });
}
