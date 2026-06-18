import { Router, Response } from "express";
import crypto from "crypto";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { body, validationResult } from "express-validator";

const router = Router();

// GET /api/pulses - Get published pulses
router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    
    // Fetch all pulses (treating them as published if they exist)
    const pulses = await collections.surveys.find({ isActive: true }).lean();
    
    res.json({
      pulses: pulses || [],
    });
  } catch (error) {
    console.error('Get pulses error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/pulses/responses - Get user's pulse responses
router.get('/responses', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const collections = await getCollections();
    
    const responses = await collections.surveyResponses
      .find({ userId: req.user!.id })
      .lean();

    res.json({
      responses: responses || [],
    });
  } catch (error) {
    console.error('Get pulse responses error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/pulses/:id/responses - Submit pulse response
router.post('/:id/responses', authenticate, [
  body('option_id').isString().notEmpty(),
  body('comment').optional().isString(),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const pulseId = req.params.id;
  const { option_id, comment } = req.body;

  try {
    const collections = await getCollections();
    
    // Check if survey exists
    const survey = await collections.surveys.findOne({ _id: pulseId, isActive: true });
    if (!survey) {
      return res.status(404).json({ error: 'Pulse not found' });
    }

    // Check if user already responded
    const existingResponse = await collections.surveyResponses.findOne({
      surveyId: pulseId,
      userId: req.user!.id,
    });

    if (existingResponse) {
      return res.status(400).json({ error: 'Already responded to this pulse' });
    }

    const responseDoc = {
      _id: crypto.randomUUID(),
      surveyId: pulseId,
      userId: req.user!.id,
      option_id,
      comment: comment || null,
      answers: { q1: option_id },
      reward: survey.reward ?? 0,
      createdAt: new Date(),
    };

    await collections.surveyResponses.create(responseDoc);

    res.json({ 
      response: responseDoc 
    });
  } catch (error) {
    console.error('Submit pulse response error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/pulses/:id/responses/batch - Submit multiple pulse responses
router.post('/:id/responses/batch', authenticate, [
  body('responses').isArray().notEmpty(),
  body('responses.*.question_id').optional().isString(),
  body('responses.*.option_id').isString().notEmpty(),
], async (req: AuthRequest, res: Response) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const pulseId = req.params.id;
  const { responses } = req.body;

  try {
    const collections = await getCollections();
    
    // Check if survey exists
    const survey = await collections.surveys.findOne({ _id: pulseId, isActive: true });
    if (!survey) {
      return res.status(404).json({ error: 'Pulse not found' });
    }

    // Check if user already responded
    const existingResponse = await collections.surveyResponses.findOne({
      surveyId: pulseId,
      userId: req.user!.id,
    });

    if (existingResponse) {
      return res.status(400).json({ error: 'Already responded to this pulse' });
    }

    // Create response documents
    const responseDocs = responses.map((resp: any) => ({
      _id: crypto.randomUUID(),
      surveyId: pulseId,
      userId: req.user!.id,
      pulse_id: pulseId,
      question_id: resp.question_id || null,
      option_id: resp.option_id,
      answers: { [resp.question_id || 'q1']: resp.option_id },
      reward: survey.reward ?? 0,
      createdAt: new Date(),
    }));

    // Insert all responses
    await collections.surveyResponses.insertMany(responseDocs);

    res.json({ 
      responses: responseDocs,
      count: responseDocs.length,
      message: 'Responses submitted successfully'
    });
  } catch (error) {
    console.error('Submit batch pulse responses error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as pulsesRoutes };