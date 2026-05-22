import { Router, Response } from 'express';
import crypto from 'crypto';
import { body, validationResult } from 'express-validator';
import { getCollections } from '../db';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();

// GET /api/rewards - Get user's rewards ledger + payout methods
router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    
    // Get rewards ledger from transactions + user payout methods
    const [rewards, user] = await Promise.all([
      collections.transactions
        .find({ userId: req.user!.id, type: 'reward' })
        .sort({ createdAt: -1 })
        .lean(),
      collections.users.findOne({ _id: req.user!.id }).lean(),
    ]);

    res.json({
      rewards_ledger: rewards || [],
      payout_methods: user?.payoutMethods || [],
    });
  } catch (error) {
    console.error('Get rewards error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/rewards/stats - Get reward statistics
router.get('/stats', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    
    const rewards = await collections.transactions
      .find({ userId: req.user!.id, type: 'reward' })
      .lean();

    const total = rewards.reduce((sum, r) => sum + (r.amount || 0), 0);

    res.json({
      total_earned: total,
      total_withdrawn: 0,
      pending_balance: 0,
      count: rewards.length,
    });
  } catch (error) {
    console.error('Get reward stats error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as rewardsRoutes };