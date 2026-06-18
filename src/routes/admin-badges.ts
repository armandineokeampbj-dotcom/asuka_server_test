import { Router, Response } from "express";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { requireAnyAdmin, requireEditor } from "../middleware/admin-roles";
import { body, validationResult } from "express-validator";
import crypto from "crypto";

const router = Router();

// ============================================================================
// BADGE CATALOG MANAGEMENT (admin creates/deletes badge types)
// ============================================================================

// GET /api/admin/badges - List badge catalog
router.get('/badges', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const badges = await (collections as any).badgeCatalog
      .find({})
      .sort({ createdAt: -1 })
      .lean();

    res.json({ badges: badges || [], count: (badges || []).length });
  } catch (error) {
    console.error('Get badge catalog error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/badges - Create badge in catalog
router.post('/badges', authenticate, requireAnyAdmin, requireEditor, [
  body('name_fr').isString().notEmpty(),
  body('name_en').isString().notEmpty(),
  body('description_fr').optional().isString(),
  body('description_en').optional().isString(),
  body('icon').optional().isString(),
  body('xp_required').optional().isInt({ min: 0 }),
  body('category').optional().isIn(['achievement', 'milestone', 'skill', 'community', 'special']),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { name_fr, name_en, description_fr, description_en, icon, xp_required, category } = req.body;

  try {
    const collections = await getCollections();
    const badge = await (collections as any).badgeCatalog.create({
      _id: crypto.randomUUID(),
      name_fr,
      name_en,
      description_fr: description_fr || '',
      description_en: description_en || '',
      icon: icon || null,
      xp_required: xp_required ?? 0,
      category: category || 'achievement',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    res.status(201).json({ badge });
  } catch (error) {
    console.error('Create badge catalog error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/admin/badges/:id - Delete badge from catalog
router.delete('/badges/:id', authenticate, requireAnyAdmin, requireEditor, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  try {
    const collections = await getCollections();
    await (collections as any).badgeCatalog.deleteOne({ _id: id });
    res.json({ message: 'Badge deleted' });
  } catch (error) {
    console.error('Delete badge catalog error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/badges/:userId - Award badge to user
router.post('/:userId/badges', authenticate, requireAnyAdmin, requireEditor, [
  body('badgeId').isString().notEmpty(),
  body('name_fr').isString().notEmpty(),
  body('name_en').isString().notEmpty(),
  body('icon').optional().isString(),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { userId } = req.params;
  const { badgeId, name_fr, name_en, icon } = req.body;

  try {
    const collections = await getCollections();

    const user = await collections.users.findOne({ _id: userId });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const badge = {
      _id: crypto.randomUUID(),
      userId,
      badgeId,
      name_fr,
      name_en,
      icon: icon || '',
      awardedAt: new Date(),
      createdAt: new Date(),
    };

    await collections.badges.create(badge);

    if (!user.badges.includes(badgeId)) {
      user.badges.push(badgeId);
      await collections.users.updateOne({ _id: userId }, { badges: user.badges });
    }

    res.status(201).json({ badge });
  } catch (error) {
    console.error('Award badge error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/admin/badges/:userId/:badgeId - Remove badge from user
router.delete('/:userId/badges/:badgeId', authenticate, requireAnyAdmin, requireEditor, async (req: AuthRequest, res: Response) => {
  const { userId, badgeId } = req.params;

  try {
    const collections = await getCollections();

    await collections.badges.deleteOne({ _id: badgeId, userId });

    const user = await collections.users.findOne({ _id: userId });
    if (user) {
      user.badges = user.badges.filter(b => b !== badgeId);
      await collections.users.updateOne({ _id: userId }, { badges: user.badges });
    }

    res.json({ message: 'Badge removed' });
  } catch (error) {
    console.error('Remove badge error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ============================================================================
// XP EVENTS MANAGEMENT
// ============================================================================

// GET /api/admin/xp-events - List all XP events
router.get('/xp-events', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const xpEvents = await collections.xpEvents
      .find({})
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.json({
      xp_events: xpEvents || [],
      count: xpEvents?.length || 0,
    });
  } catch (error) {
    console.error('Get XP events error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/xp-events/:userId - Award XP to user
router.post('/:userId/xp-events', authenticate, requireAnyAdmin, requireEditor, [
  body('type').isString().notEmpty(),
  body('amount').isInt({ min: 1 }),
  body('label').isString().notEmpty(),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { userId } = req.params;
  const { type, amount, label, metadata } = req.body;

  try {
    const collections = await getCollections();

    const user = await collections.users.findOne({ _id: userId });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const xpEvent = {
      _id: crypto.randomUUID(),
      userId,
      type,
      amount,
      label,
      metadata: metadata || {},
      createdAt: new Date(),
    };

    await collections.xpEvents.create(xpEvent);

    const newXp = user.xp + amount;
    const newLevel = Math.floor(newXp / 1000) + 1;

    await collections.users.updateOne(
      { _id: userId },
      { xp: newXp, level: newLevel, updatedAt: new Date() }
    );

    res.status(201).json({
      xp_event: xpEvent,
      user_xp: newXp,
      user_level: newLevel,
    });
  } catch (error) {
    console.error('Award XP error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/xp-events/:userId - Get user's XP events
router.get('/:userId/xp-events', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  const { userId } = req.params;

  try {
    const collections = await getCollections();
    const xpEvents = await collections.xpEvents
      .find({ userId })
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      xp_events: xpEvents || [],
      count: xpEvents?.length || 0,
    });
  } catch (error) {
    console.error('Get user XP events error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ============================================================================
// REPORTS MANAGEMENT
// ============================================================================

// GET /api/admin/reports - List all reports
router.get('/reports', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const reports = await collections.reports
      .find({})
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      reports: reports || [],
      count: reports?.length || 0,
    });
  } catch (error) {
    console.error('Get reports error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/admin/reports/:id - Update report status
router.put('/reports/:id', authenticate, requireAnyAdmin, requireEditor, [
  body('status').isIn(['Under review', 'In progress', 'Resolved']),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { id } = req.params;
  const { status } = req.body;

  try {
    const collections = await getCollections();
    const updated = await collections.reports.findByIdAndUpdate(
      id,
      { status, updatedAt: new Date() },
      { new: true }
    );

    if (!updated) {
      return res.status(404).json({ error: 'Report not found' });
    }

    res.json({ report: updated });
  } catch (error) {
    console.error('Update report error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as adminBadgesRouter };
