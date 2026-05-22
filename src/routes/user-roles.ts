import { Router, Response } from "express";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { requireAdmin } from "../middleware/admin";
import { ObjectId } from "mongodb";

const router = Router();

// GET /api/user-roles - List all user roles
router.get('/', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const roles = await collections.users
      .find({})
      .select({ _id: 1, email: 1, role: 1, createdAt: 1 })
      .sort({ createdAt: -1 })
      .lean();
    
    res.json({
      user_roles: (roles || []).map((r: any) => ({
        id: r._id,
        user_id: r._id,
        email: r.email,
        role: r.role || 'user',
        granted_at: r.createdAt,
      })),
    });
  } catch (error) {
    console.error('Get user roles error:', error);
    res.status(500).json({ error: 'Failed to fetch user roles' });
  }
});

// POST /api/user-roles - Grant role to user
router.post('/', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { user_id, role } = req.body;
    if (!user_id || !role) {
      return res.status(400).json({ error: 'user_id and role required' });
    }

    if (!['user', 'moderator', 'admin'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role' });
    }

    const collections = await getCollections();
    const result = await collections.users.updateOne(
      { _id: new ObjectId(user_id) },
      { $set: { role } }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.status(201).json({
      id: new ObjectId(),
      user_id,
      role,
      granted_at: new Date(),
    });
  } catch (error) {
    console.error('Grant role error:', error);
    res.status(500).json({ error: 'Failed to grant role' });
  }
});

// DELETE /api/user-roles/:id - Revoke role (reset to 'user')
router.delete('/:id', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const collections = await getCollections();

    const result = await collections.users.updateOne(
      { _id: new ObjectId(id) },
      { $set: { role: 'user' } }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Revoke role error:', error);
    res.status(500).json({ error: 'Failed to revoke role' });
  }
});

export { router as userRolesRoutes };
