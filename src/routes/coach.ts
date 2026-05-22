import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { generateCoachResponse, streamCoachResponse } from '../services/genai-service';
import { checkUserQuota, incrementUserQuota, getUserQuotaStatus } from '../services/quota-service';

const router = Router();

/**
 * POST /coach
 * Generate a single coach response (non-streaming)
 * Requires authentication
 * Rate limited to 15 messages per day per user
 */
router.post('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { messages, lang = 'fr' } = req.body as {
      messages: Array<{ role: string; content: string }>;
      lang?: string;
    };

    // Validate input
    if (!messages || messages.length === 0) {
      return res.status(400).json({
        error: 'Messages array is required and cannot be empty',
      });
    }

    // Get user email from JWT
    const userEmail = req.user?.email;
    if (!userEmail) {
      return res.status(401).json({
        error: 'User email not found in token',
      });
    }

    // Check quota before processing
    const quotaCheck = await checkUserQuota(userEmail);

    if (!quotaCheck.allowed) {
      console.warn('⚠️ User quota exceeded', {
        email: userEmail,
        limit: quotaCheck.limit,
      });

      return res.status(403).json({
        error: 'Limite quotidienne atteinte. ASUKA COACH sera de retour à minuit !',
        quota: quotaCheck,
      });
    }

    // Extract the last user message
    const lastUserMessage = messages[messages.length - 1]?.content;
    if (!lastUserMessage) {
      return res.status(400).json({
        error: 'Last message must be from user with content',
      });
    }

    // Convert messages format from { role, content } to { role: 'user' | 'model', content }
    const conversationHistory = messages
      .slice(0, -1)
      .map((msg) => ({
        role: (msg.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
        content: msg.content,
      }));

    // Generate coach response
    const coachResponse = await generateCoachResponse(lastUserMessage, conversationHistory, lang);

    // Increment quota after successful response
    await incrementUserQuota(userEmail);

    // Get updated quota status
    const updatedQuota = await getUserQuotaStatus(userEmail);

    console.log('✅ Coach message processed successfully', {
      email: userEmail,
      lang,
      messageLength: lastUserMessage.length,
      responseLength: coachResponse.length,
    });

    res.json({
      response: coachResponse,
      quota: updatedQuota,
    });
  } catch (error) {
    console.error('❌ Error in coach route', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    res.status(500).json({
      error: 'Unable to generate coach response. Please try again later.',
    });
  }
});

/**
 * POST /coach/stream
 * Stream a coach response in real-time using Server-Sent Events (SSE)
 * Requires authentication
 * Rate limited to 15 messages per day per user
 */
router.post('/stream', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { messages, lang = 'fr' } = req.body as {
      messages: Array<{ role: string; content: string }>;
      lang?: string;
    };

    // Validate input
    if (!messages || messages.length === 0) {
      return res.status(400).json({
        error: 'Messages array is required and cannot be empty',
      });
    }

    // Get user email from JWT
    const userEmail = req.user?.email;
    if (!userEmail) {
      return res.status(401).json({
        error: 'User email not found in token',
      });
    }

    // Check quota before processing
    const quotaCheck = await checkUserQuota(userEmail);

    if (!quotaCheck.allowed) {
      console.warn('⚠️ User quota exceeded for stream', {
        email: userEmail,
        limit: quotaCheck.limit,
      });

      return res.status(403).json({
        error: 'Limite quotidienne atteinte. ASUKA COACH sera de retour à minuit !',
        quota: quotaCheck,
      });
    }

    // Extract the last user message
    const lastUserMessage = messages[messages.length - 1]?.content;
    if (!lastUserMessage) {
      return res.status(400).json({
        error: 'Last message must be from user with content',
      });
    }

    // Convert messages format
    const conversationHistory = messages
      .slice(0, -1)
      .map((msg) => ({
        role: (msg.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
        content: msg.content,
      }));

    // Set SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('Access-Control-Allow-Origin', '*');

    // Send initial connection message
    res.write('data: {"status": "connected"}\n\n');

    // Increment quota before streaming
    await incrementUserQuota(userEmail);

    // Stream the response
    try {
      let fullResponse = '';

      for await (const chunk of streamCoachResponse(lastUserMessage, conversationHistory, lang)) {
        fullResponse += chunk;

        res.write(`data: ${JSON.stringify({ content: chunk, type: 'stream' })}\n\n`);
      }

      // Get updated quota status
      const updatedQuota = await getUserQuotaStatus(userEmail);

      // Send completion message with quota info
      res.write(
        `data: ${JSON.stringify({
          status: 'complete',
          quota: updatedQuota,
        })}\n\n`
      );

      console.log('✅ Coach stream completed successfully', {
        email: userEmail,
        lang,
        messageLength: lastUserMessage.length,
        responseLength: fullResponse.length,
      });
    } catch (streamError) {
      console.error('❌ Error during coach stream', {
        error: streamError instanceof Error ? streamError.message : 'Unknown error',
      });

      res.write(
        `data: ${JSON.stringify({
          status: 'error',
          error: 'Stream error occurred',
        })}\n\n`
      );
    }

    res.end();
  } catch (error) {
    console.error('❌ Error in coach stream route', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    if (!res.headersSent) {
      res.status(500).json({
        error: 'Unable to stream coach response. Please try again later.',
      });
    } else {
      res.write(
        `data: ${JSON.stringify({
          status: 'error',
          error: 'Unexpected error occurred',
        })}\n\n`
      );
      res.end();
    }
  }
});

/**
 * GET /coach/quota
 * Get current user's quota status
 * Requires authentication
 */
router.get('/quota', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const userEmail = req.user?.email;
    if (!userEmail) {
      return res.status(401).json({
        error: 'User email not found in token',
      });
    }

    const quotaStatus = await getUserQuotaStatus(userEmail);

    res.json({
      quota: quotaStatus,
    });
  } catch (error) {
    console.error('❌ Error getting quota status', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    res.status(500).json({
      error: 'Unable to retrieve quota status',
    });
  }
});

export { router as coachRoutes };