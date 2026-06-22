import { Router, Response } from 'express';
import { body, validationResult } from 'express-validator';
import { getCollections } from '../db';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();

// GET /api/users/:id/profile - Get public profile data for a user
router.get('/:id/profile', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.params.id;
    const collections = await getCollections();
    const user = await collections.users.findOne({ _id: userId });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({
      data: {
        id: user._id,
        full_name: `${user.firstName} ${user.lastName}`.trim(),
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        country: user.residence_country || user.country,
        language: user.language,
        xp: user.xp ?? 0,
        level: user.level ?? 1,
        streak_days: user.streak_days ?? 0,
        scores: user.scores ?? {
          employability: 60,
          leadership: 55,
          digital: 65,
          communication: 60,
          entrepreneurship: 50,
          community: 55,
        },
        identity_labels: user.identity_labels ?? [],
        skills: user.skills ?? [],
        goals: user.goals ?? [],
        onboarded: user.onboarded ?? false,
        badges: user.badges ?? [],
      },
    });
  } catch (error) {
    console.error('Get user profile error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/profiles/:id - Get full profile (for dashboard/profile pages)
router.get('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.params.id;
    const collections = await getCollections();
    const user = await collections.users.findOne({ _id: userId });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({
      id: user._id,
      full_name: `${user.firstName} ${user.lastName}`.trim(),
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      country: user.residence_country || user.country,
      language: user.language,
      xp: user.xp ?? 0,
      level: user.level ?? 1,
      streak_days: user.streak_days ?? 0,
      scores: user.scores,
      identity_labels: user.identity_labels ?? [],
      skills: user.skills ?? [],
      goals: user.goals ?? [],
      interests: user.interests ?? [],
      onboarded: user.onboarded ?? false,
    });
  } catch (error) {
    console.error('Get profile error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/profiles/:id - Create or update profile (onboarding/profile update)
router.post(
  '/:id',
  authenticate,
  [
    body('full_name').optional().isString(),
    body('skills').optional().isArray(),
    body('goals').optional().isArray(),
    body('interests').optional().isArray(),
    body('identity_labels').optional().isArray(),
    body('scores').optional().isObject(),
    body('country').optional().isString(),
    body('current_status').optional().isString(),
    body('onboarded').optional().isBoolean(),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    if (req.user?.id !== req.params.id && !req.user?.role?.startsWith('admin')) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    try {
      const { full_name, skills, goals, interests, identity_labels, scores, country, current_status, onboarded } = req.body;
      const collections = await getCollections();

      const updateData: any = { updatedAt: new Date() };
      if (full_name) {
        const [firstName, ...rest] = full_name.split(' ');
        updateData.firstName = firstName;
        updateData.lastName = rest.join(' ') || firstName;
      }
      if (skills !== undefined) updateData.skills = skills;
      if (goals !== undefined) updateData.goals = goals;
      if (interests !== undefined) updateData.interests = interests;
      if (identity_labels !== undefined) updateData.identity_labels = identity_labels;
      if (scores !== undefined) updateData.scores = scores;
      if (country !== undefined) updateData.residence_country = country;
      if (current_status !== undefined) updateData.current_status = current_status;
      if (onboarded !== undefined) updateData.onboarded = onboarded;

      const updated = await collections.users.findOneAndUpdate(
        { _id: req.params.id },
        { $set: updateData },
        { new: true }
      );

      if (!updated) {
        return res.status(404).json({ error: 'User not found' });
      }

      res.json({
        id: updated._id,
        full_name: `${updated.firstName} ${updated.lastName}`.trim(),
        skills: updated.skills ?? [],
        goals: updated.goals ?? [],
        interests: updated.interests ?? [],
        identity_labels: updated.identity_labels ?? [],
        scores: updated.scores,
        onboarded: updated.onboarded ?? false,
      });
    } catch (error) {
      console.error('Update profile error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

export { router as usersRoutes };