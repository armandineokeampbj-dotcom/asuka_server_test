import { Router } from "express";
import { Response } from "express";
import crypto from "crypto";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { body, validationResult } from "express-validator";

const router = Router();

// Validation constraints
const MIN_WITHDRAWAL = 1000; // Minimum 1000 units
const MAX_WITHDRAWAL = 500000; // Maximum 500,000 units

// GET /api/wallet - Get wallet balance
router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const balanceResult = await collections.transactions.aggregate([
      { $match: { userId: req.user!.id } },
      { $group: { _id: null, balance: { $sum: "$amount" } } },
    ]).exec();

    const balance = balanceResult[0]?.balance || 0;

    res.json({ balance });
  } catch (error) {
    console.error('Get balance error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/wallet/transactions - Get transaction history
router.get('/transactions', authenticate, async (req: AuthRequest, res) => {
  try {
    const collections = await getCollections();
    const userTransactions = await collections.transactions
      .find({ userId: req.user!.id })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.json({ transactions: userTransactions });
  } catch (error) {
    console.error('Get transactions error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/wallet/withdrawals - Initiate withdrawal
router.post('/withdrawals', authenticate, [
  body('operator').isIn(['MTN', 'Moov']).withMessage('Invalid operator'),
  body('phone').isMobilePhone('any').withMessage('Invalid phone number'),
  body('amount')
    .isInt({ min: MIN_WITHDRAWAL, max: MAX_WITHDRAWAL })
    .withMessage(`Amount must be between ${MIN_WITHDRAWAL} and ${MAX_WITHDRAWAL}`),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { operator, phone, amount } = req.body;

  try {
    const collections = await getCollections();
    const balanceResult = await collections.transactions.aggregate([
      { $match: { userId: req.user!.id } },
      { $group: { _id: null, balance: { $sum: "$amount" } } },
    ]).exec();

    const balance = balanceResult[0]?.balance ?? 0;
    if (balance < amount) {
      return res.status(400).json({ 
        error: 'Insufficient balance',
        balance,
        requested: amount,
      });
    }

    const transaction = {
      _id: crypto.randomUUID(),
      userId: req.user!.id,
      type: "withdraw" as const,
      label: `Withdrawal to ${operator} ${phone}`,
      amount: -amount,
      createdAt: new Date(),
    };

    await collections.transactions.create(transaction);

    res.status(201).json({
      transaction,
      newBalance: balance - amount,
      status: 'pending' // TODO: Integrate with payment provider
    });
  } catch (error) {
    console.error('Withdrawal error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as walletRoutes };