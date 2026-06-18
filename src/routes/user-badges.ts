import { Router, Response } from 'express';
import { body, validationResult } from 'express-validator';
import { getCollections } from '../db';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();

router.post(
  '/award',
  authenticate,
  [
    body('user_id').isString().notEmpty().withMessage('user_id is required'),
    body('badge_id').isString().notEmpty().withMessage('badge_id is required'),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { user_id, badge_id } = req.body;
    if (req.user?.id !== user_id && !req.user?.role?.startsWith('admin')) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    try {
      const collections = await getCollections();
      const user = await collections.users.findOne({ _id: user_id });
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }

      const alreadyAwarded = Array.isArray(user.badges) && user.badges.includes(badge_id);
      if (alreadyAwarded) {
        return res.json({ awarded: false });
      }

      await collections.users.findOneAndUpdate(
        { _id: user_id },
        {
          $addToSet: { badges: badge_id },
          $set: { updatedAt: new Date() },
        }
      );

      return res.json({ awarded: true });
    } catch (error) {
      console.error('Award badge error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

export { router as userBadgesRoutes };