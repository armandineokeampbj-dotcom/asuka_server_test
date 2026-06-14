/**
 * Service Multi-LLM avec fallback automatique pour Coach IA
 * Ordre de priorité: Groq (llama-3.3-70b-versatile) > Gemini 2.0 Flash
 * Modèles configurables via GROQ_MODEL et GEMINI_MODEL dans .env
 */

import Groq from 'groq-sdk';
import { GoogleGenerativeAI } from '@google/generative-ai';
import env from '../../config';
import { recordLLMCall } from './redis-cache';

// Timeouts séparés par provider (contexte profil enrichi = plus de tokens à traiter)
const GROQ_TIMEOUT_MS = 15000;   // 15s — Groq est rapide mais le contexte profil peut être lourd
const GEMINI_TIMEOUT_MS = 20000; // 20s — Gemini fallback, on lui laisse plus de temps

// Réponses coach détaillées avec contexte profil — 512 était insuffisant
const MAX_TOKENS = 1024;

// Noms de modèles configurables via .env
// Alternatives Groq : llama-3.1-8b-instant (rapide/léger), llama-3.3-70b-versatile (recommandé), mixtral-8x7b-32768 (bon contexte long)
const GROQ_MODEL = env.GROQ_MODEL || 'llama-3.3-70b-versatile';
// Alternatives Gemini : gemini-2.0-flash (recommandé), gemini-2.0-flash-lite, gemini-1.5-flash-latest, gemini-1.5-pro-latest
const GEMINI_MODEL = env.GEMINI_MODEL || 'gemini-2.0-flash';

// ── Initialisation des clients ───────────────────────────────────────────────

let groqClient: Groq | null = null;
let geminiClient: GoogleGenerativeAI | null = null;

if (env.GROQ_API_KEY) {
  try {
    groqClient = new Groq({ apiKey: env.GROQ_API_KEY });
    console.log('✅ [Coach IA] Groq initialized successfully');
    // Test non-bloquant de la clé au démarrage
    groqClient.models.list().then(() => {
      console.log('✅ [Coach IA] Groq API key valide');
    }).catch((err: any) => {
      console.error('❌ [Coach IA] Groq API key invalide:', err.message);
      groqClient = null; // Désactive Groq si la clé est mauvaise
    });
  } catch (error) {
    console.error('❌ [Coach IA] Groq initialization failed:', error instanceof Error ? error.message : 'Unknown error');
  }
} else {
  console.warn('⚠️  [Coach IA] GROQ_API_KEY not configured - will skip Groq and use only Gemini');
}

if (env.GOOGLE_GENAI_API_KEY) {
  try {
    geminiClient = new GoogleGenerativeAI(env.GOOGLE_GENAI_API_KEY);
    console.log('✅ [Coach IA] Gemini initialized successfully');
  } catch (error) {
    console.error('❌ [Coach IA] Gemini initialization failed:', error instanceof Error ? error.message : 'Unknown error');
  }
} else {
  console.error('❌ [Coach IA] GOOGLE_GENAI_API_KEY is required but not configured!');
}

// ── Types ────────────────────────────────────────────────────────────────────

interface LLMResponse {
  content: string;
  provider: 'groq' | 'gemini';
  error?: string;
}

interface LLMMessage {
  role: 'user' | 'assistant';
  content: string;
}

// ── Appels individuels ───────────────────────────────────────────────────────

async function callGroq(messages: LLMMessage[], systemPrompt: string, maxTokens = MAX_TOKENS): Promise<LLMResponse | null> {
  try {
    if (!groqClient) {
      console.warn('⚠️  [Coach IA] Groq client not initialized - skipping Groq');
      return null;
    }

    const response = await Promise.race([
      groqClient.chat.completions.create({
        model: GROQ_MODEL,
        messages: [
          { role: 'system', content: systemPrompt } as any,
          ...messages.map((m) => ({
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: m.content,
          })),
        ] as any,
        temperature: 0.7,
        max_tokens: maxTokens,
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Groq timeout')), GROQ_TIMEOUT_MS)
      ),
    ]);

    const completion = response as any;
    return {
      content: completion.choices[0]?.message?.content || '',
      provider: 'groq',
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    if (errorMsg.includes('timeout') || errorMsg.includes('abort')) {
      console.warn(`⚠️  [Coach IA] Groq timeout après ${GROQ_TIMEOUT_MS}ms — contexte probablement trop lourd`);
    } else if (errorMsg.includes('401') || errorMsg.includes('403') || errorMsg.includes('invalid_api_key')) {
      console.error('❌ [Coach IA] Groq API key invalide ou non autorisée — vérifiez GROQ_API_KEY dans .env');
    } else {
      console.warn('⚠️  [Coach IA] Groq failed:', errorMsg);
    }
    return null;
  }
}

async function callGemini(messages: LLMMessage[], systemPrompt: string, maxTokens = MAX_TOKENS): Promise<LLMResponse | null> {
  try {
    if (!geminiClient) {
      console.error('❌ [Coach IA] Gemini client not initialized - cannot proceed');
      return null;
    }

    const model = geminiClient.getGenerativeModel({
      model: GEMINI_MODEL,
      systemInstruction: systemPrompt,
    });

    const response = await Promise.race([
      model.generateContent({
        contents: messages.map((msg) => ({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: msg.content }],
        })),
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: maxTokens,
        },
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Gemini timeout')), GEMINI_TIMEOUT_MS)
      ),
    ]);

    const geminiResponse = response as any;
    return {
      content: geminiResponse.response?.text() || '',
      provider: 'gemini',
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    if (errorMsg.includes('404') || errorMsg.includes('not found') || errorMsg.includes('is not found')) {
      console.error(`❌ [Coach IA] Gemini model "${GEMINI_MODEL}" not found — vérifiez GEMINI_MODEL dans .env. Modèles disponibles : gemini-2.0-flash, gemini-2.0-flash-lite, gemini-1.5-flash-latest, gemini-1.5-pro-latest`);
    } else if (errorMsg.includes('timeout')) {
      console.warn(`⚠️  [Coach IA] Gemini timeout après ${GEMINI_TIMEOUT_MS}ms`);
    } else {
      console.error('❌ [Coach IA] Gemini failed:', errorMsg);
    }
    return null;
  }
}

// ── Exports ──────────────────────────────────────────────────────────────────

/**
 * Appel multi-LLM avec fallback automatique
 * Priorité: Groq (llama-3.3-70b-versatile) > Gemini 2.0 Flash
 */
export async function callWithFallback(
  messages: LLMMessage[],
  systemPrompt: string,
  userId?: string,
  maxTokens = MAX_TOKENS
): Promise<LLMResponse> {
  if (groqClient) {
    const startTime = Date.now();
    const groqResult = await callGroq(messages, systemPrompt, maxTokens);
    const responseTime = Date.now() - startTime;

    if (groqResult && groqResult.content) {
      if (userId) await recordLLMCall(userId, 'groq', true, responseTime);
      return groqResult;
    }

    if (userId) await recordLLMCall(userId, 'groq', false, responseTime);
    console.warn('⚠️  [Coach IA] Groq failed, trying Gemini...');
  }

  if (!geminiClient) {
    throw new Error('❌ [Coach IA] Gemini client not initialized - cannot proceed');
  }

  const startTime = Date.now();
  const geminiResult = await callGemini(messages, systemPrompt, maxTokens);
  const responseTime = Date.now() - startTime;

  if (geminiResult && geminiResult.content) {
    if (userId) await recordLLMCall(userId, 'gemini', true, responseTime);
    return geminiResult;
  }

  if (userId) await recordLLMCall(userId, 'gemini', false, responseTime);

  console.error('❌ [Coach IA] Tous les fournisseurs LLM ont échoué');
  throw new Error('Service Coach IA temporairement indisponible. Veuillez réessayer dans quelques instants.');
}

/**
 * Appel multi-LLM avec streaming — Groq en priorité, Gemini en fallback
 */
export async function* callWithFallbackStream(
  messages: LLMMessage[],
  systemPrompt: string
): AsyncGenerator<string> {

  // ===== ESSAI 1 : GROQ (streaming natif via SDK) =====
  if (groqClient) {
    try {
      const stream = await groqClient.chat.completions.create({
        model: GROQ_MODEL,
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages.map((m) => ({ role: m.role, content: m.content })),
        ] as any,
        temperature: 0.7,
        max_tokens: MAX_TOKENS,
        stream: true,
      });

      let hasContent = false;
      for await (const chunk of stream) {
        const text = chunk.choices[0]?.delta?.content || '';
        if (text) {
          hasContent = true;
          yield text;
        }
      }

      if (hasContent) {
        return;
      }

      console.warn('⚠️ [Coach IA] Groq stream produced empty response, falling back to Gemini...');
    } catch (groqError) {
      const msg = groqError instanceof Error ? groqError.message : 'Unknown';
      if (msg.includes('timeout') || msg.includes('abort')) {
        console.warn('⚠️ [Coach IA] Groq stream timeout — falling back to Gemini');
      } else if (msg.includes('401') || msg.includes('403') || msg.includes('invalid_api_key')) {
        console.error('❌ [Coach IA] Groq API key invalide — falling back to Gemini');
      } else {
        console.warn(`⚠️ [Coach IA] Groq stream failed (${msg}) — falling back to Gemini`);
      }
    }
  } else {
    console.warn('⚠️ [Coach IA] Groq not initialized — using Gemini directly');
  }

  // ===== ESSAI 2 : GEMINI (fallback streaming) =====
  if (!geminiClient) {
    throw new Error('❌ [Coach IA] Aucun provider LLM disponible (Groq et Gemini non initialisés)');
  }

  try {
    console.log(`🔄 [Coach IA] Streaming via Gemini (fallback) — ${GEMINI_MODEL}`);

    const model = geminiClient.getGenerativeModel({
      model: GEMINI_MODEL,
      systemInstruction: systemPrompt,
    });

    const result = await Promise.race([
      model.generateContentStream({
        contents: messages.map((msg) => ({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: msg.content }],
        })),
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: MAX_TOKENS,
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Gemini stream timeout')), GEMINI_TIMEOUT_MS)
      ),
    ]);

    for await (const chunk of result.stream) {
      const text = chunk.text();
      if (text) yield text;
    }

  } catch (geminiError) {
    const msg = geminiError instanceof Error ? geminiError.message : 'Unknown';

    if (msg.includes('429')) {
      console.error('❌ [Coach IA] Gemini quota épuisé (429). Activez la facturation sur https://ai.google.dev ou attendez le reset.');
      throw new Error('QUOTA_EXCEEDED');
    } else if (msg.includes('404') || msg.includes('not found') || msg.includes('is not found')) {
      console.error(`❌ [Coach IA] Modèle Gemini "${GEMINI_MODEL}" introuvable. Vérifiez GEMINI_MODEL dans .env. Disponibles : gemini-2.0-flash, gemini-2.0-flash-lite, gemini-1.5-flash-latest, gemini-1.5-pro-latest`);
      throw new Error('MODEL_NOT_FOUND');
    } else if (msg.includes('timeout')) {
      console.warn(`⚠️ [Coach IA] Gemini stream timeout après ${GEMINI_TIMEOUT_MS}ms`);
      throw new Error('SERVICE_UNAVAILABLE');
    } else {
      console.error('❌ [Coach IA] Gemini stream error:', msg);
      throw new Error('SERVICE_UNAVAILABLE');
    }
  }
}

export default {
  callWithFallback,
  callWithFallbackStream,
};
