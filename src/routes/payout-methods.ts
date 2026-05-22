import { Router, Response } from 'express';
import crypto from 'crypto';
import { body, validationResult } from 'express-validator';
import { getCollections } from '../db';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();

// GET /api/payout-methods - Get user's payout methods
router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const user = await collections.users.findOne({ _id: req.user!.id });

    const payoutMethods = user?.payoutMethods || [];

    res.json({
      payout_methods: payoutMethods,
    });
  } catch (error) {
    console.error('Get payout methods error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/payout-methods - Add payout method
router.post(
  '/',
  authenticate,
  [
    body('method_type').isString().notEmpty(),
    body('details').isObject(),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { method_type, details } = req.body;

    try {
      const collections = await getCollections();
      const user = await collections.users.findOne({ _id: req.user!.id });
      
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }

      const payoutMethods = user.payoutMethods || [];
      const isDefault = payoutMethods.length === 0;

      const newMethod = {
        id: crypto.randomUUID(),
        method_type,
        details,
        is_default: isDefault,
        created_at: new Date(),
      };

      payoutMethods.push(newMethod as any);

      await collections.users.findOneAndUpdate(
        { _id: req.user!.id },
        {
          $set: {
            payoutMethods,
            updatedAt: new Date(),
          },
        }
      );

      res.status(201).json({
        payout_method: newMethod,
      });
    } catch (error) {
      console.error('Add payout method error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// DELETE /api/payout-methods/:id - Delete payout method
router.delete('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const methodId = req.params.id;
    const collections = await getCollections();

    const user = await collections.users.findOne({ _id: req.user!.id });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const payoutMethods = (user.payoutMethods || []).filter((m: any) => m.id !== methodId);

    await collections.users.findOneAndUpdate(
      { _id: req.user!.id },
      {
        $set: {
          payoutMethods,
          updatedAt: new Date(),
        },
      }
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Delete payout method error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/payout-methods/:id/set-default - Set default payout method
router.patch('/:id/set-default', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const methodId = req.params.id;
    const collections = await getCollections();

    const user = await collections.users.findOne({ _id: req.user!.id });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const payoutMethods = (user.payoutMethods || []).map((m: any) => ({
      ...m,
      is_default: m.id === methodId,
    }));

    await collections.users.findOneAndUpdate(
      { _id: req.user!.id },
      {
        $set: {
          payoutMethods,
          updatedAt: new Date(),
        },
      }
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Set default payout method error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as payoutMethodsRoutes };