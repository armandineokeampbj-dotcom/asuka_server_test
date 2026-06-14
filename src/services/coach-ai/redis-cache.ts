/**
 * Service de cache Redis pour Coach IA
 * Cache le aiSummary avec TTL 1h
 * Fallback sur MongoDB si Redis indisponible
 */

import { createClient, RedisClientType } from 'redis';
import env from '../../config';

let redisClient: RedisClientType | null = null;
let isConnected = false;

/**
 * Initialise la connexion Redis
 */
export async function initializeRedisCache(): Promise<void> {
  try {
    if (env.REDIS_URL) {
      redisClient = createClient({
        url: env.REDIS_URL,
        socket: {
          reconnectStrategy: (retries) => Math.min(retries * 50, 500),
        },
      });

      redisClient.on('error', (err) => {
        console.warn('⚠️ Redis error:', err.message);
        isConnected = false;
      });

      redisClient.on('connect', () => {
        console.log('✅ Redis connected');
        isConnected = true;
      });

      await redisClient.connect();
      isConnected = true;
      console.log('✅ Redis cache initialized');
    } else {
      console.warn('⚠️ REDIS_URL not configured. Cache will be unavailable.');
    }
  } catch (error) {
    console.error('❌ Error initializing Redis:', error);
    isConnected = false;
  }
}

/**
 * Obtient un aiSummary depuis le cache Redis
 */
export async function getAISummaryFromCache(userId: string): Promise<string | null> {
  if (!redisClient || !isConnected) {
    return null;
  }

  try {
    const cacheKey = `user:${userId}:ai_summary`;
    const cached = await redisClient.get(cacheKey);

    if (cached) {
      console.log('✅ AI summary from Redis cache:', { userId });
      return cached;
    }

    return null;
  } catch (error) {
    console.warn('⚠️ Error getting AI summary from cache:', error);
    return null;
  }
}

/**
 * Stocke un aiSummary dans le cache Redis (1h TTL)
 */
export async function setAISummaryInCache(userId: string, aiSummary: string): Promise<void> {
  if (!redisClient || !isConnected) {
    return;
  }

  try {
    const cacheKey = `user:${userId}:ai_summary`;
    const ttlSeconds = 3600; // 1 heure

    await redisClient.setEx(cacheKey, ttlSeconds, aiSummary);

    console.log('✅ AI summary cached in Redis:', { userId, ttl: ttlSeconds });
  } catch (error) {
    console.warn('⚠️ Error setting AI summary in cache:', error);
  }
}

/**
 * Invalide le cache aiSummary pour un utilisateur
 */
export async function invalidateAISummaryCache(userId: string): Promise<void> {
  if (!redisClient || !isConnected) {
    return;
  }

  try {
    const cacheKey = `user:${userId}:ai_summary`;
    await redisClient.del(cacheKey);

    console.log('✅ AI summary cache invalidated:', { userId });
  } catch (error) {
    console.warn('⚠️ Error invalidating AI summary cache:', error);
  }
}

/**
 * Stocke les métriques d'appel LLM pour monitoring
 * Providers supportés: groq, gemini (Together AI supprimé)
 */
export async function recordLLMCall(
  userId: string,
  provider: 'groq' | 'gemini',
  success: boolean,
  responseTime: number
): Promise<void> {
  if (!redisClient || !isConnected) {
    return;
  }

  try {
    const metricsKey = `llm:metrics:${provider}`;
    const userMetricsKey = `user:${userId}:llm_calls`;
    const timestamp = new Date().toISOString();

    // Enregistrer les métriques globales du provider
    await redisClient.hIncrBy(metricsKey, 'total_calls', 1);
    if (success) {
      await redisClient.hIncrBy(metricsKey, 'successful_calls', 1);
    } else {
      await redisClient.hIncrBy(metricsKey, 'failed_calls', 1);
    }
    await redisClient.hIncrByFloat(metricsKey, 'total_response_time', responseTime);

    // Enregistrer les appels par utilisateur (liste ordonnée)
    const callRecord = JSON.stringify({
      provider,
      success,
      responseTime,
      timestamp,
    });
    await redisClient.lPush(userMetricsKey, callRecord);
    await redisClient.lTrim(userMetricsKey, 0, 99); // Garder les 100 derniers appels
    await redisClient.expire(userMetricsKey, 86400); // TTL 24h

    console.log('✅ LLM call recorded:', { userId, provider, success, responseTime });
  } catch (error) {
    console.warn('⚠️ Error recording LLM call:', error);
  }
}

/**
 * Récupère les métriques LLM pour un provider
 * Providers supportés: groq, gemini (Together AI supprimé)
 */
export async function getLLMMetrics(
  provider: 'groq' | 'gemini'
): Promise<{
  totalCalls: number;
  successfulCalls: number;
  failedCalls: number;
  avgResponseTime: number;
  successRate: number;
}> {
  if (!redisClient || !isConnected) {
    return {
      totalCalls: 0,
      successfulCalls: 0,
      failedCalls: 0,
      avgResponseTime: 0,
      successRate: 0,
    };
  }

  try {
    const metricsKey = `llm:metrics:${provider}`;
    const metrics = await redisClient.hGetAll(metricsKey);

    const totalCalls = parseInt(metrics.total_calls || '0', 10);
    const successfulCalls = parseInt(metrics.successful_calls || '0', 10);
    const failedCalls = parseInt(metrics.failed_calls || '0', 10);
    const totalResponseTime = parseFloat(metrics.total_response_time || '0');

    return {
      totalCalls,
      successfulCalls,
      failedCalls,
      avgResponseTime: totalCalls > 0 ? totalResponseTime / totalCalls : 0,
      successRate: totalCalls > 0 ? (successfulCalls / totalCalls) * 100 : 0,
    };
  } catch (error) {
    console.warn('⚠️ Error getting LLM metrics:', error);
    return {
      totalCalls: 0,
      successfulCalls: 0,
      failedCalls: 0,
      avgResponseTime: 0,
      successRate: 0,
    };
  }
}

/**
 * Récupère les métriques de l'utilisateur
 */
export async function getUserLLMMetrics(userId: string): Promise<Array<any>> {
  if (!redisClient || !isConnected) {
    return [];
  }

  try {
    const userMetricsKey = `user:${userId}:llm_calls`;
    const calls = await redisClient.lRange(userMetricsKey, 0, 99);

    return calls.map((call) => JSON.parse(call));
  } catch (error) {
    console.warn('⚠️ Error getting user LLM metrics:', error);
    return [];
  }
}

/**
 * Ferme la connexion Redis
 */
export async function closeRedisCache(): Promise<void> {
  if (redisClient && isConnected) {
    try {
      await redisClient.quit();
      isConnected = false;
      console.log('✅ Redis connection closed');
    } catch (error) {
      console.error('❌ Error closing Redis connection:', error);
    }
  }
}

export default {
  initializeRedisCache,
  getAISummaryFromCache,
  setAISummaryInCache,
  invalidateAISummaryCache,
  recordLLMCall,
  getLLMMetrics,
  getUserLLMMetrics,
  closeRedisCache,
};
