/**
 * Endpoint API pour monitoring LLM (dashboard admin)
 */

import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { requireAnyAdmin } from '../middleware/admin-roles';
import { getLLMMetrics } from '../services/coach-ai/redis-cache';

const router = Router();

/**
 * GET /api/admin/llm-metrics
 * Récupère les métriques LLM pour tous les providers
 */
router.get('/llm-metrics', authenticate, requireAnyAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const groqMetrics = await getLLMMetrics('groq');
    const geminiMetrics = await getLLMMetrics('gemini');

    const totalCalls = groqMetrics.totalCalls + geminiMetrics.totalCalls;
    const totalSuccessful = groqMetrics.successfulCalls + geminiMetrics.successfulCalls;
    const totalFailed = groqMetrics.failedCalls + geminiMetrics.failedCalls;

    res.json({
      timestamp: new Date().toISOString(),
      summary: {
        totalCalls,
        totalSuccessful,
        totalFailed,
        overallSuccessRate: totalCalls > 0 ? (totalSuccessful / totalCalls) * 100 : 0,
      },
      providers: {
        groq: groqMetrics,
        gemini: geminiMetrics,
      },
    });
  } catch (error) {
    console.error('❌ Error retrieving LLM metrics', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    res.status(500).json({ error: 'Unable to retrieve LLM metrics' });
  }
});

export { router as adminMetricsRoutes };
