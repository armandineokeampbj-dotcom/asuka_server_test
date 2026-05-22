import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth';
import { logAuthError } from '../services/logger';

/**
 * Middleware qui vérifie que l'utilisateur a validé son numéro de téléphone
 * Doit être utilisé APRÈS le middleware authenticate
 *
 * Exemple d'utilisation:
 * router.get('/dashboard', authenticate, requireVerified, handler);
 */
export const requireVerified = (req: AuthRequest, res: Response, next: NextFunction) => {
  // Vérifier que le user est attaché (sinon, authenticate aurait dû le faire)
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  // Vérifier que le compte est vérifié
  if (!req.user.isVerified) {
    logAuthError(
      'LOGIN_UNVERIFIED',
      'User tried to access protected endpoint without phone verification',
      req.user.id
    );
    return res.status(403).json({
      error: 'Phone verification required',
      message: 'Please verify your phone number to access this feature',
    });
  }

  next();
};

/**
 * Middleware plus strict qui vérifie aussi le statut du compte
 * Vérifie: authentification + vérification téléphone + compte actif
 */
export const requireVerifiedAndActive = (req: AuthRequest, res: Response, next: NextFunction) => {
  // Vérifier que le user est attaché
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  // Vérifier que le compte est vérifié
  if (!req.user.isVerified) {
    logAuthError(
      'LOGIN_UNVERIFIED',
      'User tried to access endpoint without phone verification',
      req.user.id
    );
    return res.status(403).json({
      error: 'Phone verification required',
      message: 'Please verify your phone number to continue',
    });
  }

  // Vérifier que le compte est actif
  if (req.user.status !== 'active') {
    logAuthError(
      'ACCOUNT_SUSPENDED',
      `User tried to access endpoint with status: ${req.user.status}`,
      req.user.id
    );
    return res.status(403).json({
      error: `Account is ${req.user.status}`,
      message: 'Your account is not active. Please contact support.',
    });
  }

  next();
};

