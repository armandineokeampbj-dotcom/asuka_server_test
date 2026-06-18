import { Router, Response } from "express";
import { randomUUID } from "crypto";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { requireAnyAdmin, requireEditor } from "../middleware/admin-roles";

const router = Router();

// GET /api/institutions - List all institutions
router.get('/', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const institutions = await collections.institutions
      .find({})
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      institutions: (institutions || []).map((inst: any) => ({
        _id: inst._id,
        name: inst.name,
        description: inst.description || '',
        website: inst.website || null,
        country: inst.country || null,
        type: inst.type || 'other',
        verified: inst.verified ?? false,
        createdAt: inst.createdAt,
      })),
    });
  } catch (error) {
    console.error('Get institutions error:', error);
    res.status(500).json({ error: 'Failed to fetch institutions' });
  }
});

// POST /api/institutions - Create institution
router.post('/', authenticate, requireAnyAdmin, requireEditor, async (req: AuthRequest, res: Response) => {
  const { name, description, website, country, type } = req.body;
  if (!name) return res.status(400).json({ error: 'Name is required' });

  try {
    const collections = await getCollections();
    const inst = await collections.institutions.create({
      _id: randomUUID(),
      name,
      description: description || '',
      website: website || null,
      country: country || null,
      type: type || 'other',
      verified: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any);

    res.status(201).json({
      _id: (inst as any)._id,
      name: (inst as any).name,
      description: (inst as any).description,
      website: (inst as any).website,
      country: (inst as any).country,
      type: (inst as any).type,
      verified: (inst as any).verified,
    });
  } catch (error: any) {
    if (error.code === 11000) return res.status(409).json({ error: 'Institution already exists' });
    console.error('Create institution error:', error);
    res.status(500).json({ error: 'Failed to create institution' });
  }
});

// PUT /api/institutions/:id/verify - Set institution as verified
router.put('/:id/verify', authenticate, requireAnyAdmin, requireEditor, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  try {
    const collections = await getCollections();
    const result = await collections.institutions.updateOne(
      { _id: id },
      { $set: { verified: true, updatedAt: new Date() } }
    );
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Institution not found' });
    res.json({ verified: true });
  } catch (error) {
    console.error('Verify institution error:', error);
    res.status(500).json({ error: 'Failed to verify institution' });
  }
});

// DELETE /api/institutions/:id - Delete institution
router.delete('/:id', authenticate, requireAnyAdmin, requireEditor, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  try {
    const collections = await getCollections();
    const result = await collections.institutions.deleteOne({ _id: id });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Institution not found' });
    res.json({ success: true });
  } catch (error) {
    console.error('Delete institution error:', error);
    res.status(500).json({ error: 'Failed to delete institution' });
  }
});

export { router as institutionsRoutes };
