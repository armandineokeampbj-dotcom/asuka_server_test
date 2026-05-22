import { Router, Response } from "express";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { requireAdmin } from "../middleware/admin";
import { ObjectId } from "mongodb";

const router = Router();

// GET /api/rewards-ledger - List all rewards
router.get('/', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const rewards = await collections.transactions
      .find({ type: 'reward' })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    
    res.json({
      rewards_ledger: (rewards || []).map((r: any) => ({
        id: r._id,
        user_id: r.userId,
        amount: r.amount,
        reason: r.reason,
        status: r.status || 'pending',
        createdAt: r.createdAt,
      })),
    });
  } catch (error) {
    console.error('Get rewards error:', error);
    res.status(500).json({ error: 'Failed to fetch rewards' });
  }
});

// POST /api/rewards-ledger - Create reward
router.post('/', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { user_id, amount, reason } = req.body;
    if (!user_id || !amount) {
      return res.status(400).json({ error: 'user_id and amount required' });
    }

    const collections = await getCollections();
    const result = await (collections.transactions.create({
      userId: user_id,
      amount: Number(amount),
      label: reason || 'Admin reward',
      type: 'reward',
      createdAt: new Date(),
    }) as any);

    res.status(201).json({
      id: result._id,
      user_id: result.userId,
      amount: result.amount,
      label: result.label,
      createdAt: result.createdAt,
    });
  } catch (error) {
    console.error('Create reward error:', error);
    res.status(500).json({ error: 'Failed to create reward' });
  }
});

// PUT /api/rewards-ledger/:id/status - Update reward status
router.put('/:id/status', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['pending', 'approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const collections = await getCollections();
    const result = await collections.transactions.updateOne(
      { _id: new ObjectId(id) },
      { $set: { status } }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ error: 'Reward not found' });
    }

    res.json({ status });
  } catch (error) {
    console.error('Update reward status error:', error);
    res.status(500).json({ error: 'Failed to update reward status' });
  }
});

export { router as rewardsLedgerRoutes };
