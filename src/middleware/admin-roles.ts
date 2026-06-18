import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth';

/** Seul super_admin peut accéder */
export const requireSuperAdmin = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (req.user?.adminRole !== 'super_admin') {
    return res.status(403).json({ error: 'Accès réservé au Super Admin' });
  }
  next();
};

/** super_admin ou admin_b */
export const requireAdminB = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!['super_admin', 'admin_b'].includes(req.user?.adminRole || '')) {
    return res.status(403).json({ error: 'Accès réservé aux administrateurs' });
  }
  next();
};

/** Tout admin connecté (super_admin, admin_b, collaborator_c) */
export const requireAnyAdmin = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.user?.adminRole) {
    return res.status(403).json({ error: "Accès réservé aux membres de l'équipe admin" });
  }
  next();
};

/** collaborator_c doit avoir permissions editor — super_admin et admin_b passent toujours */
export const requireEditor = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (req.user?.adminRole === 'collaborator_c' && req.user?.permissions !== 'editor') {
    return res.status(403).json({ error: 'Action réservée aux éditeurs' });
  }
  next();
};

/** Log une action admin dans la collection admin_action_logs */
export async function logAdminAction(
  collections: any,
  adminId: string,
  adminRole: string,
  action: string,
  targetType: string | null,
  targetId: string | null,
  details: object = {},
  ip?: string
): Promise<void> {
  try {
    await collections.adminActionLogs.create({
      adminId,
      adminRole,
      action,
      targetType,
      targetId,
      details,
      ip: ip || null,
      createdAt: new Date(),
    });
  } catch (e) {
    console.error('[AdminLog] Failed to log action:', e);
  }
}
