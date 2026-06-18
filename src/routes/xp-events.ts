import { Router, Response } from 'express';
import { body, validationResult } from 'express-validator';
import { getCollections } from '../db';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();

router.post(
  '/',
  authenticate,
  [
    body('user_id').isString().notEmpty().withMessage('user_id is required'),
    body('amount').isInt().withMessage('amount must be an integer'),
    body('reason').isString().notEmpty().withMessage('reason is required'),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { user_id, amount, reason, metadata } = req.body;
    if (req.user?.id !== user_id && !req.user?.role?.startsWith('admin')) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const REASON_LABELS: Record<string, string> = {
      pulse_complete: 'Sondage complété',
      added_education: 'Formation ajoutée',
      added_experience: 'Expérience ajoutée',
      added_skill: 'Compétence ajoutée',
      added_certification: 'Certification ajoutée',
      added_portfolio: 'Projet ajouté au portfolio',
      added_cv: 'Lien de documents ajouté',
      ai_profile_insights: 'Insights IA générés',
      cv_generated: 'CV généré',
    };

    try {
      const collections = await getCollections();
      const user = await collections.users.findOne({ _id: user_id });
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }

      const currentXp = user.xp ?? 0;
      const newXp = currentXp + Number(amount);
      const newLevel = Math.max(1, Math.floor(newXp / 500) + 1);

      const [updatedUser] = await Promise.all([
        collections.users.findOneAndUpdate(
          { _id: user_id },
          { $set: { xp: newXp, level: newLevel, updatedAt: new Date() } },
          { new: true }
        ),
        collections.xpEvents.create({
          userId: user_id,
          type: reason,
          amount: Number(amount),
          label: REASON_LABELS[reason] ?? reason,
          metadata: metadata ?? {},
          createdAt: new Date(),
        }),
      ]);

      return res.json({ xp: updatedUser?.xp ?? newXp, level: updatedUser?.level ?? newLevel });
    } catch (error) {
      console.error('XP event error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

export { router as xpEventsRoutes };