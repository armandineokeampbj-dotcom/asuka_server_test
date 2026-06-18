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
    body('kind').optional().isString(),
    body('type').optional().isString(),
    body('data').optional().isObject().withMessage('data must be an object'),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { user_id, title, body: notificationBody, data } = req.body;
    const kind = req.body.kind || req.body.type || 'system';

    if (!kind) {
      return res.status(400).json({ error: 'kind or type is required' });
    }

    if (req.user?.id !== user_id && !req.user?.adminRole && !req.user?.role?.startsWith('admin')) {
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

// GET /api/notifications - Récupérer les notifications de l'utilisateur authentifié
router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const user = await collections.users.findOne({ _id: req.user?.id });
    
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    return res.json({ notifications: user.notifications || [] });
  } catch (error) {
    console.error('Get notifications error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/notifications/mark-all-read - Marquer toutes les notifications comme lues
router.put('/mark-all-read', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    const now = new Date();

    await collections.users.findOneAndUpdate(
      { _id: req.user?.id },
      {
        $set: { 
          'notifications.$[].read_at': now,
          updatedAt: now,
        },
      }
    );

    return res.json({ success: true });
  } catch (error) {
    console.error('Mark all notifications as read error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as notificationsRoutes };