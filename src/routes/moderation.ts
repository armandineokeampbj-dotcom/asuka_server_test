import { Router, Response } from "express";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { requireAdmin } from "../middleware/admin";
import { ObjectId } from "mongodb";

const router = Router();

// GET /api/moderation - List all reports
router.get('/', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const reports = await collections.reports
      .find({})
      .sort({ createdAt: -1 })
      .lean();
    
    res.json({
      reports: (reports || []).map((r: any) => ({
        id: r._id,
        title: r.title,
        description: r.description,
        category: r.category,
        status: r.status || 'open',
        reportedBy: r.reportedBy,
        targetId: r.targetId,
        createdAt: r.createdAt,
      })),
    });
  } catch (error) {
    console.error('Get reports error:', error);
    res.status(500).json({ error: 'Failed to fetch reports' });
  }
});

// POST /api/moderation - Create report
router.post('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { title, description, category, targetId } = req.body;
    if (!title || !category) {
      return res.status(400).json({ error: 'title and category required' });
    }

    const collections = await getCollections();
    const result = await (collections.reports.create({
      title,
      description: description || '',
      category,
      targetId: targetId || null,
      reportedBy: req.userId || req.user!.id,
      status: 'open',
      createdAt: new Date(),
    }) as any);

    res.status(201).json({
      id: result._id,
      title: result.title,
      description: result.description,
      category: result.category,
      status: result.status,
    });
  } catch (error) {
    console.error('Create report error:', error);
    res.status(500).json({ error: 'Failed to create report' });
  }
});

// PUT /api/moderation/:id/status - Update report status (admin only)
router.put('/:id/status', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['open', 'investigating', 'resolved', 'dismissed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const collections = await getCollections();
    const result = await collections.reports.updateOne(
      { _id: new ObjectId(id) },
      { $set: { status, updatedAt: new Date() } }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ error: 'Report not found' });
    }

    res.json({ status });
  } catch (error) {
    console.error('Update report status error:', error);
    res.status(500).json({ error: 'Failed to update report status' });
  }
});

export { router as moderationRoutes };
