import { Router, Response } from "express";
import { randomUUID } from "crypto";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { requireAnyAdmin, requireEditor } from "../middleware/admin-roles";

const router = Router();

// GET /api/user-roles - List all user roles
router.get('/', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const users = await collections.users
      .find({} as any, { _id: 1, email: 1, role: 1, createdAt: 1 } as any)
      .sort({ createdAt: -1 } as any)
      .lean();

    res.json({
      user_roles: (users || []).map((u: any) => ({
        id: u._id,
        user_id: u._id,
        email: u.email,
        role: u.role || 'user',
        granted_at: u.createdAt,
      })),
    });
  } catch (error) {
    console.error('Get user roles error:', error);
    res.status(500).json({ error: 'Failed to fetch user roles' });
  }
});

// POST /api/user-roles - Grant role to user
router.post('/', authenticate, requireAnyAdmin, requireEditor, async (req: AuthRequest, res: Response) => {
  const { userId, role } = req.body;
  if (!userId || !role) return res.status(400).json({ error: 'userId and role required' });

  const validRoles = ['user', 'admin_super', 'admin_b', 'collaborator_c'];
  if (!validRoles.includes(role)) return res.status(400).json({ error: 'Invalid role' });

  try {
    const collections = await getCollections();
    const result = await collections.users.updateOne({ _id: userId }, { role } as any);
    if (result.matchedCount === 0) return res.status(404).json({ error: 'User not found' });

    res.status(201).json({ id: randomUUID(), user_id: userId, role, granted_at: new Date() });
  } catch (error) {
    console.error('Grant role error:', error);
    res.status(500).json({ error: 'Failed to grant role' });
  }
});

// DELETE /api/user-roles/:id - Revoke role (reset to 'user')
router.delete('/:id', authenticate, requireAnyAdmin, requireEditor, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  try {
    const collections = await getCollections();
    const result = await collections.users.updateOne({ _id: id }, { role: 'user' } as any);
    if (result.matchedCount === 0) return res.status(404).json({ error: 'User not found' });
    res.json({ success: true });
  } catch (error) {
    console.error('Revoke role error:', error);
    res.status(500).json({ error: 'Failed to revoke role' });
  }
});

export { router as userRolesRoutes };
