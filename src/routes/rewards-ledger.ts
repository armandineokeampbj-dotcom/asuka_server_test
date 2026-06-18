import { Router, Response } from "express";
import { randomUUID } from "crypto";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { requireAnyAdmin, requireEditor } from "../middleware/admin-roles";
import { body, validationResult } from "express-validator";

const router = Router();

// GET /api/rewards-ledger - List all rewards
router.get('/', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const rewards = await (collections as any).rewardsLedger
      .find({})
      .sort({ createdAt: -1 })
      .lean();

    res.json({ rewards: rewards || [] });
  } catch (error) {
    console.error('Get rewards ledger error:', error);
    res.status(500).json({ error: 'Failed to fetch rewards' });
  }
});

// POST /api/rewards-ledger - Create reward entry
router.post('/', authenticate, requireAnyAdmin, requireEditor, [
  body('userId').isString().notEmpty(),
  body('amount').isNumeric(),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { userId, amount, currency, type, reason } = req.body;

  try {
    const collections = await getCollections();

    const user = await collections.users.findOne({ _id: userId });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const reward = await (collections as any).rewardsLedger.create({
      _id: randomUUID(),
      userId,
      amount: Number(amount),
      currency: currency || 'XOF',
      type: type || 'prize',
      reason: reason || '',
      status: 'pending',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    res.status(201).json({ reward });
  } catch (error) {
    console.error('Create reward error:', error);
    res.status(500).json({ error: 'Failed to create reward' });
  }
});

// PUT /api/rewards-ledger/:id/status - Update reward status
router.put('/:id/status', authenticate, requireAnyAdmin, requireEditor, [
  body('status').isIn(['pending', 'paid', 'cancelled']),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { id } = req.params;
  const { status } = req.body;

  try {
    const collections = await getCollections();
    const result = await (collections as any).rewardsLedger.updateOne(
      { _id: id },
      { $set: { status, updatedAt: new Date() } }
    );

    if (result.matchedCount === 0) return res.status(404).json({ error: 'Reward not found' });
    res.json({ status });
  } catch (error) {
    console.error('Update reward status error:', error);
    res.status(500).json({ error: 'Failed to update reward status' });
  }
});

export { router as rewardsLedgerRoutes };
