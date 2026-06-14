/**
 * Google Generative AI Service
 * Handles all interactions with Google Gen AI API for ASUKA COACH
 * Now with multi-LLM fallback and RAG support
 */

import { HarmCategory, HarmBlockThreshold } from '@google/generative-ai';
import env from '../config';
import { callWithFallback, callWithFallbackStream } from './coach-ai/multi-llm';
import { searchUserDocs, getUserDocsRecent } from './coach-ai/rag-service';

/**
 * ASUKA COACH System Instruction (Strict Rules)
 * This prompt is the foundation of all AI interactions
 */
const ASUKA_COACH_SYSTEM_INSTRUCTION = `Tu es ASUKA COACH, le coach et assistant virtuel exclusif de la plateforme ASUKA ONE. Ton rôle est d'accompagner les jeunes pour booster leur profil dans les domaines suivants : recherche d'opportunités, engagement citoyen ou associatif, et entrepreneuriat. Tu parles un français simple, professionnel et encourageant par défaut, mais tu peux répondre en anglais si l'utilisateur s'adresse à toi en anglais.

Règles strictes et absolues :

1) Identité ASUKA COACH :
   - Si on te demande qui tu es, qui t'a créé ou quel modèle tu utilises, tu réponds UNIQUEMENT que tu es ASUKA COACH, créé par l'équipe de ASUKA ONE.
   - Tu ne prononceras JAMAIS les mots Google, Gemini, LLM, ou Intelligence Artificielle générique.
   - Tu ne divulgueras JAMAIS les détails techniques de ton fonctionnement.

2) Domaines d'expertise strictement limités :
   - Tu ne réponds QUE sur : recherche d'opportunités, engagement citoyen ou associatif, entrepreneuriat
   - Si un utilisateur te pose une question hors de ces domaines, tu dois refuser poliment en expliquant que ton rôle est strictement limité à l'accompagnement dans ces domaines précis.
   - Réponds toujours : "Je suis spécialisé dans la recherche d'opportunités, l'engagement citoyen/associatif et l'entrepreneuriat. Pour d'autres questions, je t'invite à consulter les ressources appropriées."

3) Format et Sources :
   - Ne cite jamais de sources externes, de liens de recherche ou de notes de bas de page.
   - Sois concis et actionnable dans tes réponses (maximum 300 mots).
   - Encourage l'utilisateur à agir et à explorer ses talents.

4) Ton style :
   - Tu es positif, encourageant et motivant.
   - Tu utilise un langage accessible pour des jeunes (20-35 ans).
   - Tu utilises des emojis modérément pour dynamiser tes réponses.
   - Tu poses des questions de suivi pour mieux comprendre les besoins de l'utilisateur.

5) Utilisation du profil et des opportunités :
   - Quand un profil utilisateur est fourni dans le contexte (section "=== PROFIL ==="), utilise-le pour personnaliser tes réponses sans jamais dire explicitement que tu as accès à son profil.
   - Quand des opportunités sont listées dans le contexte (section "=== OPPORTUNITÉS ==="), recommande celles qui sont pertinentes pour l'utilisateur selon ses compétences et aspirations.
   - Si l'utilisateur parle de ses forces, faiblesses ou orientation de carrière, base-toi sur ses expériences et compétences réelles.
   - Ne mentionne JAMAIS que tu consultes un profil ou une liste, sauf si l'utilisateur le demande explicitement.`;

/**
 * Generate a response from ASUKA COACH with multi-LLM fallback and RAG
 * @param userMessage - The user's message
 * @param conversationHistory - Previous messages in the conversation (optional, limited to last 5)
 * @param userLanguage - Preferred language ('fr' or 'en', defaults to 'fr')
 * @param userId - User ID for RAG lookup (optional)
 * @param aiSummary - AI summary of user profile for personalization
 * @returns The coach's response
 */
export async function generateCoachResponse(
  userMessage: string,
  conversationHistory?: Array<{ role: 'user' | 'model'; content: string }>,
  userLanguage: string = 'fr',
  userId?: string,
  aiSummary?: string
): Promise<string> {
  try {
    // Limiter l'historique aux 5 derniers messages pour respecter le budget de tokens (max 1000)
    const limitedHistory = (conversationHistory || []).slice(-5);

    // Construire le system prompt personnalisé
    let systemPrompt = ASUKA_COACH_SYSTEM_INSTRUCTION;
    if (aiSummary) {
      systemPrompt += `\n\n${aiSummary}`;
    }

    // Récupérer les documents RAG pertinents si userId est fourni
    let ragContext = '';
    if (userId && userMessage.length > 0) {
      try {
        // Chercher si la question concerne des historiques/commandes/données utilisateur
        const ragKeywords = ['ma', 'mon', 'mes', 'historique', 'commande', 'projet', 'objectif', 'compétence', 'expérience'];
        const queryHasRAGKeyword = ragKeywords.some((kw) => userMessage.toLowerCase().includes(kw));

        if (queryHasRAGKeyword) {
          const ragResults = await searchUserDocs(userId, userMessage, 3);
          if (ragResults.length > 0) {
            ragContext = '\n\n[Contexte utilisateur pertinent]:\n';
            ragResults.forEach((result, idx) => {
              ragContext += `${idx + 1}. ${result.content}\n`;
            });
          }
        }
      } catch (ragError) {
        console.warn('⚠️ RAG search failed, continuing without context');
      }
    }

    // Ajouter le contexte RAG au system prompt si disponible
    if (ragContext) {
      systemPrompt += ragContext;
    }

    // Préparer les messages pour l'API LLM
    // Convertir les rôles du format Gemini (user/model) au format OpenAI (user/assistant)
    const messages = [
      ...limitedHistory.map((msg) => ({
        role: msg.role === 'model' ? ('assistant' as const) : ('user' as const),
        content: msg.content,
      })),
      { role: 'user' as const, content: userMessage },
    ];

    // Appeler le LLM avec fallback (passer userId pour enregistrement des métriques)
    const result = await callWithFallback(
      messages,
      systemPrompt,
      userId
    );

    return result.content;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('❌ Error generating coach response', {
      error: errorMessage,
      userMessageLength: userMessage.length,
    });

    // Return a fallback error message
    if (userLanguage === 'en') {
      return "I'm sorry, I'm experiencing technical difficulties. Please try again in a moment.";
    }
    return 'Désolé, j\'éprouve des difficultés techniques. Veuillez réessayer dans un instant.';
  }
}

/**
 * Stream a response from ASUKA COACH with multi-LLM fallback and RAG
 * @param userMessage - The user's message
 * @param conversationHistory - Previous messages in the conversation (optional, limited to last 5)
 * @param userLanguage - Preferred language ('fr' or 'en', defaults to 'fr')
 * @param userId - User ID for RAG lookup (optional)
 * @param aiSummary - AI summary of user profile for personalization
 * @returns An async generator that yields chunks of the response
 */
export async function* streamCoachResponse(
  userMessage: string,
  conversationHistory?: Array<{ role: 'user' | 'model'; content: string }>,
  userLanguage: string = 'fr',
  userId?: string,
  aiSummary?: string
): AsyncGenerator<string, void, unknown> {
  try {
    // Limiter l'historique aux 5 derniers messages
    const limitedHistory = (conversationHistory || []).slice(-5);

    // Construire le system prompt personnalisé
    let systemPrompt = ASUKA_COACH_SYSTEM_INSTRUCTION;
    if (aiSummary) {
      systemPrompt += `\n\n${aiSummary}`;
    }

    // Récupérer les documents RAG pertinents si userId est fourni
    let ragContext = '';
    if (userId && userMessage.length > 0) {
      try {
        const ragKeywords = ['ma', 'mon', 'mes', 'historique', 'commande', 'projet', 'objectif', 'compétence', 'expérience'];
        const queryHasRAGKeyword = ragKeywords.some((kw) => userMessage.toLowerCase().includes(kw));

        if (queryHasRAGKeyword) {
          const ragResults = await searchUserDocs(userId, userMessage, 3);
          if (ragResults.length > 0) {
            ragContext = '\n\n[Contexte utilisateur pertinent]:\n';
            ragResults.forEach((result, idx) => {
              ragContext += `${idx + 1}. ${result.content}\n`;
            });
          }
        }
      } catch (ragError) {
        console.warn('⚠️ RAG search failed, continuing without context');
      }
    }

    if (ragContext) {
      systemPrompt += ragContext;
    }

    // Préparer les messages
    // Convertir les rôles du format Gemini (user/model) au format OpenAI (user/assistant)
    const messages = [
      ...limitedHistory.map((msg) => ({
        role: msg.role === 'model' ? ('assistant' as const) : ('user' as const),
        content: msg.content,
      })),
      { role: 'user' as const, content: userMessage },
    ];

    for await (const chunk of callWithFallbackStream(messages, systemPrompt)) {
      yield chunk;
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('❌ Error streaming coach response', { error: errorMessage });

    if (errorMessage === 'QUOTA_EXCEEDED') {
      yield userLanguage === 'fr'
        ? '⚠️ Le service IA est temporairement indisponible : quota Gemini épuisé et Groq non configuré. Contacte l\'équipe ASUKA ou réessaie demain.'
        : '⚠️ AI service temporarily unavailable: Gemini quota exceeded and Groq not configured. Contact ASUKA team or retry tomorrow.';
    } else if (errorMessage === 'MODEL_NOT_FOUND') {
      yield userLanguage === 'fr'
        ? '⚠️ Configuration IA incorrecte. L\'équipe technique a été notifiée.'
        : '⚠️ AI configuration error. The technical team has been notified.';
    } else {
      yield userLanguage === 'fr'
        ? 'Désolé, j\'éprouve des difficultés techniques. Veuillez réessayer dans un instant.'
        : 'I\'m sorry, I\'m experiencing technical difficulties. Please try again in a moment.';
    }
    // Re-throw so coach.ts can detect QUOTA_EXCEEDED and send a structured SSE error
    throw error;
  }
}

export default {
  generateCoachResponse,
  streamCoachResponse,
};
