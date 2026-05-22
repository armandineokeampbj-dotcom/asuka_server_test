import { Router, Response } from "express";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { requireAdmin } from "../middleware/admin";
import { ObjectId } from "mongodb";

const router = Router();

// GET /api/institutions - List all institutions
router.get('/', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const institutions = await collections.institutions
      .find({})
      .sort({ createdAt: -1 })
      .lean();
    
    res.json({
      institutions: (institutions || []).map((inst: any) => ({
        id: inst._id,
        name: inst.name,
        verified: inst.verified,
        createdAt: inst.createdAt,
      })),
    });
  } catch (error) {
    console.error('Get institutions error:', error);
    res.status(500).json({ error: 'Failed to fetch institutions' });
  }
});

// POST /api/institutions - Create institution
router.post('/', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { name } = req.body;
    if (!name) return res.status(400).json({ error: 'Name required' });

    const collections = await getCollections();
    const result = await (collections.institutions.create({
      name,
      verified: false,
      createdAt: new Date(),
    }) as any);

    res.status(201).json({
      id: result._id,
      name: result.name,
      verified: result.verified,
      createdAt: result.createdAt,
    });
  } catch (error) {
    console.error('Create institution error:', error);
    res.status(500).json({ error: 'Failed to create institution' });
  }
});

// PUT /api/institutions/:id/verify - Toggle verification
router.put('/:id/verify', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const collections = await getCollections();
    
    const inst = await collections.institutions.findOne({ _id: new ObjectId(id) });
    if (!inst) return res.status(404).json({ error: 'Institution not found' });

    const result = await collections.institutions.updateOne(
      { _id: new ObjectId(id) },
      { $set: { verified: !inst.verified } }
    );

    res.json({ verified: !inst.verified });
  } catch (error) {
    console.error('Verify institution error:', error);
    res.status(500).json({ error: 'Failed to verify institution' });
  }
});

// DELETE /api/institutions/:id - Delete institution
router.delete('/:id', authenticate, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const collections = await getCollections();
    
    const result = await collections.institutions.deleteOne({ _id: new ObjectId(id) });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Institution not found' });

    res.json({ success: true });
  } catch (error) {
    console.error('Delete institution error:', error);
    res.status(500).json({ error: 'Failed to delete institution' });
  }
});

export { router as institutionsRoutes };
