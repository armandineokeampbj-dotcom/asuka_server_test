import { Router, Response } from "express";
import { randomUUID } from "crypto";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { requireAnyAdmin, requireEditor } from "../middleware/admin-roles";

const router = Router();

// GET /api/moderation - List all reports
router.get('/', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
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

// POST /api/moderation - Create report (any authenticated user)
router.post('/', authenticate, async (req: AuthRequest, res: Response) => {
  const { title, description, category, targetId } = req.body;
  if (!title || !category) return res.status(400).json({ error: 'title and category required' });

  try {
    const collections = await getCollections();
    const report = await (collections.reports.create({
      _id: randomUUID(),
      title,
      description: description || '',
      category,
      targetId: targetId || null,
      reportedBy: req.user!.id,
      status: 'open',
      createdAt: new Date(),
      updatedAt: new Date(),
    }) as any);

    res.status(201).json({
      id: report._id,
      title: report.title,
      description: report.description,
      category: report.category,
      status: report.status,
    });
  } catch (error) {
    console.error('Create report error:', error);
    res.status(500).json({ error: 'Failed to create report' });
  }
});

// PUT /api/moderation/:id/status - Update report status (admin only)
router.put('/:id/status', authenticate, requireAnyAdmin, requireEditor, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const { status } = req.body;

  const valid = ['open', 'investigating', 'resolved', 'dismissed'];
  if (!valid.includes(status)) return res.status(400).json({ error: 'Invalid status' });

  try {
    const collections = await getCollections();
    const result = await collections.reports.updateOne(
      { _id: id },
      { $set: { status, updatedAt: new Date() } }
    );
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Report not found' });
    res.json({ status });
  } catch (error) {
    console.error('Update report status error:', error);
    res.status(500).json({ error: 'Failed to update report status' });
  }
});

export { router as moderationRoutes };
