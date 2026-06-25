import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { getCollections } from '../db';
import { authenticate, AuthRequest } from '../middleware/auth';
import { requireSuperAdmin, requireAdminB, logAdminAction } from '../middleware/admin-roles';
import { body, query, validationResult } from 'express-validator';
import { sendValidationEmail } from '../services/email';
import env from '../config';

const router = Router();

function isOwnerOrSuperAdmin(req: AuthRequest, parentAdminId: string | null): boolean {
  if (req.user?.adminRole === 'super_admin') return true;
  return req.user?.adminProfileId === String(parentAdminId);
}

// ============================================================================
// SUPER ADMINS
// ============================================================================

// GET /api/admin/team/super-admins
router.get('/super-admins', authenticate, requireSuperAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const superAdmins = await (collections.adminProfiles as any).find({ role: 'super_admin' }).lean();
    res.json({ superAdmins });
  } catch {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ============================================================================
// ADMINS B
// ============================================================================

// GET /api/admin/team/admins-b
router.get('/admins-b', authenticate, requireSuperAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const adminsB = await (collections.adminProfiles as any).find({ role: 'admin_b' }).lean();

    const result = await Promise.all(adminsB.map(async (admin: any) => {
      const collaborators = await (collections.adminProfiles as any)
        .find({ role: 'collaborator_c', parentAdminId: admin._id })
        .lean();
      return { ...admin, collaborators };
    }));

    res.json({ adminsB: result });
  } catch {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/team/admins-b
router.post('/admins-b', authenticate, requireSuperAdmin, [
  body('email').isEmail().customSanitizer((v: string) => v.toLowerCase().trim()),
  body('password').isString().isLength({ min: 12 }),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { email, password } = req.body;

  try {
    const collections = await getCollections();

    const existing = await collections.users.findOne({ email });
    if (existing) {
      if ((existing as any).role === 'user') {
        return res.status(409).json({ error: 'Cet email appartient à un compte utilisateur de la plateforme. Choisissez un autre email pour ce compte admin.' });
      }
      return res.status(409).json({ error: 'Cet email est déjà utilisé par un autre compte administrateur.' });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const userId = randomUUID();
    const adminProfileId = randomUUID();
    const verificationToken = randomUUID();

    // Insertion directe pour contourner les validateurs Mongoose (firstName/lastName vides intentionnellement)
    await (collections.users as any).collection.insertOne({
      _id: userId,
      email: email.toLowerCase(),
      passwordHash,
      role: 'admin_b',
      adminProfile: adminProfileId,
      firstName: '', lastName: '', full_name: '', location: '', country: '', language: 'fr',
      isVerified: false, isEmailVerified: false, onboarded: false,
      mustChangePassword: true, mustCompleteProfile: true, mustAcceptTerms: true, hasUserProfile: false,
      verificationToken,
      verificationTokenExpiry: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      xp: 0, level: 1, streak_days: 0, balance: 0, pendingBalance: 0,
      status: 'active', failedLoginAttempts: 0, emailOtpAttempts: 0,
      createdAt: new Date(), updatedAt: new Date(),
    });

    const profile = await (collections.adminProfiles as any).create({
      _id: adminProfileId,
      userId, email: email.toLowerCase(),
      firstName: '', lastName: '',
      role: 'admin_b', status: 'pending',
      parentAdminId: null,
      createdBy: req.user!.adminProfileId || null,
      permissions: null,
      createdAt: new Date(), updatedAt: new Date(),
    });

    const verificationUrl = `${env.FRONTEND_URL || 'http://localhost:5173'}/auth/validate-email?token=${verificationToken}&role=admin`;
    await sendValidationEmail({ email: email.toLowerCase(), validationLink: verificationUrl, firstName: 'Admin', language: 'fr' });

    await logAdminAction(
      collections, req.user!.adminProfileId!, req.user!.adminRole!,
      'create_admin_b', 'admin_b', adminProfileId,
      { email }, req.ip
    );

    res.status(201).json({ adminProfile: profile });
  } catch (e: any) {
    if (e.code === 11000) return res.status(409).json({ error: 'Email déjà utilisé' });
    console.error('Create admin B error:', e);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/admin/team/admins-b/:id
router.put('/admins-b/:id', authenticate, requireSuperAdmin, [
  body('firstName').optional().isString().trim().isLength({ min: 2 }),
  body('lastName').optional().isString().trim().isLength({ min: 2 }),
  body('email').optional().isEmail().customSanitizer((v: string) => v.toLowerCase().trim()),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { id } = req.params;
  const update: any = { updatedAt: new Date() };
  if (req.body.firstName) update.firstName = req.body.firstName;
  if (req.body.lastName) update.lastName = req.body.lastName;
  if (req.body.email) update.email = req.body.email;

  try {
    const collections = await getCollections();
    const profile = await (collections.adminProfiles as any).findOneAndUpdate(
      { _id: id, role: 'admin_b' }, update, { new: true }
    );
    if (!profile) return res.status(404).json({ error: 'Admin B introuvable' });

    const userUpdate: any = { updatedAt: new Date() };
    if (req.body.email) userUpdate.email = req.body.email;
    if (req.body.firstName) userUpdate.firstName = req.body.firstName;
    if (req.body.lastName) userUpdate.lastName = req.body.lastName;
    if (Object.keys(userUpdate).length > 1) {
      await collections.users.updateOne({ _id: profile.userId }, userUpdate);
    }

    await logAdminAction(collections, req.user!.adminProfileId!, req.user!.adminRole!, 'update_admin_b', 'admin_b', id, update, req.ip);
    res.json({ adminProfile: profile });
  } catch (e) {
    console.error('Update admin B error:', e);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/admin/team/admins-b/:id/status
router.patch('/admins-b/:id/status', authenticate, requireSuperAdmin, [
  body('status').isIn(['active', 'blocked']),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { id } = req.params;
  const { status } = req.body;

  try {
    const collections = await getCollections();
    const profile = await (collections.adminProfiles as any).findOneAndUpdate(
      { _id: id, role: 'admin_b' },
      { status, updatedAt: new Date() },
      { new: true }
    );
    if (!profile) return res.status(404).json({ error: 'Admin B introuvable' });

    const userStatus = status === 'blocked' ? 'suspended' : 'active';
    await collections.users.updateOne({ _id: profile.userId }, { status: userStatus, updatedAt: new Date() });

    await logAdminAction(collections, req.user!.adminProfileId!, req.user!.adminRole!, `${status}_admin_b`, 'admin_b', id, { status }, req.ip);
    res.json({ adminProfile: profile });
  } catch (e) {
    console.error('Status admin B error:', e);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/admin/team/admins-b/:id
router.delete('/admins-b/:id', authenticate, requireSuperAdmin, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;

  try {
    const collections = await getCollections();
    const profile = await (collections.adminProfiles as any).findOne({ _id: id, role: 'admin_b' }).lean() as any;
    if (!profile) return res.status(404).json({ error: 'Admin B introuvable' });

    // Cascade: delete all collaborators C + their user accounts
    const collaborators = await (collections.adminProfiles as any).find({ parentAdminId: id }).lean() as any[];
    for (const collab of collaborators) {
      await collections.users.deleteOne({ _id: collab.userId });
    }
    await (collections.adminProfiles as any).deleteMany({ parentAdminId: id });

    // Delete admin B's own records
    await collections.users.deleteOne({ _id: profile.userId });
    await (collections.adminProfiles as any).deleteOne({ _id: id });

    await logAdminAction(
      collections, req.user!.adminProfileId!, req.user!.adminRole!,
      'delete_admin_b', 'admin_b', id,
      { email: profile.email, cascadeCount: collaborators.length }, req.ip
    );
    res.json({ message: 'Admin B supprimé avec ses collaborateurs', cascadeCount: collaborators.length });
  } catch (e) {
    console.error('Delete admin B error:', e);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ============================================================================
// COLLABORATORS C
// ============================================================================

// GET /api/admin/team/collaborators
router.get('/collaborators', authenticate, requireAdminB, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const filter: any = { role: 'collaborator_c' };

    if (req.user?.adminRole === 'admin_b') {
      filter.parentAdminId = req.user.adminProfileId;
    }

    const collaborators = await (collections.adminProfiles as any).find(filter).lean();
    res.json({ collaborators });
  } catch (e) {
    console.error('Get collaborators error:', e);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/team/collaborators
router.post('/collaborators', authenticate, requireAdminB, [
  body('email').isEmail().customSanitizer((v: string) => v.toLowerCase().trim()),
  body('password').isString().isLength({ min: 12 }),
  body('permissions').isIn(['editor', 'reader']),
  body('parentAdminId').optional().isString(),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { email, password, permissions } = req.body;

  const parentAdminId = req.user?.adminRole === 'admin_b'
    ? req.user.adminProfileId!
    : (req.body.parentAdminId || null);

  if (!parentAdminId) {
    return res.status(400).json({ error: 'parentAdminId requis pour super_admin' });
  }

  try {
    const collections = await getCollections();

    const existing = await collections.users.findOne({ email });
    if (existing) {
      if ((existing as any).role === 'user') {
        return res.status(409).json({ error: 'Cet email appartient à un compte utilisateur de la plateforme. Choisissez un autre email pour ce compte admin.' });
      }
      return res.status(409).json({ error: 'Cet email est déjà utilisé par un autre compte administrateur.' });
    }

    if (req.user?.adminRole === 'super_admin') {
      const parentAdmin = await (collections.adminProfiles as any).findOne({ _id: parentAdminId, role: 'admin_b' });
      if (!parentAdmin) return res.status(400).json({ error: 'parentAdminId ne correspond pas à un Admin B valide' });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const userId = randomUUID();
    const adminProfileId = randomUUID();
    const verificationToken = randomUUID();

    await (collections.users as any).collection.insertOne({
      _id: userId,
      email: email.toLowerCase(),
      passwordHash,
      role: 'collaborator_c',
      adminProfile: adminProfileId,
      firstName: '', lastName: '', full_name: '', location: '', country: '', language: 'fr',
      isVerified: false, isEmailVerified: false, onboarded: false,
      mustChangePassword: true, mustCompleteProfile: true, mustAcceptTerms: true, hasUserProfile: false,
      verificationToken,
      verificationTokenExpiry: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      xp: 0, level: 1, streak_days: 0, balance: 0, pendingBalance: 0,
      status: 'active', failedLoginAttempts: 0, emailOtpAttempts: 0,
      createdAt: new Date(), updatedAt: new Date(),
    });

    const profile = await (collections.adminProfiles as any).create({
      _id: adminProfileId,
      userId, email: email.toLowerCase(),
      firstName: '', lastName: '',
      role: 'collaborator_c', status: 'pending',
      parentAdminId,
      createdBy: req.user!.adminProfileId || null,
      permissions,
      createdAt: new Date(), updatedAt: new Date(),
    });

    const verificationUrl = `${env.FRONTEND_URL || 'http://localhost:5173'}/auth/validate-email?token=${verificationToken}&role=admin`;
    await sendValidationEmail({ email: email.toLowerCase(), validationLink: verificationUrl, firstName: 'Collaborateur', language: 'fr' });

    await logAdminAction(
      collections, req.user!.adminProfileId!, req.user!.adminRole!,
      'create_collaborator_c', 'collaborator_c', adminProfileId,
      { email, permissions, parentAdminId }, req.ip
    );

    res.status(201).json({ adminProfile: profile });
  } catch (e: any) {
    if (e.code === 11000) return res.status(409).json({ error: 'Email déjà utilisé' });
    console.error('Create collaborator error:', e);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/admin/team/collaborators/:id
router.put('/collaborators/:id', authenticate, requireAdminB, [
  body('firstName').optional().isString().trim().isLength({ min: 2 }),
  body('lastName').optional().isString().trim().isLength({ min: 2 }),
  body('email').optional().isEmail().customSanitizer((v: string) => v.toLowerCase().trim()),
  body('permissions').optional().isIn(['editor', 'reader']),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { id } = req.params;

  try {
    const collections = await getCollections();
    const collab = await (collections.adminProfiles as any).findOne({ _id: id, role: 'collaborator_c' }).lean() as any;
    if (!collab) return res.status(404).json({ error: 'Collaborateur introuvable' });

    if (!isOwnerOrSuperAdmin(req, collab.parentAdminId)) {
      return res.status(403).json({ error: 'Vous ne pouvez gérer que vos propres collaborateurs' });
    }

    const update: any = { updatedAt: new Date() };
    if (req.body.firstName) update.firstName = req.body.firstName;
    if (req.body.lastName) update.lastName = req.body.lastName;
    if (req.body.email) update.email = req.body.email;
    if (req.body.permissions) update.permissions = req.body.permissions;

    const updated = await (collections.adminProfiles as any).findOneAndUpdate({ _id: id }, update, { new: true });

    const userUpdate: any = { updatedAt: new Date() };
    if (req.body.email) userUpdate.email = req.body.email;
    if (req.body.firstName) userUpdate.firstName = req.body.firstName;
    if (req.body.lastName) userUpdate.lastName = req.body.lastName;
    if (Object.keys(userUpdate).length > 1) {
      await collections.users.updateOne({ _id: collab.userId }, userUpdate);
    }

    await logAdminAction(collections, req.user!.adminProfileId!, req.user!.adminRole!, 'update_collaborator_c', 'collaborator_c', id, update, req.ip);
    res.json({ adminProfile: updated });
  } catch (e) {
    console.error('Update collaborator error:', e);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/admin/team/collaborators/:id/status
router.patch('/collaborators/:id/status', authenticate, requireAdminB, [
  body('status').isIn(['active', 'blocked']),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { id } = req.params;
  const { status } = req.body;

  try {
    const collections = await getCollections();
    const collab = await (collections.adminProfiles as any).findOne({ _id: id, role: 'collaborator_c' }).lean() as any;
    if (!collab) return res.status(404).json({ error: 'Collaborateur introuvable' });

    if (!isOwnerOrSuperAdmin(req, collab.parentAdminId)) {
      return res.status(403).json({ error: 'Vous ne pouvez gérer que vos propres collaborateurs' });
    }

    const updated = await (collections.adminProfiles as any).findOneAndUpdate(
      { _id: id }, { status, updatedAt: new Date() }, { new: true }
    );
    const userStatus = status === 'blocked' ? 'suspended' : 'active';
    await collections.users.updateOne({ _id: collab.userId }, { status: userStatus, updatedAt: new Date() });

    await logAdminAction(collections, req.user!.adminProfileId!, req.user!.adminRole!, `${status}_collaborator_c`, 'collaborator_c', id, { status }, req.ip);
    res.json({ adminProfile: updated });
  } catch (e) {
    console.error('Status collaborator error:', e);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/admin/team/collaborators/:id
router.delete('/collaborators/:id', authenticate, requireAdminB, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;

  try {
    const collections = await getCollections();
    const collab = await (collections.adminProfiles as any).findOne({ _id: id, role: 'collaborator_c' }).lean() as any;
    if (!collab) return res.status(404).json({ error: 'Collaborateur introuvable' });

    if (!isOwnerOrSuperAdmin(req, collab.parentAdminId)) {
      return res.status(403).json({ error: 'Vous ne pouvez gérer que vos propres collaborateurs' });
    }

    await collections.users.deleteOne({ _id: collab.userId });
    await (collections.adminProfiles as any).deleteOne({ _id: id });

    await logAdminAction(collections, req.user!.adminProfileId!, req.user!.adminRole!, 'delete_collaborator_c', 'collaborator_c', id, { email: collab.email }, req.ip);
    res.json({ message: 'Collaborateur supprimé' });
  } catch (e) {
    console.error('Delete collaborator error:', e);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ============================================================================
// LOGS
// ============================================================================

// GET /api/admin/team/logs
router.get('/logs', authenticate, requireAdminB, [
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 200 }),
  query('adminId').optional().isString(),
  query('action').optional().isString(),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const page = parseInt(req.query.page as string) || 1;
  const limit = parseInt(req.query.limit as string) || 50;
  const skip = (page - 1) * limit;

  try {
    const collections = await getCollections();
    const filter: any = {};

    if (req.query.action) filter.action = req.query.action;

    if (req.user?.adminRole === 'admin_b') {
      // Scope: own actions + collaborators' actions
      const myCollabs = await (collections.adminProfiles as any)
        .find({ parentAdminId: req.user.adminProfileId }, { _id: 1 })
        .lean() as any[];
      const myIds = [req.user.adminProfileId!, ...myCollabs.map((c: any) => c._id)];

      if (req.query.adminId) {
        if (!myIds.includes(req.query.adminId as string)) {
          return res.status(403).json({ error: 'Accès refusé à ces logs' });
        }
        filter.adminId = req.query.adminId;
      } else {
        filter.adminId = { $in: myIds };
      }
    } else if (req.query.adminId) {
      filter.adminId = req.query.adminId;
    }

    const [logs, total] = await Promise.all([
      (collections.adminActionLogs as any)
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      (collections.adminActionLogs as any).countDocuments(filter),
    ]);

    res.json({ logs, total, page, limit, pages: Math.ceil(total / limit) });
  } catch (e) {
    console.error('Get logs error:', e);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as adminTeamRoutes };
