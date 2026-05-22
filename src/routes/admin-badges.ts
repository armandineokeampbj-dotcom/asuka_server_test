import { Router, Response } from "express";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { requireAdmin } from "../middleware/admin";
import { body, validationResult } from "express-validator";
import crypto from "crypto";

const router = Router();

// ============================================================================
// BADGES MANAGEMENT
// ============================================================================

// GET /api/admin/badges - List all badges
router.get('/badges', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const badges = await collections.badges
      .find({})
      .sort({ awardedAt: -1 })
      .lean();

    res.json({
      badges: badges || [],
      count: badges?.length || 0,
    });
  } catch (error) {
    console.error('Get badges error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/badges/:userId - Award badge to user
router.post('/:userId/badges', authenticate, requireAdmin, [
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

    // Check user exists
    const user = await collections.users.findOne({ _id: userId });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Create badge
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

    // Add badge ID to user's badges array if not already present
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
router.delete('/:userId/badges/:badgeId', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { userId, badgeId } = req.params;

  try {
    const collections = await getCollections();

    // Delete badge record
    await collections.badges.deleteOne({ _id: badgeId, userId });

    // Remove from user's badges array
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
router.get('/xp-events', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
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
router.post('/:userId/xp-events', authenticate, requireAdmin, [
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

    // Get user
    const user = await collections.users.findOne({ _id: userId });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Create XP event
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

    // Update user's XP
    const newXp = user.xp + amount;
    const newLevel = Math.floor(newXp / 1000) + 1;

    await collections.users.updateOne(
      { _id: userId },
      {
        xp: newXp,
        level: newLevel,
        updatedAt: new Date(),
      }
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
router.get('/:userId/xp-events', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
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
router.get('/reports', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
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
router.put('/reports/:id', authenticate, requireAdmin, [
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
