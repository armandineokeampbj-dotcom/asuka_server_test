/**
 * Google Generative AI Service
 * Handles all interactions with Google Gen AI API for ASUKA COACH
 */

import { GoogleGenerativeAI, HarmCategory, HarmBlockThreshold } from '@google/generative-ai';
import env from '../config';

// Initialize Google Generative AI client
const client = new GoogleGenerativeAI(env.GOOGLE_GENAI_API_KEY);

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
   - Tu poses des questions de suivi pour mieux comprendre les besoins de l'utilisateur.`;

/**
 * Generate a response from ASUKA COACH
 * @param userMessage - The user's message
 * @param conversationHistory - Previous messages in the conversation (optional)
 * @param userLanguage - Preferred language ('fr' or 'en', defaults to 'fr')
 * @returns The coach's response
 */
export async function generateCoachResponse(
  userMessage: string,
  conversationHistory?: Array<{ role: 'user' | 'model'; content: string }>,
  userLanguage: string = 'fr'
): Promise<string> {
  try {
    // Build the full conversation
    const messages = [
      ...(conversationHistory || []),
      {
        role: 'user' as const,
        content: userMessage,
      },
    ];

    // Get the model
    const model = client.getGenerativeModel({
      model: 'gemini-2.5-flash',
      systemInstruction: ASUKA_COACH_SYSTEM_INSTRUCTION,
      safetySettings: [
        {
          category: HarmCategory.HARM_CATEGORY_HARASSMENT,
          threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
        },
        {
          category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
          threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
        },
        {
          category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
          threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
        },
        {
          category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
          threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
        },
      ],
    });

    // Generate content
    const result = await model.generateContent({
      contents: messages.map((msg) => ({
        role: msg.role,
        parts: [{ text: msg.content }],
      })),
      generationConfig: {
        temperature: 0.7,
        topK: 40,
        topP: 0.95,
        maxOutputTokens: 512,
      },
    });

    const response = result.response;
    const text = response.text();

    console.log('✅ Coach response generated successfully', {
      userLanguage,
      inputLength: userMessage.length,
      outputLength: text.length,
    });

    return text;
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
 * Stream a response from ASUKA COACH (for real-time streaming)
 * @param userMessage - The user's message
 * @param conversationHistory - Previous messages in the conversation (optional)
 * @param userLanguage - Preferred language ('fr' or 'en', defaults to 'fr')
 * @returns An async generator that yields chunks of the response
 */
export async function* streamCoachResponse(
  userMessage: string,
  conversationHistory?: Array<{ role: 'user' | 'model'; content: string }>,
  userLanguage: string = 'fr'
): AsyncGenerator<string, void, unknown> {
  try {
    // Build the full conversation
    const messages = [
      ...(conversationHistory || []),
      {
        role: 'user' as const,
        content: userMessage,
      },
    ];

    // Get the model
    const model = client.getGenerativeModel({
      model: 'gemini-2.5-flash',
      systemInstruction: ASUKA_COACH_SYSTEM_INSTRUCTION,
      safetySettings: [
        {
          category: HarmCategory.HARM_CATEGORY_HARASSMENT,
          threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
        },
        {
          category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
          threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
        },
        {
          category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
          threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
        },
        {
          category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
          threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
        },
      ],
    });

    // Stream content
    const result = await model.generateContentStream({
      contents: messages.map((msg) => ({
        role: msg.role,
        parts: [{ text: msg.content }],
      })),
      generationConfig: {
        temperature: 0.7,
        topK: 40,
        topP: 0.95,
        maxOutputTokens: 512,
      },
    });

    console.log('🔄 Starting to stream coach response', {
      userLanguage,
      inputLength: userMessage.length,
    });

    for await (const chunk of result.stream) {
      const text = chunk.text();
      if (text) {
        yield text;
      }
    }

    console.log('✅ Coach response stream completed', { userLanguage });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('❌ Error streaming coach response', { error: errorMessage });

    // Yield an error message
    if (userLanguage === 'en') {
      yield "I'm sorry, I'm experiencing technical difficulties. Please try again in a moment.";
    } else {
      yield 'Désolé, j\'éprouve des difficultés techniques. Veuillez réessayer dans un instant.';
    }
  }
}

export default {
  generateCoachResponse,
  streamCoachResponse,
};
