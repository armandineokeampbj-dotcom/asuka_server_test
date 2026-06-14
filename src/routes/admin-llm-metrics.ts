/**
 * Endpoint API pour monitoring LLM (dashboard admin)
 */

import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { getLLMMetrics } from '../services/coach-ai/redis-cache';
import { getCollections } from '../db';

const router = Router();

/**
 * GET /api/admin/llm-metrics
 * Récupère les métriques LLM pour tous les providers
 * Nécessite d'être admin
 */
router.get('/llm-metrics', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    // Vérifier que l'utilisateur est admin
    const collections = await getCollections();
    const user = await collections.users.findOne({ _id: req.user?.id });

    if (!user || user.role !== 'admin') {
      return res.status(403).json({
        error: 'Only administrators can access this endpoint',
      });
    }

    // Récupérer les métriques pour chaque provider
    // Note: Together AI a été supprimé, seulement Groq et Gemini
    const groqMetrics = await getLLMMetrics('groq');
    const geminiMetrics = await getLLMMetrics('gemini');

    // Calculer les statistiques globales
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

    console.log('✅ LLM metrics retrieved for admin', {
      userId: req.user?.id,
      totalCalls,
    });
  } catch (error) {
    console.error('❌ Error retrieving LLM metrics', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    res.status(500).json({
      error: 'Unable to retrieve LLM metrics',
    });
  }
});

export { router as adminMetricsRoutes };
