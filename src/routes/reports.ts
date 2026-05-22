import { Router, Response } from "express";
import crypto from "crypto";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { body, validationResult } from "express-validator";

const router = Router();

// GET /api/reports - Get user's reports
router.get('/', authenticate, async (req: AuthRequest, res) => {
  try {
    const collections = await getCollections();
    const userReports = await collections.reports
      .find({ userId: req.user!.id })
      .sort({ createdAt: -1 })
      .lean();

    res.json({ reports: userReports });
  } catch (error) {
    console.error('Get reports error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/reports - Submit new report
router.post('/', authenticate, [
  body('category').isIn(['security', 'conflict', 'community']),
  body('description').isString().isLength({ min: 10 }),
  body('location').isString().isLength({ min: 2 }),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { category, description, location } = req.body;

  try {
    const collections = await getCollections();
    const report = {
      _id: crypto.randomUUID(),
      userId: req.user!.id,
      category,
      description,
      location,
      status: "Under review" as const,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    await collections.reports.create(report);
    res.json({ report });
  } catch (error) {
    console.error('Submit report error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as reportRoutes };