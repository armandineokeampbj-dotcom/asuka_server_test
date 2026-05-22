import { Router, Response } from "express";
import crypto from "crypto";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { body, validationResult } from "express-validator";

const router = Router();

// GET /api/surveys - Get available surveys
router.get('/', authenticate, async (req: AuthRequest, res) => {
  try {
    const collections = await getCollections();
    const availableSurveys = await collections.surveys.find({ isActive: true }).lean();

    res.json({ surveys: availableSurveys });
  } catch (error) {
    console.error('Get surveys error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/surveys/responses - Get user's survey responses
router.get('/responses', authenticate, async (req: AuthRequest, res) => {
  try {
    const collections = await getCollections();

    const responses = await collections.surveyResponses.aggregate([
      { $match: { userId: req.user!.id } },
      {
        $lookup: {
          from: "surveys",
          localField: "surveyId",
          foreignField: "_id",
          as: "survey",
        },
      },
      { $unwind: { path: "$survey", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 1,
          surveyId: 1,
          surveyTitle: "$survey.title",
          answers: 1,
          reward: 1,
          createdAt: 1,
        },
      },
    ]).exec();

    res.json({
      responses: responses.map((item: any) => ({
        id: item._id,
        surveyId: item.surveyId,
        surveyTitle: item.surveyTitle ?? "",
        userPhone: req.user!.phone,
        answers: item.answers,
        reward: item.reward,
        createdAt: item.createdAt,
      })),
    });
  } catch (error) {
    console.error('Get responses error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/surveys/:id/responses - Submit survey response
router.post('/:id/responses', authenticate, [
  body('answers').isObject(),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const surveyId = req.params.id;
  const { answers } = req.body;

  try {
    const collections = await getCollections();
    const survey = await collections.surveys.findOne({ _id: surveyId, isActive: true });
    if (!survey) {
      return res.status(404).json({ error: 'Survey not found' });
    }

    // Check if user already responded
    const existingResponse = await collections.surveyResponses.findOne({
      surveyId,
      userId: req.user!.id,
    });

    if (existingResponse) {
      return res.status(400).json({ error: 'Already responded to this survey' });
    }

    const responseDoc = {
      _id: crypto.randomUUID(),
      surveyId,
      surveyTitle: survey.title,
      userId: req.user!.id,
      answers,
      reward: survey.reward,
      createdAt: new Date(),
    };

    await collections.surveyResponses.create(responseDoc);

    await collections.transactions.create({
      _id: crypto.randomUUID(),
      userId: req.user!.id,
      type: "reward" as const,
      label: `Survey: ${survey.title}`,
      amount: survey.reward,
      createdAt: new Date(),
    });

    res.json({ response: responseDoc });
  } catch (error) {
    console.error('Submit response error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as surveyRoutes };