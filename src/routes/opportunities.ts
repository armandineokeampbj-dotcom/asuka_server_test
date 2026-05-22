import { Router, Response } from "express";
import crypto from "crypto";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { body, validationResult } from "express-validator";

const router = Router();

// GET /api/opportunities - Get opportunities with user interactions
router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const opps = await collections.opportunities.find().lean();

    res.json({
      opportunities: opps || [],
    });
  } catch (error) {
    console.error('Get opportunities error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/opportunities/applications - Get user's opportunity applications
router.get('/applications', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const interactions = await collections.opportunityInteractions
      .find({ userId: req.user!.id })
      .select({ opportunityId: 1, status: 1, _id: 0 })
      .lean();

    res.json({
      applications: interactions?.map(i => ({
        opportunity_id: i.opportunityId,
        status: i.status,
      })) || [],
    });
  } catch (error) {
    console.error('Get applications error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/opportunities/:id/apply - Apply to an opportunity
router.post('/:id/apply', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const opportunityId = req.params.id;
    const collections = await getCollections();
    
    const opp = await collections.opportunities.findOne({ _id: opportunityId });
    if (!opp) {
      return res.status(404).json({ error: 'Opportunity not found' });
    }

    const interaction = await collections.opportunityInteractions.findOneAndUpdate(
      { userId: req.user!.id, opportunityId },
      {
        status: 'applied',
        updatedAt: new Date(),
      },
      {
        new: true,
        upsert: true,
        setDefaultsOnInsert: true,
      }
    );

    res.json({
      interaction: {
        id: interaction!._id,
        opportunityId: interaction!.opportunityId,
        status: interaction!.status,
        updatedAt: interaction!.updatedAt,
      },
    });
  } catch (error) {
    console.error('Apply error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/opportunities/:id/save - Save an opportunity
router.post('/:id/save', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const opportunityId = req.params.id;
    const collections = await getCollections();
    
    const opp = await collections.opportunities.findOne({ _id: opportunityId });
    if (!opp) {
      return res.status(404).json({ error: 'Opportunity not found' });
    }

    const interaction = await collections.opportunityInteractions.findOneAndUpdate(
      { userId: req.user!.id, opportunityId },
      {
        status: 'saved',
        updatedAt: new Date(),
      },
      {
        new: true,
        upsert: true,
        setDefaultsOnInsert: true,
      }
    );

    res.json({
      interaction: {
        id: interaction!._id,
        opportunityId: interaction!.opportunityId,
        status: interaction!.status,
        updatedAt: interaction!.updatedAt,
      },
    });
  } catch (error) {
    console.error('Save error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/opportunities/:id/interaction - Update interaction status
router.put('/:id/interaction', authenticate, [
  body('status').isIn(['viewed', 'saved', 'applied']),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const opportunityId = req.params.id;
  const { status } = req.body;

  try {
    const collections = await getCollections();
    const opp = await collections.opportunities.findOne({ _id: opportunityId });
    if (!opp) {
      return res.status(404).json({ error: 'Opportunity not found' });
    }

    const interaction = await collections.opportunityInteractions.findOneAndUpdate(
      { userId: req.user!.id, opportunityId },
      {
        status,
        updatedAt: new Date(),
      },
      {
        new: true,
        upsert: true,
        setDefaultsOnInsert: true,
      },
    );

    res.json({
      interaction: {
        id: interaction!._id,
        opportunityId: interaction!.opportunityId,
        status: interaction!.status,
        updatedAt: interaction!.updatedAt,
      },
    });
  } catch (error) {
    console.error('Update interaction error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as opportunityRoutes };