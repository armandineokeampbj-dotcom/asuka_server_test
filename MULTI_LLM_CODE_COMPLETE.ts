/**
 * Service Multi-LLM avec fallback automatique pour Coach IA
 * 
 * CHANGEMENTS MAJEURS:
 * - Together AI SUPPRIMÉ (simplification et réduction des coûts)
 * - Fallback simplifié: Groq Llama-3.1-70b-versatile > Gemini 1.5 Flash
 * - Validation des clés API au démarrage
 * - Logging amélioré avec prefix [Coach IA]
 * - Timeout: 2s par provider
 * - Enregistre les métriques dans Redis pour monitoring
 */

import Groq from 'groq-sdk';
import { GoogleGenerativeAI } from '@google/generative-ai';
import env from '../../config';
import { recordLLMCall } from './redis-cache';

// ========== INITIALISATION DES CLIENTS LLM ==========
// Initialiser les clients LLM avec validation des clés API

let groqClient: Groq | null = null;
let geminiClient: GoogleGenerativeAI | null = null;

// Initialiser Groq avec vérification de la clé
if (env.GROQ_API_KEY) {
  try {
    groqClient = new Groq({ apiKey: env.GROQ_API_KEY });
    console.log('✅ [Coach IA] Groq initialized successfully');
  } catch (error) {
    console.error('❌ [Coach IA] Groq initialization failed:', error instanceof Error ? error.message : 'Unknown error');
  }
} else {
  console.warn('⚠️  [Coach IA] GROQ_API_KEY not configured - will skip Groq and use only Gemini');
}

// Initialiser Gemini avec vérification de la clé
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

const TIMEOUT_MS = 2000; // 2 secondes par provider
const MAX_TOKENS = 512;

// ========== INTERFACES ==========

interface LLMResponse {
  content: string;
  provider: 'groq' | 'gemini';
  error?: string;
}

interface LLMMessage {
  role: 'user' | 'assistant';
  content: string;
}

// ========== FONCTIONS PRIVÉES ==========

/**
 * Appel Groq avec timeout (2s)
 * Retourne null si Groq n'est pas disponible ou si timeout/erreur
 */
async function callGroq(messages: LLMMessage[], systemPrompt: string): Promise<LLMResponse | null> {
  try {
    // Validation: Groq API key is required
    if (!groqClient) {
      console.warn('⚠️  [Coach IA] Groq client not initialized - skipping Groq');
      return null;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

    const response = await Promise.race([
      groqClient.chat.completions.create({
        model: 'llama-3.1-70b-versatile',
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages.map((m) => ({
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: m.content,
          })),
        ],
        temperature: 0.7,
        max_tokens: MAX_TOKENS,
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Groq timeout')), TIMEOUT_MS)
      ),
    ]);

    clearTimeout(timeoutId);

    const completion = response as any;
    return {
      content: completion.choices[0]?.message?.content || '',
      provider: 'groq',
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    console.warn('⚠️  [Coach IA] Groq failed:', errorMsg);
    return null;
  }
}

/**
 * Appel Gemini Flash avec timeout (2s)
 * Fallback final - ne retourne null que si Gemini client n'est pas initialisé
 */
async function callGemini(messages: LLMMessage[], systemPrompt: string): Promise<LLMResponse | null> {
  try {
    // Validation: Gemini client is required
    if (!geminiClient) {
      console.error('❌ [Coach IA] Gemini client not initialized - cannot proceed');
      return null;
    }

    const model = geminiClient.getGenerativeModel({
      model: 'gemini-1.5-flash',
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
          maxOutputTokens: MAX_TOKENS,
        },
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Gemini timeout')), TIMEOUT_MS)
      ),
    ]);

    const geminiResponse = response as any;
    return {
      content: geminiResponse.response?.text() || '',
      provider: 'gemini',
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    console.error('❌ [Coach IA] Gemini failed:', errorMsg);
    return null;
  }
}

// ========== FONCTIONS PUBLIQUES EXPORTÉES ==========

/**
 * Appel multi-LLM avec fallback automatique
 * 
 * Ordre de fallback:
 * 1. Groq (llama-3.1-70b-versatile) - si disponible
 * 2. Gemini (1.5-flash) - fallback final obligatoire
 * 
 * Together AI a été SUPPRIMÉ de cette version
 * 
 * @param messages Messages de conversation (format { role, content })
 * @param systemPrompt Prompt système pour contextualiser la réponse
 * @param userId User ID optionnel pour enregistrement des métriques
 * @returns Promise<LLMResponse> Réponse LLM avec provider utilisé
 * @throws Error Si tous les providers ont échoué
 */
export async function callWithFallback(
  messages: LLMMessage[],
  systemPrompt: string,
  userId?: string
): Promise<LLMResponse> {
  console.log('🔄 [Coach IA] Calling LLM with fallback (Groq > Gemini)');

  // ========== ESSAI 1: GROQ (si disponible) ==========
  if (groqClient) {
    let startTime = Date.now();
    const groqResult = await callGroq(messages, systemPrompt);
    let responseTime = Date.now() - startTime;
    
    if (groqResult && groqResult.content) {
      console.log('✅ [Coach IA] Réponse via Groq');
      if (userId) {
        await recordLLMCall(userId, 'groq', true, responseTime);
      }
      return groqResult;
    }
    
    if (userId) {
      await recordLLMCall(userId, 'groq', false, responseTime);
    }
    console.log('⚠️  [Coach IA] Groq failed, trying Gemini...');
  }

  // ========== ESSAI 2 (FINAL): GEMINI ==========
  if (!geminiClient) {
    throw new Error('❌ [Coach IA] Gemini client not initialized - cannot proceed');
  }

  let startTime = Date.now();
  const geminiResult = await callGemini(messages, systemPrompt);
  let responseTime = Date.now() - startTime;
  
  if (geminiResult && geminiResult.content) {
    console.log('✅ [Coach IA] Réponse via Gemini');
    if (userId) {
      await recordLLMCall(userId, 'gemini', true, responseTime);
    }
    return geminiResult;
  }
  
  if (userId) {
    await recordLLMCall(userId, 'gemini', false, responseTime);
  }

  // ========== TOUS LES PROVIDERS ONT ÉCHOUÉ ==========
  console.error('❌ [Coach IA] Tous les fournisseurs LLM ont échoué');
  throw new Error('Service Coach IA temporairement indisponible. Veuillez réessayer dans quelques instants.');
}

/**
 * Appel multi-LLM avec streaming (AsyncGenerator)
 * 
 * Note: Le streaming n'est disponible que via Gemini (le seul provider supportant le streaming API)
 * Groq n'est pas utilisé ici car sa SDK ne supporte pas le streaming de la même façon
 * 
 * @param messages Messages de conversation
 * @param systemPrompt Prompt système
 * @yields string Chunks de réponse au fur et à mesure
 * @throws Error Si Gemini n'est pas disponible ou streaming échoue
 */
export async function* callWithFallbackStream(
  messages: LLMMessage[],
  systemPrompt: string
): AsyncGenerator<string> {
  try {
    if (!geminiClient) {
      throw new Error('❌ [Coach IA] Gemini client not initialized - cannot stream');
    }

    const model = geminiClient.getGenerativeModel({
      model: 'gemini-1.5-flash',
      systemInstruction: systemPrompt,
    });

    const result = await model.generateContentStream({
      contents: messages.map((msg) => ({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }],
      })),
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: MAX_TOKENS,
      },
    });

    console.log('🔄 [Coach IA] Streaming via Gemini');

    for await (const chunk of result.stream) {
      const text = chunk.text();
      if (text) {
        yield text;
      }
    }

    console.log('✅ [Coach IA] Stream completed via Gemini');
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    console.error('❌ [Coach IA] Error streaming LLM response:', errorMsg);
    throw new Error('Service Coach IA temporairement indisponible. Veuillez réessayer dans quelques instants.');
  }
}

export default {
  callWithFallback,
  callWithFallbackStream,
};
