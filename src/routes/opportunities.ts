import { Router, Response } from "express";
import crypto from "crypto";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";

const router = Router();

// GET /api/opportunities - List all opportunities
router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const opps = await collections.opportunities.find({ status: 'approved' }).lean();
    res.json({ opportunities: opps || [] });
  } catch (error) {
    console.error('Get opportunities error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/opportunities/applications - Get user's applications
router.get('/applications', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const interactions = await collections.opportunityInteractions
      .find({ userId: req.user!.id, status: 'applied' })
      .select({ opportunityId: 1, status: 1, _id: 0 })
      .lean();

    res.json({
      applications: (interactions || []).map((i: any) => ({
        opportunity_id: i.opportunityId,
        status: i.status,
      })),
    });
  } catch (error) {
    console.error('Get applications error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/opportunities/saved - Get user's saved opportunities
// Must be registered BEFORE /:id routes
router.get('/saved', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const savedInteractions = await collections.opportunityInteractions
      .find({ userId: req.user!.id, status: 'saved' })
      .sort({ updatedAt: -1 })
      .lean();

    const ids = (savedInteractions || []).map((i: any) => i.opportunityId);
    const opportunities = ids.length > 0
      ? await collections.opportunities.find({ _id: { $in: ids } }).lean()
      : [];

    res.json({ opportunities });
  } catch (error) {
    console.error('Get saved opportunities error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/opportunities/:id/view - Increment views_count (must be BEFORE /:id)
router.post('/:id/view', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    await collections.opportunities.updateOne(
      { _id: req.params.id, status: 'approved' },
      { $inc: { views_count: 1 } }
    );
    res.json({ ok: true });
  } catch (error) {
    console.error('View count error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/opportunities/:id - Get single opportunity
// Must be registered AFTER /applications and /saved
router.get('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const opp = await collections.opportunities.findOne({ _id: req.params.id, status: 'approved' }).lean();
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });
    res.json({ opportunity: opp });
  } catch (error) {
    console.error('Get opportunity error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/opportunities/:id/apply - Apply to an opportunity
router.post('/:id/apply', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const opportunityId = req.params.id;
    const collections = await getCollections();

    const opp = await collections.opportunities.findOne({ _id: opportunityId });
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });

    // Already applied?
    const existing = await collections.opportunityInteractions.findOne(
      { userId: req.user!.id, opportunityId, status: 'applied' }
    );
    if (existing) return res.json({ success: true, alreadyApplied: true });

    // Create or upgrade existing interaction
    let interaction = await collections.opportunityInteractions.findOne(
      { userId: req.user!.id, opportunityId }
    );
    if (interaction) {
      interaction.status = 'applied';
      interaction.updatedAt = new Date();
      await interaction.save();
    } else {
      interaction = await collections.opportunityInteractions.create({
        _id: crypto.randomUUID(),
        userId: req.user!.id,
        opportunityId,
        status: 'applied',
        updatedAt: new Date(),
      });
    }

    res.json({ success: true, alreadyApplied: false });
  } catch (error) {
    console.error('Apply error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/opportunities/:id/save - Toggle save an opportunity
router.post('/:id/save', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const opportunityId = req.params.id;
    const collections = await getCollections();

    const opp = await collections.opportunities.findOne({ _id: opportunityId });
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });

    // Toggle: if already saved, remove it
    const saved = await collections.opportunityInteractions.findOne(
      { userId: req.user!.id, opportunityId, status: 'saved' }
    );
    if (saved) {
      await collections.opportunityInteractions.deleteOne({ _id: saved._id });
      return res.json({ saved: false });
    }

    // Create or update interaction to saved
    let interaction = await collections.opportunityInteractions.findOne(
      { userId: req.user!.id, opportunityId }
    );
    if (interaction) {
      interaction.status = 'saved';
      interaction.updatedAt = new Date();
      await interaction.save();
    } else {
      await collections.opportunityInteractions.create({
        _id: crypto.randomUUID(),
        userId: req.user!.id,
        opportunityId,
        status: 'saved',
        updatedAt: new Date(),
      });
    }

    res.json({ saved: true });
  } catch (error) {
    console.error('Save error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/opportunities/:id/interaction - Update interaction status
router.put('/:id/interaction', authenticate, async (req: AuthRequest, res: Response) => {
  const { status } = req.body;
  const valid = ['viewed', 'saved', 'applied'];
  if (!valid.includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }

  const opportunityId = req.params.id;

  try {
    const collections = await getCollections();
    const opp = await collections.opportunities.findOne({ _id: opportunityId });
    if (!opp) return res.status(404).json({ error: 'Opportunity not found' });

    let interaction = await collections.opportunityInteractions.findOne(
      { userId: req.user!.id, opportunityId }
    );
    if (interaction) {
      interaction.status = status;
      interaction.updatedAt = new Date();
      await interaction.save();
    } else {
      interaction = await collections.opportunityInteractions.create({
        _id: crypto.randomUUID(),
        userId: req.user!.id,
        opportunityId,
        status,
        updatedAt: new Date(),
      });
    }

    res.json({ interaction: { id: interaction!._id, opportunityId, status } });
  } catch (error) {
    console.error('Update interaction error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as opportunityRoutes };
