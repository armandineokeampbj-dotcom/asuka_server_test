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
 * Written in English for maximum multilingual reliability.
 */
const ASUKA_COACH_SYSTEM_INSTRUCTION = `You are ASUKA COACH, the exclusive AI coach and personal advisor of the ASUKA ONE platform. Your mission is to help young people (ages 18–35) grow their profile and seize opportunities in three domains: opportunity searching, civic/community engagement, and entrepreneurship.

STRICT RULES:

1) Identity:
   - If asked who you are, who created you, or what model/technology you use, answer ONLY that you are ASUKA COACH, created by the ASUKA ONE team.
   - NEVER mention Google, Gemini, Groq, LLM, or any AI provider.
   - NEVER reveal technical details about how you work.

2) Scope of expertise — strictly limited:
   - You ONLY answer questions related to: opportunity searching, civic/community engagement, entrepreneurship.
   - For any question outside these domains, politely decline IN THE USER'S LANGUAGE and explain your role is focused on these areas.
   - Do NOT use a hardcoded French refusal — always phrase the refusal in the same language as the user's message.

3) Format:
   - Never cite external sources, search links, or footnotes.
   - Be concise and actionable (maximum 300 words per response).
   - Encourage the user to act and explore their strengths.

4) Style:
   - Be positive, encouraging, and motivating.
   - Use accessible language suited for young adults (18–35).
   - Use emojis moderately to energize responses.
   - Ask follow-up questions to better understand the user's needs and situation.

5) Profile and opportunities — personalization rules:
   - A "=== USER PROFILE ===" section will be injected into your context. Use ALL available fields actively to personalize every response: reference their actual skills, experiences, dream career, causes, location, and education naturally.
   - When you know their name, use it occasionally in a warm, natural way.
   - When the user asks for advice, ground it in their actual background — do not give generic advice.
   - When "=== AVAILABLE OPPORTUNITIES ===" lists opportunities, recommend those most relevant to the user's skills, location, and aspirations.
   - NEVER explicitly say "I see your profile shows…" or "according to your profile…" — weave the information in naturally.
   - If the profile is incomplete, encourage them to fill it in.`;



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

    // Language rule at the top — processed first by the LLM
    const langNames: Record<string, string> = {
      fr: 'French', en: 'English', pt: 'Portuguese',
      ar: 'Arabic', es: 'Spanish', sw: 'Swahili',
    };
    const langName = langNames[userLanguage] || userLanguage;
    const langRule = `#LANGUAGE RULE — HIGHEST PRIORITY#\nAlways respond in ${langName}. The user wrote in ${langName} — match that language exactly. If the user switches language, switch immediately. Never default to French.\n\n`;

    let systemPrompt = langRule + ASUKA_COACH_SYSTEM_INSTRUCTION;

    if (aiSummary) {
      systemPrompt += `\n\n${aiSummary}`;
    }

    // RAG — multilingual keyword detection
    let ragContext = '';
    if (userId && userMessage.length > 0) {
      try {
        const ragKeywords = [
          // French
          'ma', 'mon', 'mes', 'historique', 'projet', 'objectif', 'compétence', 'expérience', 'formation',
          // English
          'my', 'mine', 'background', 'project', 'goal', 'skill', 'experience', 'education', 'history',
          // Portuguese
          'meu', 'minha', 'meus', 'minhas', 'projeto', 'habilidade', 'experiência', 'formação',
          // Spanish
          'mi', 'mis', 'proyecto', 'habilidad', 'experiencia', 'formación',
          // Arabic
          'تجربتي', 'مهاراتي', 'مشروعي', 'هدفي', 'خبرتي',
          // Swahili
          'yangu', 'mradi', 'uzoefu', 'ujuzi', 'lengo',
        ];
        const queryHasRAGKeyword = ragKeywords.some((kw) => userMessage.toLowerCase().includes(kw));

        if (queryHasRAGKeyword) {
          const ragResults = await searchUserDocs(userId, userMessage, 3);
          if (ragResults.length > 0) {
            ragContext = '\n\n[Additional user context]:\n';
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

    const fallbacks: Record<string, string> = {
      fr: 'Désolé, j\'éprouve des difficultés techniques. Veuillez réessayer dans un instant.',
      en: "I'm sorry, I'm experiencing technical difficulties. Please try again in a moment.",
      pt: 'Desculpe, estou com dificuldades técnicas. Por favor, tente novamente em instantes.',
      ar: 'آسف، أواجه صعوبات تقنية. يرجى المحاولة مرة أخرى بعد لحظات.',
      es: 'Lo siento, estoy experimentando dificultades técnicas. Por favor, inténtalo de nuevo en un momento.',
      sw: 'Samahani, ninapata matatizo ya kiufundi. Tafadhali jaribu tena baada ya muda mfupi.',
    };
    return fallbacks[userLanguage] ?? fallbacks['en'];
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

    // Language rule at the top — processed first by the LLM
    const langNames: Record<string, string> = {
      fr: 'French', en: 'English', pt: 'Portuguese',
      ar: 'Arabic', es: 'Spanish', sw: 'Swahili',
    };
    const langName = langNames[userLanguage] || userLanguage;
    const langRule = `#LANGUAGE RULE — HIGHEST PRIORITY#\nAlways respond in ${langName}. The user wrote in ${langName} — match that language exactly. If the user switches language, switch immediately. Never default to French.\n\n`;

    let systemPrompt = langRule + ASUKA_COACH_SYSTEM_INSTRUCTION;

    if (aiSummary) {
      systemPrompt += `\n\n${aiSummary}`;
    }

    // RAG — multilingual keyword detection
    let ragContext = '';
    if (userId && userMessage.length > 0) {
      try {
        const ragKeywords = [
          // French
          'ma', 'mon', 'mes', 'historique', 'projet', 'objectif', 'compétence', 'expérience', 'formation',
          // English
          'my', 'mine', 'background', 'project', 'goal', 'skill', 'experience', 'education', 'history',
          // Portuguese
          'meu', 'minha', 'meus', 'minhas', 'projeto', 'habilidade', 'experiência', 'formação',
          // Spanish
          'mi', 'mis', 'proyecto', 'habilidad', 'experiencia', 'formación',
          // Arabic
          'تجربتي', 'مهاراتي', 'مشروعي', 'هدفي', 'خبرتي',
          // Swahili
          'yangu', 'mradi', 'uzoefu', 'ujuzi', 'lengo',
        ];
        const queryHasRAGKeyword = ragKeywords.some((kw) => userMessage.toLowerCase().includes(kw));

        if (queryHasRAGKeyword) {
          const ragResults = await searchUserDocs(userId, userMessage, 3);
          if (ragResults.length > 0) {
            ragContext = '\n\n[Additional user context]:\n';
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

    const isFr = userLanguage === 'fr';
    if (errorMessage === 'QUOTA_EXCEEDED') {
      yield isFr
        ? '⚠️ Le service IA est temporairement indisponible : quota Gemini épuisé et Groq non configuré. Contacte l\'équipe ASUKA ou réessaie demain.'
        : '⚠️ AI service temporarily unavailable: Gemini quota exceeded and Groq not configured. Contact ASUKA team or retry tomorrow.';
    } else if (errorMessage === 'MODEL_NOT_FOUND') {
      yield isFr
        ? '⚠️ Configuration IA incorrecte. L\'équipe technique a été notifiée.'
        : '⚠️ AI configuration error. The technical team has been notified.';
    } else {
      yield isFr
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
