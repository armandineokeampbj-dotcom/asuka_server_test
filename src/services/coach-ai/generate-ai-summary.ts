/**
 * Service de génération de résumé IA du profil utilisateur
 * Génère un résumé max 25 mots pour la personnalisation du Coach IA
 * Cache dans Redis avec TTL 1h
 */

import { GoogleGenerativeAI } from '@google/generative-ai';
import env from '../../config';
import { getAISummaryFromCache, setAISummaryInCache, invalidateAISummaryCache } from './redis-cache';

const geminiClient = new GoogleGenerativeAI(env.GOOGLE_GENAI_API_KEY);

interface UserProfile {
  firstName?: string;
  lastName?: string;
  location?: string;
  country?: string;
  interests?: string[];
  skills?: string[];
  goals?: string[];
  bio?: string;
  scores?: {
    employability?: number;
    leadership?: number;
    digital?: number;
    communication?: number;
    entrepreneurship?: number;
    community?: number;
  };
}

/**
 * Génère un résumé IA du profil utilisateur (max 25 mots)
 * @param user - Profil utilisateur
 * @param lang - Langue ('fr' ou 'en')
 * @returns Résumé du profil
 */
export async function generateAISummary(
  user: UserProfile,
  lang: string = 'fr'
): Promise<string> {
  try {
    // Construire un texte descriptif du profil
    const topSkills = (user.skills || []).slice(0, 3).join(', ');
    const topGoals = (user.goals || []).slice(0, 2).join(', ');
    const topInterests = (user.interests || []).slice(0, 3).join(', ');

    // Trouver les scores les plus élevés
    const scoresArray = Object.entries(user.scores || {})
      .map(([key, value]) => ({ name: key, value }))
      .sort((a, b) => (b.value || 0) - (a.value || 0))
      .slice(0, 2)
      .map((s) => s.name);

    const profileDescription =
      lang === 'fr'
        ? `Profil utilisateur: ${user.firstName} ${user.lastName || ''}, basé en ${user.location}. ` +
          `Compétences principales: ${topSkills}. ` +
          `Objectifs: ${topGoals}. ` +
          `Intérêts: ${topInterests}. ` +
          `Points forts: ${scoresArray.join(', ')}.`
        : `User profile: ${user.firstName} ${user.lastName || ''}, based in ${user.location}. ` +
          `Main skills: ${topSkills}. ` +
          `Goals: ${topGoals}. ` +
          `Interests: ${topInterests}. ` +
          `Strengths: ${scoresArray.join(', ')}.`;

    // Demander à Gemini de générer un résumé
    const model = geminiClient.getGenerativeModel({
      model: 'gemini-1.5-flash',
    });

    const prompt =
      lang === 'fr'
        ? `Génère un résumé TRÈS COURT (max 25 mots) décrivant ce profil utilisateur de manière positive et motivante pour un coach IA. Le résumé doit capturer ses forces principales. Sois direct et concis.\n\n${profileDescription}`
        : `Generate a VERY SHORT summary (max 25 words) describing this user profile in a positive and motivating way for an AI coach. The summary should capture their main strengths. Be direct and concise.\n\n${profileDescription}`;

    const result = await model.generateContent({
      contents: [
        {
          role: 'user',
          parts: [{ text: prompt }],
        },
      ],
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 100,
      },
    });

    const summary = result.response.text().trim();

    // Vérifier et limiter à 25 mots
    const wordCount = summary.split(/\s+/).length;
    let finalSummary = summary;

    if (wordCount > 25) {
      const truncated = summary.split(/\s+/).slice(0, 25).join(' ');
      finalSummary = truncated + '...';
    }

    console.log('✅ Generated AI summary for user', {
      firstName: user.firstName,
      wordCount: finalSummary.split(/\s+/).length,
    });

    return finalSummary;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    console.error('❌ Error generating AI summary:', errorMsg);

    // Retourner un résumé par défaut en cas d'erreur
    const defaultSummary = user.firstName ? `Utilisateur motivé: ${user.firstName}` : 'Utilisateur motivé';
    return defaultSummary;
  }
}

/**
 * Récupère le résumé IA du profil (depuis cache Redis, puis MongoDB, puis génère un nouveau)
 * @param user - Profil utilisateur
 * @param userId - ID utilisateur pour le cache
 * @param existingAISummary - Résumé existant (optionnel)
 * @param forceRegenerate - Forcer la régénération
 * @returns Résumé IA
 */
export async function getOrGenerateAISummary(
  user: UserProfile,
  userId?: string,
  existingAISummary?: string,
  forceRegenerate: boolean = false
): Promise<string> {
  // 1. Essayer Redis cache si userId fourni
  if (userId && !forceRegenerate) {
    const cached = await getAISummaryFromCache(userId);
    if (cached) {
      return cached;
    }
  }

  // 2. Si un résumé valide existe et pas de régénération forcée, le retourner
  if (existingAISummary && !forceRegenerate && existingAISummary.length > 0) {
    // Aussi le stocker en cache Redis pour la prochaine fois
    if (userId) {
      await setAISummaryInCache(userId, existingAISummary);
    }
    return existingAISummary;
  }

  // 3. Générer un nouveau résumé
  const newSummary = await generateAISummary(user);

  // 4. Stocker en cache Redis
  if (userId) {
    await setAISummaryInCache(userId, newSummary);
  }

  return newSummary;
}

export default {
  generateAISummary,
  getOrGenerateAISummary,
};
