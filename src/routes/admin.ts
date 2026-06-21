import { Router, Response } from "express";
import crypto from "crypto";
import mongoose from "mongoose";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { requireAnyAdmin, requireEditor } from "../middleware/admin-roles";
import { body, validationResult } from "express-validator";
import { generateSurveyXlsx, sanitizeFilename } from "../utils/survey-xlsx";
import { buildProfileSlug } from "../utils/slug";

const router = Router();

// GET /api/admin/analytics - Get admin analytics/statistics
router.get('/analytics', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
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
router.get('/top-opportunities', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();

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
          title_fr: '$opportunity.title',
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
router.get('/pending-opportunities', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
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
router.get('/pulse-insights', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  try {
    res.json([]);
  } catch (error) {
    console.error('Get pulse insights error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/pulse-insights - Create/save pulse insight
router.post('/pulse-insights', authenticate, requireAnyAdmin, requireEditor, [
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
router.get('/stats', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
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

// GET /api/admin/surveys - List all surveys (returns multilingual fields)
router.get('/surveys', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const surveys = await collections.surveys
      .find({})
      .sort({ createdAt: -1 })
      .lean();

    const mapped = (surveys || []).map((s: any) => ({
      _id: s._id,
      title_fr: s.title_fr ?? s.title ?? '',
      title_en: s.title_en ?? s.title ?? '',
      description_fr: s.description_fr ?? s.description ?? '',
      description_en: s.description_en ?? s.description ?? '',
      questions: (s.questions || []).map((q: any) => ({
        id: q.id,
        text_fr: q.text_fr ?? q.text ?? '',
        text_en: q.text_en ?? q.text ?? '',
        options: q.options || [],
      })),
      reward_xp: s.reward_xp ?? s.reward ?? 0,
      active: s.active ?? s.isActive ?? true,
      is_public: s.is_public !== false,
      is_anonymous: s.is_anonymous !== false,
      age_min: s.age_min ?? null,
      age_max: s.age_max ?? null,
      gender_restriction: s.gender_restriction ?? null,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    }));

    res.json({ surveys: mapped, count: mapped.length });
  } catch (error) {
    console.error('Get surveys error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/surveys - Create new survey (multilingual)
router.post('/surveys', authenticate, requireAnyAdmin, requireEditor, [
  body('questions').isArray({ min: 1 }),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const {
    title_fr, title_en, title,
    description_fr, description_en, description,
    questions,
    reward_xp, reward,
    active,
    is_public, is_anonymous,
    age_min, age_max,
    gender_restriction,
  } = req.body;

  const resolvedTitle = title_fr || title_en || title || '';
  if (!resolvedTitle) {
    return res.status(400).json({ error: 'title_fr or title_en is required' });
  }

  try {
    const collections = await getCollections();
    const survey: any = {
      _id: crypto.randomUUID(),
      title: resolvedTitle,
      description: description_fr || description_en || description || '',
      reward: reward_xp ?? reward ?? 0,
      questions: (questions || []).map((q: any) => ({
        id: crypto.randomUUID(),
        text: q.text_fr || q.text_en || q.text || '',
        text_fr: q.text_fr || '',
        text_en: q.text_en || '',
        options: q.options || [],
      })),
      isActive: active !== false,
      title_fr: title_fr || resolvedTitle,
      title_en: title_en || resolvedTitle,
      description_fr: description_fr || description || '',
      description_en: description_en || description || '',
      reward_xp: reward_xp ?? reward ?? 0,
      active: active !== false,
      is_public: is_public !== false,
      is_anonymous: is_anonymous !== false,
      age_min: (age_min !== undefined && age_min !== null && age_min !== '') ? Number(age_min) : null,
      age_max: (age_max !== undefined && age_max !== null && age_max !== '') ? Number(age_max) : null,
      gender_restriction: gender_restriction || null,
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
router.put('/surveys/:id', authenticate, requireAnyAdmin, requireEditor, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const update: any = { updatedAt: new Date() };

  if (req.body.title_fr !== undefined) update.title_fr = req.body.title_fr;
  if (req.body.title_en !== undefined) update.title_en = req.body.title_en;
  if (req.body.title !== undefined) update.title = req.body.title;
  if (req.body.description_fr !== undefined) update.description_fr = req.body.description_fr;
  if (req.body.description_en !== undefined) update.description_en = req.body.description_en;
  if (req.body.description !== undefined) update.description = req.body.description;
  if (req.body.reward_xp !== undefined) { update.reward_xp = req.body.reward_xp; update.reward = req.body.reward_xp; }
  if (req.body.reward !== undefined) update.reward = req.body.reward;
  if (req.body.active !== undefined) { update.active = req.body.active; update.isActive = req.body.active; }
  if (req.body.isActive !== undefined) update.isActive = req.body.isActive;
  if (req.body.questions !== undefined) update.questions = req.body.questions;
  if (req.body.is_public !== undefined) update.is_public = req.body.is_public;
  if (req.body.is_anonymous !== undefined) update.is_anonymous = req.body.is_anonymous;
  if (req.body.age_min !== undefined) update.age_min = req.body.age_min !== '' && req.body.age_min !== null ? Number(req.body.age_min) : null;
  if (req.body.age_max !== undefined) update.age_max = req.body.age_max !== '' && req.body.age_max !== null ? Number(req.body.age_max) : null;
  if (req.body.gender_restriction !== undefined) update.gender_restriction = req.body.gender_restriction || null;

  try {
    const collections = await getCollections();
    const updated = await collections.surveys.findOneAndUpdate({ _id: id }, update, { new: true });
    if (!updated) return res.status(404).json({ error: 'Survey not found' });
    res.json({ survey: updated });
  } catch (error) {
    console.error('Update survey error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/admin/surveys/:id - Delete survey
router.delete('/surveys/:id', authenticate, requireAnyAdmin, requireEditor, async (req: AuthRequest, res: Response) => {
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

// GET /api/admin/surveys/:id/responses - Analytics & responses for a survey
router.get('/surveys/:id/responses', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  try {
    const collections = await getCollections();

    const survey = await collections.surveys.findOne({ _id: id }).lean();
    if (!survey) return res.status(404).json({ error: 'Survey not found' });

    const responses = await collections.surveyResponses
      .find({ surveyId: id })
      .sort({ createdAt: -1 })
      .lean();

    // Enrich with user info
    const userIds = [...new Set(responses.filter((r: any) => r.userId).map((r: any) => r.userId))];
    let userMap: Record<string, any> = {};
    if (userIds.length > 0) {
      const users = await collections.users
        .find({ _id: { $in: userIds as string[] } }, { firstName: 1, lastName: 1, email: 1 })
        .lean();
      userMap = Object.fromEntries((users as any[]).map((u) => [u._id, u]));
    }

    const total = responses.length;
    const totalXP = responses.reduce((sum: number, r: any) => sum + (r.reward ?? 0), 0);
    const lastResponse = total > 0 ? (responses[0] as any).createdAt : null;

    // Timeline — last 30 days, pre-filled with zeros
    const timelineMap: Record<string, number> = {};
    for (let i = 30; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      timelineMap[d.toISOString().slice(0, 10)] = 0;
    }
    for (const r of responses) {
      const key = new Date((r as any).createdAt).toISOString().slice(0, 10);
      if (key in timelineMap) timelineMap[key]++;
    }
    const timeline = Object.entries(timelineMap).map(([date, count]) => ({ date, count }));

    // Per-question option counts
    const rawCounts: Record<string, Record<string, number>> = {};
    for (const r of responses) {
      for (const [qId, opt] of Object.entries((r as any).answers ?? {})) {
        if (!rawCounts[qId]) rawCounts[qId] = {};
        const optStr = String(opt);
        rawCounts[qId][optStr] = (rawCounts[qId][optStr] ?? 0) + 1;
      }
    }

    const questionStats = ((survey as any).questions ?? []).map((q: any) => {
      const qId = q.id ?? String(q._id);
      const optCounts = rawCounts[qId] ?? {};
      const answeredCount = Object.values(optCounts).reduce((a: number, b: number) => a + b, 0);
      return {
        id: qId,
        text_fr: q.text_fr ?? q.text ?? '',
        text_en: q.text_en ?? q.text ?? '',
        options: (q.options ?? []).map((label: string) => ({
          label,
          count: optCounts[label] ?? 0,
          percentage: answeredCount > 0 ? Math.round(((optCounts[label] ?? 0) / answeredCount) * 100) : 0,
        })),
        answered: answeredCount,
      };
    });

    // Formatted response list
    const formattedResponses = (responses as any[]).map((r) => {
      const u = r.userId ? userMap[r.userId] : null;
      return {
        id: r._id,
        userId: r.userId ?? null,
        userName: u ? `${u.firstName} ${u.lastName}` : null,
        userEmail: u?.email ?? null,
        respondent_name: r.respondent_name ?? null,
        respondent_firstname: r.respondent_firstname ?? null,
        respondent_email: r.respondent_email ?? null,
        respondent_phone: r.respondent_phone ?? null,
        ip_hash: r.ip_hash ? `${String(r.ip_hash).slice(0, 8)}…` : null,
        answers: r.answers ?? {},
        reward: r.reward ?? 0,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt ?? null,
      };
    });

    res.json({
      survey,
      stats: { total, totalXP, lastResponse, timeline, byQuestion: questionStats },
      responses: formattedResponses,
    });
  } catch (error) {
    console.error('Get survey responses error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/admin/surveys/:id/responses/:responseId - Delete a single response (super_admin only)
router.delete('/surveys/:id/responses/:responseId', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  if (req.user?.adminRole !== 'super_admin') {
    return res.status(403).json({ error: 'Super admin only' });
  }
  const { responseId } = req.params;
  try {
    const collections = await getCollections();
    const result = await collections.surveyResponses.deleteOne({ _id: responseId });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Response not found' });
    res.json({ message: 'Response deleted' });
  } catch (error) {
    console.error('Delete survey response error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/surveys/:id/export-xlsx - Export survey responses as styled Excel file
router.get('/surveys/:id/export-xlsx', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  try {
    const collections = await getCollections();
    const survey = await collections.surveys.findOne({ _id: id }).lean();
    if (!survey) return res.status(404).json({ error: 'Survey not found' });

    const responses = await collections.surveyResponses
      .find({ surveyId: id })
      .sort({ createdAt: -1 })
      .lean();

    // Enrich responses with user info
    const userIds = [...new Set(
      (responses as any[]).filter((r: any) => r.userId).map((r: any) => r.userId)
    )];
    let userMap: Record<string, any> = {};
    if (userIds.length > 0) {
      const users = await collections.users
        .find({ _id: { $in: userIds as string[] } }, { firstName: 1, lastName: 1, email: 1 })
        .lean();
      userMap = Object.fromEntries((users as any[]).map((u: any) => [String(u._id), u]));
    }

    const total = responses.length;
    const totalXP = (responses as any[]).reduce((s: number, r: any) => s + (r.reward ?? 0), 0);
    const lastResponse = total > 0 ? (responses[0] as any).createdAt : null;

    // Compute per-question stats
    const rawCounts: Record<string, Record<string, number>> = {};
    for (const r of responses as any[]) {
      for (const [qId, opt] of Object.entries(r.answers ?? {})) {
        if (!rawCounts[qId]) rawCounts[qId] = {};
        const s = String(opt);
        rawCounts[qId][s] = (rawCounts[qId][s] ?? 0) + 1;
      }
    }

    const byQuestion = ((survey as any).questions ?? []).map((q: any, qi: number) => {
      const qId = q.id ?? String(q._id ?? qi);
      const optCounts = rawCounts[qId] ?? {};
      const answered = Object.values(optCounts).reduce((a: number, b: any) => a + Number(b), 0);
      return {
        id: qId,
        text_fr: q.text_fr ?? q.text ?? '',
        text_en: q.text_en ?? q.text ?? '',
        options: (q.options ?? []).map((label: string) => ({
          label,
          count: optCounts[label] ?? 0,
          percentage: answered > 0 ? Math.round(((optCounts[label] ?? 0) / answered) * 100) : 0,
        })),
        answered,
      };
    });

    const formattedResponses = (responses as any[]).map((r: any) => {
      const u = r.userId ? userMap[String(r.userId)] : null;
      return {
        id: r._id,
        userId: r.userId ?? null,
        userName: u ? `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() : null,
        userEmail: u?.email ?? null,
        respondent_name: r.respondent_name ?? null,
        respondent_firstname: r.respondent_firstname ?? null,
        respondent_email: r.respondent_email ?? null,
        respondent_phone: r.respondent_phone ?? null,
        ip_hash: r.ip_hash ? `${String(r.ip_hash).slice(0, 8)}…` : null,
        answers: r.answers ?? {},
        reward: r.reward ?? 0,
        createdAt: r.createdAt,
      };
    });

    const wb = await generateSurveyXlsx({
      survey,
      responses: formattedResponses,
      stats: { total, totalXP, lastResponse, byQuestion },
    });

    const safeName = sanitizeFilename((survey as any).title_fr || (survey as any).title_en || 'sondage');
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const filename = `Sondage_${safeName}_${dateStr}.xlsx`;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.setHeader('Cache-Control', 'no-cache, no-store');

    await wb.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('Export xlsx error:', error);
    if (!res.headersSent) res.status(500).json({ error: 'Export failed' });
  }
});

// ============================================================================
// USER MANAGEMENT
// ============================================================================

// GET /api/admin/users - List all users
router.get('/users', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const isSuper = req.user?.adminRole === 'super_admin';
    const userFilter = isSuper ? {} : { role: 'user' };
    const users = await collections.users
      .find(userFilter as any, {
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
router.get('/users/:id', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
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

// PATCH /api/admin/users/:id/email - Update user email
router.patch('/users/:id/email', authenticate, requireAnyAdmin, requireEditor, [
  body('email').isEmail().customSanitizer((v: string) => v.toLowerCase().trim()).withMessage('Email invalide'),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ error: errors.array()[0].msg });
  }

  const { id } = req.params;
  const { email } = req.body;

  try {
    const collections = await getCollections();

    const existing = await collections.users.findOne({ email, _id: { $ne: id } } as any);
    if (existing) {
      return res.status(409).json({ error: 'Cet email est déjà utilisé par un autre compte.' });
    }

    const updated = await collections.users.findByIdAndUpdate(
      id,
      { $set: { email, updatedAt: new Date() } } as any,
      { new: true }
    );

    if (!updated) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ success: true, user: { id: updated._id, email: updated.email } });
  } catch (error) {
    console.error('Update user email error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/admin/users/:id - Update user (ban, status, etc.)
router.put('/users/:id', authenticate, requireAnyAdmin, requireEditor, [
  body('status').optional().isIn(['active', 'suspended', 'inactive']),
  body('role').optional().isIn(['user', 'admin_super', 'admin_b', 'collaborator_c']),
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

// GET /api/admin/opportunities - List all opportunities with interaction stats
router.get('/opportunities', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const opportunities = await collections.opportunities
      .find({})
      .sort({ createdAt: -1 })
      .lean();

    // Attach save/apply counts per opportunity
    const interactionCounts = await collections.opportunityInteractions.aggregate([
      { $group: { _id: '$opportunityId', saved: { $sum: { $cond: [{ $eq: ['$status', 'saved'] }, 1, 0] } }, applied: { $sum: { $cond: [{ $eq: ['$status', 'applied'] }, 1, 0] } } } },
    ]);
    const countsMap: Record<string, { saved: number; applied: number }> = {};
    for (const c of interactionCounts as any[]) countsMap[c._id] = { saved: c.saved, applied: c.applied };

    const result = (opportunities || []).map((o: any) => ({ ...o, stats: countsMap[o._id] ?? { saved: 0, applied: 0 } }));

    res.json({ opportunities: result, count: result.length });
  } catch (error) {
    console.error('Get opportunities error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/opportunities - Create opportunity
router.post('/opportunities', authenticate, requireAnyAdmin, requireEditor, async (req: AuthRequest, res: Response) => {
  const b = req.body;
  const titleFr = b.title_fr ?? b.title ?? '';
  const titleEn = b.title_en ?? b.title ?? '';
  if (!titleFr && !titleEn) {
    return res.status(400).json({ error: 'title_fr or title_en is required' });
  }

  try {
    const collections = await getCollections();
    const toArr = (v: any) => Array.isArray(v) ? v : (typeof v === 'string' && v ? v.split(',').map((s: string) => s.trim()).filter(Boolean) : []);
    const opportunity = {
      _id: crypto.randomUUID(),
      title: titleFr || titleEn,
      title_fr: titleFr,
      title_en: titleEn,
      organization: b.organization ?? '',
      type: b.type ?? 'other',
      location: b.location ?? '',
      country: b.country ?? '',
      remote: b.remote ?? false,
      deadline: b.deadline ?? '',
      description: b.description_fr ?? b.description ?? '',
      description_fr: b.description_fr ?? b.description ?? '',
      description_en: b.description_en ?? '',
      link: b.link ?? '',
      emoji: b.emoji ?? '',
      skills: toArr(b.skills),
      tags: toArr(b.tags),
      languages: toArr(b.languages),
      requirements: toArr(b.requirements),
      benefits: toArr(b.benefits),
      status: 'approved',
      views_count: 0,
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

// PUT /api/admin/opportunities/:id - Update opportunity (status, fields)
router.put('/opportunities/:id', authenticate, requireAnyAdmin, requireEditor, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const update: any = { updatedAt: new Date() };

  const toArr = (v: any) => Array.isArray(v) ? v : (typeof v === 'string' && v ? v.split(',').map((s: string) => s.trim()).filter(Boolean) : []);
  const allowed = ['title', 'title_fr', 'title_en', 'organization', 'type', 'location', 'country', 'remote', 'deadline', 'description', 'description_fr', 'description_en', 'link', 'emoji', 'status'];
  const arrFields = ['skills', 'tags', 'languages', 'requirements', 'benefits'];
  for (const key of allowed) {
    if (req.body[key] !== undefined) update[key] = req.body[key];
  }
  for (const key of arrFields) {
    if (req.body[key] !== undefined) update[key] = toArr(req.body[key]);
  }

  try {
    const collections = await getCollections();
    const updated = await collections.opportunities.findOneAndUpdate({ _id: id }, { $set: update }, { new: true });
    if (!updated) return res.status(404).json({ error: 'Opportunity not found' });
    res.json({ opportunity: updated });
  } catch (error) {
    console.error('Update opportunity error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/admin/opportunities/:id - Delete opportunity
router.delete('/opportunities/:id', authenticate, requireAnyAdmin, requireEditor, async (req: AuthRequest, res: Response) => {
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

// POST /api/admin/fix-profile-slugs — régénère les profileSlug manquants pour tous les users
router.post('/fix-profile-slugs', authenticate, requireAnyAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    await getCollections(); // ensure connected
    const db = mongoose.connection.db;
    const users = await db.collection('users')
      .find({ $or: [{ profileSlug: { $exists: false } }, { profileSlug: null }, { profileSlug: '' }] })
      .toArray();
    let fixed = 0;
    let skipped = 0;
    for (const u of users) {
      const slug = buildProfileSlug(
        (u as any).firstName ?? 'user',
        (u as any).lastName ?? 'profile',
      );
      try {
        await db.collection('users').updateOne({ _id: u._id }, { $set: { profileSlug: slug } });
        fixed++;
      } catch {
        skipped++;
      }
    }
    res.json({ fixed, skipped, total: users.length });
  } catch (err) {
    console.error('[admin] fix-profile-slugs error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/set-user-slug — force un slug spécifique pour un user (par email ou id)
router.post('/set-user-slug', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  const { userId, email, slug } = req.body as { userId?: string; email?: string; slug?: string };
  if (!slug) return res.status(400).json({ error: 'slug is required' });
  if (!userId && !email) return res.status(400).json({ error: 'userId or email is required' });
  try {
    await getCollections(); // ensure connected
    const db = mongoose.connection.db;
    const filter = userId ? { _id: userId as any } : { email };
    const result = await db.collection('users').updateOne(filter, { $set: { profileSlug: slug } });
    if (result.matchedCount === 0) return res.status(404).json({ error: 'User not found' });
    res.json({ ok: true, slug, modified: result.modifiedCount });
  } catch (err: any) {
    if (err?.code === 11000) return res.status(409).json({ error: 'Slug already used by another user' });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/check-user-slug/:email — diagnostic : retourne le slug stocké pour cet email
router.get('/check-user-slug/:email', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  try {
    await getCollections();
    const db = mongoose.connection.db;
    const u = await db.collection('users').findOne(
      { email: req.params.email },
      { projection: { _id: 1, firstName: 1, lastName: 1, email: 1, profileSlug: 1, visibility: 1 } }
    );
    if (!u) return res.status(404).json({ error: 'User not found' });
    res.json({ _id: u._id, name: `${u.firstName} ${u.lastName}`, email: u.email, profileSlug: u.profileSlug ?? null, visibility: u.visibility });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as adminRoutes };
