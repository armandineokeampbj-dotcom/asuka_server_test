import { Router, Response } from 'express';
import crypto from 'crypto';
import { body, validationResult } from 'express-validator';
import { getCollections } from '../db';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();

router.post(
  '/',
  authenticate,
  [
    body('user_id').isString().notEmpty().withMessage('user_id is required'),
    body('title').isString().notEmpty().withMessage('title is required'),
    body('body').optional().isString(),
    body('kind').isString().notEmpty().withMessage('kind is required'),
    body('data').optional().isObject().withMessage('data must be an object'),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { user_id, title, body: notificationBody, kind, data } = req.body;

    if (req.user?.id !== user_id && req.user?.role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden' });
    }

    try {
      const collections = await getCollections();
      const user = await collections.users.findOne({ _id: user_id });
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }

      const notification = {
        id: crypto.randomUUID(),
        title,
        body: notificationBody ?? null,
        kind,
        data: data ?? {},
        read_at: null,
        created_at: new Date(),
      };

      await collections.users.findOneAndUpdate(
        { _id: user_id },
        {
          $push: {
            notifications: notification,
          },
          $set: { updatedAt: new Date() },
        }
      );

      return res.status(201).json({ success: true, notification });
    } catch (error) {
      console.error('Create notification error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

export { router as notificationsRoutes };