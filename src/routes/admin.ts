import { Router, Response } from "express";
import crypto from "crypto";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { requireAdmin } from "../middleware/admin";
import { body, validationResult } from "express-validator";

const router = Router();

// GET /api/admin/analytics - Get admin analytics/statistics
router.get('/analytics', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const userCount = await collections.users.countDocuments();
    const oppCount = await collections.opportunities.countDocuments({ status: 'approved' });
    const appCount = await collections.opportunityInteractions.countDocuments({ status: 'applied' });
    const surveyCount = await collections.surveys.countDocuments();
    
    const xpStats = await collections.users.aggregate([
      { $group: { _id: null, total: { $sum: "$xp" } } },
    ]).exec();

    const rewardsStats = await collections.transactions.aggregate([
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]).exec();

    res.json({
      users: userCount,
      opps: oppCount,
      apps: appCount,
      pulses: surveyCount,
      xp: xpStats[0]?.total ?? 0,
      rewards: rewardsStats[0]?.total ?? 0,
    });
  } catch (error) {
    console.error('Get admin analytics error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/top-opportunities - Get top opportunities by views
router.get('/top-opportunities', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    
    // Get top opportunities by view count (derived from interactions)
    const topOpps = await collections.opportunityInteractions.aggregate([
      { $match: { status: 'viewed' } },
      { $group: { _id: '$opportunityId', views_count: { $sum: 1 } } },
      { $sort: { views_count: -1 } },
      { $limit: 10 },
      {
        $lookup: {
          from: 'opportunities',
          localField: '_id',
          foreignField: '_id',
          as: 'opportunity',
        },
      },
      { $unwind: '$opportunity' },
      {
        $project: {
          id: '$_id',
          title_en: '$opportunity.title',
          title_fr: '$opportunity.title', // Fallback to same for now
          type: '$opportunity.type',
          views_count: 1,
        },
      },
    ]).exec();

    res.json(topOpps);
  } catch (error) {
    console.error('Get top opportunities error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/pending-opportunities - Get pending/draft opportunities for moderation
router.get('/pending-opportunities', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    
    const pendingOpps = await collections.opportunities
      .find({ status: { $in: ['pending', 'draft'] } })
      .sort({ createdAt: -1 })
      .lean();

    res.json(
      (pendingOpps || []).map((opp: any) => ({
        id: opp._id,
        title: opp.title,
        status: opp.status,
        createdAt: opp.createdAt,
      }))
    );
  } catch (error) {
    console.error('Get pending opportunities error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/pulse-insights - Get existing pulse insights
router.get('/pulse-insights', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    
    // For now, return empty array as pulse_insights collection doesn't exist yet
    // In production, this would query a pulse_insights collection
    res.json([]);
  } catch (error) {
    console.error('Get pulse insights error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/pulse-insights - Create/save pulse insight
router.post('/pulse-insights', authenticate, requireAdmin, [
  body('pulse_id').isString().notEmpty(),
  body('summary_en').isString(),
  body('summary_fr').isString(),
  body('stats').optional().isObject(),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { pulse_id, summary_en, summary_fr, stats } = req.body;

  try {
    // For now, just return success as pulse_insights collection doesn't exist
    // In production, this would save to a pulse_insights collection
    res.status(201).json({
      id: crypto.randomUUID(),
      pulse_id,
      summary_en,
      summary_fr,
      stats,
      generated_at: new Date(),
    });
  } catch (error) {
    console.error('Create pulse insight error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/stats - Get admin statistics (legacy endpoint)
router.get('/stats', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const surveyCount = await collections.surveys.countDocuments();
    const responseCount = await collections.surveyResponses.countDocuments();
    const reportCount = await collections.reports.countDocuments();
    const userCount = await collections.users.countDocuments();
    
    const totalPaidResult = await collections.surveyResponses.aggregate([
      { $group: { _id: null, total: { $sum: "$reward" } } },
    ]).exec();

    res.json({
      surveys: surveyCount,
      responses: responseCount,
      reports: reportCount,
      users: userCount,
      totalPaid: totalPaidResult[0]?.total ?? 0,
    });
  } catch (error) {
    console.error('Get admin stats error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/surveys - List all surveys
router.get('/surveys', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const surveys = await collections.surveys
      .find({})
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      surveys: surveys || [],
      count: surveys?.length || 0,
    });
  } catch (error) {
    console.error('Get surveys error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/surveys - Create new survey
router.post('/surveys', authenticate, requireAdmin, [
  body('title').isString().isLength({ min: 3, max: 200 }).trim(),
  body('description').isString().isLength({ min: 10, max: 1000 }).trim(),
  body('reward').isInt({ min: 1, max: 10000 }),
  body('questions').isArray({ min: 1 }),
  body('questions.*.id').isString(),
  body('questions.*.text').isString().isLength({ min: 5, max: 500 }),
  body('questions.*.options').isArray({ min: 2, max: 10 }),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { title, description, reward, questions } = req.body;

  try {
    const collections = await getCollections();
    const survey = {
      _id: crypto.randomUUID(),
      title,
      description,
      reward,
      questions,
      isActive: true,
      createdBy: req.user!.id,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    await collections.surveys.create(survey);
    res.status(201).json({ survey });
  } catch (error) {
    console.error('Create survey error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/admin/surveys/:id - Update survey
router.put('/surveys/:id', authenticate, requireAdmin, [
  body('title').optional().isString().trim(),
  body('description').optional().isString().trim(),
  body('reward').optional().isInt({ min: 1 }),
  body('isActive').optional().isBoolean(),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { id } = req.params;
  const updateData: any = { updatedAt: new Date() };
  if (req.body.title) updateData.title = req.body.title;
  if (req.body.description) updateData.description = req.body.description;
  if (req.body.reward) updateData.reward = req.body.reward;
  if (req.body.isActive !== undefined) updateData.isActive = req.body.isActive;

  try {
    const collections = await getCollections();
    const updated = await collections.surveys.findByIdAndUpdate(id, updateData, { new: true });

    if (!updated) {
      return res.status(404).json({ error: 'Survey not found' });
    }

    res.json({ survey: updated });
  } catch (error) {
    console.error('Update survey error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/admin/surveys/:id - Delete survey
router.delete('/surveys/:id', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;

  try {
    const collections = await getCollections();
    await collections.surveys.deleteOne({ _id: id });
    res.json({ message: 'Survey deleted' });
  } catch (error) {
    console.error('Delete survey error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ============================================================================
// USER MANAGEMENT
// ============================================================================

// GET /api/admin/users - List all users
router.get('/users', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const users = await collections.users
      .find({}, {
        passwordHash: 0,
        emailOtpCode: 0,
        otpCode: 0,
      })
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      users: users || [],
      count: users?.length || 0,
    });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/users/:id - Get user details
router.get('/users/:id', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;

  try {
    const collections = await getCollections();
    const user = await collections.users.findOne({ _id: id }, {
      passwordHash: 0,
      emailOtpCode: 0,
      otpCode: 0,
    }).lean();

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ user });
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/admin/users/:id - Update user (ban, status, etc.)
router.put('/users/:id', authenticate, requireAdmin, [
  body('status').optional().isIn(['active', 'suspended', 'inactive']),
  body('role').optional().isIn(['user', 'admin']),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { id } = req.params;
  const updateData: any = { updatedAt: new Date() };
  if (req.body.status) updateData.status = req.body.status;
  if (req.body.role) updateData.role = req.body.role;

  try {
    const collections = await getCollections();
    const updated = await collections.users.findByIdAndUpdate(id, updateData, { new: true });

    if (!updated) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ user: updated });
  } catch (error) {
    console.error('Update user error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ============================================================================
// OPPORTUNITIES MANAGEMENT
// ============================================================================

// GET /api/admin/opportunities - List all opportunities
router.get('/opportunities', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const opportunities = await collections.opportunities
      .find({})
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      opportunities: opportunities || [],
      count: opportunities?.length || 0,
    });
  } catch (error) {
    console.error('Get opportunities error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/opportunities - Create opportunity
router.post('/opportunities', authenticate, requireAdmin, [
  body('title').isString().notEmpty(),
  body('organization').isString().notEmpty(),
  body('type').isIn(['Job', 'Internship', 'Training', 'Fellowship']),
  body('location').isString().notEmpty(),
  body('deadline').isISO8601(),
  body('description').isString().notEmpty(),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { title, organization, type, location, deadline, description, remote, requirements, benefits, tags } = req.body;

  try {
    const collections = await getCollections();
    const opportunity = {
      _id: crypto.randomUUID(),
      title,
      organization,
      type,
      location,
      remote: remote || false,
      deadline,
      description,
      requirements: requirements || [],
      benefits: benefits || [],
      tags: tags || [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    await collections.opportunities.create(opportunity);
    res.status(201).json({ opportunity });
  } catch (error) {
    console.error('Create opportunity error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/admin/opportunities/:id - Delete opportunity
router.delete('/opportunities/:id', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;

  try {
    const collections = await getCollections();
    await collections.opportunities.deleteOne({ _id: id });
    res.json({ message: 'Opportunity deleted' });
  } catch (error) {
    console.error('Delete opportunity error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as adminRoutes };