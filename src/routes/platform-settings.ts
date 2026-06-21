import { Router, Response } from 'express';
import { PlatformSettingModel } from '../db';
import { authenticate, AuthRequest } from '../middleware/auth';
import { requireSuperAdmin } from '../middleware/admin-roles';

export const platformSettingsRoutes = Router();

const ALLOWED_KEYS = ['rewards_enabled'] as const;
type SettingKey = typeof ALLOWED_KEYS[number];

const DEFAULTS: Record<SettingKey, unknown> = {
  rewards_enabled: false,
};

// ── GET /api/platform-settings  (public, no auth) ───────────────────────────
// Returns all public feature flags. Used by frontend on every load.
platformSettingsRoutes.get('/', async (_req, res: Response) => {
  try {
    const docs = await PlatformSettingModel.find({ _id: { $in: ALLOWED_KEYS } }).lean();
    const result: Record<string, unknown> = { ...DEFAULTS };
    for (const doc of docs) {
      result[doc._id as string] = doc.value;
    }
    res.json(result);
  } catch {
    res.status(500).json({ error: 'Failed to load platform settings' });
  }
});

// ── PATCH /api/admin/platform-settings/:key  (super_admin only) ──────────────
platformSettingsRoutes.patch(
  '/admin/:key',
  authenticate,
  requireSuperAdmin,
  async (req: AuthRequest, res: Response) => {
    const { key } = req.params;
    const { value } = req.body;

    if (!ALLOWED_KEYS.includes(key as SettingKey)) {
      return res.status(400).json({ error: `Unknown setting key: ${key}` });
    }
    if (typeof value !== 'boolean') {
      return res.status(400).json({ error: 'value must be a boolean' });
    }

    try {
      await PlatformSettingModel.findByIdAndUpdate(
        key,
        { _id: key, value, updatedAt: new Date() },
        { upsert: true, new: true }
      );
      res.json({ key, value });
    } catch {
      res.status(500).json({ error: 'Failed to update setting' });
    }
  }
);
