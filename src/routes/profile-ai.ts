import { Router, Response } from 'express';
import mongoose from 'mongoose';
import { authenticate, AuthRequest } from '../middleware/auth';
import { callWithFallback } from '../services/coach-ai/multi-llm';
import { generateCvPdfBuffer } from '../services/cv-generator';
import { uploadCvAndGetSignedUrl } from '../services/supabase-storage-service';
import { getCollections, UserModel } from '../db';
import { buildProfileSlug } from '../utils/slug';
import env from '../config';

const router = Router();

const VALID_ACTIONS = ['analyze_profile', 'generate_cv', 'score_match'] as const;
type ProfileAiAction = (typeof VALID_ACTIONS)[number];

function extractJson(text: string): any {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {}
  // Strip possible ```json ... ``` fences
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) {
    return JSON.parse(fenced[1].trim());
  }
  // Last resort: grab first {...} block
  const block = trimmed.match(/\{[\s\S]*\}/);
  if (block) {
    return JSON.parse(block[0]);
  }
  throw new Error('No JSON found in LLM response');
}

/**
 * Reformule les champs textuels du profil via IA pour un CV professionnel.
 * Ne touche pas aux données factuelles (noms, dates, entreprises, écoles).
 * Retourne le profil enrichi, ou le profil d'origine si l'IA échoue.
 */
async function reformulateCvContent(profile: any, lang: 'fr' | 'en'): Promise<any> {
  const langLabel = lang === 'fr' ? 'français' : 'English';

  const systemPrompt = `Tu es un expert en rédaction de CV professionnels pour de jeunes talents africains.
Ton rôle est de reformuler les champs textuels fournis pour les rendre percutants et professionnels, SANS inventer de faits ni exagérer.

Règles strictes :
- Reformule UNIQUEMENT les champs textuels (bio, descriptions, impacts, achievements).
- NE MODIFIE JAMAIS les noms propres, dates, noms d'entreprises, noms d'écoles, titres de poste, noms de compétences.
- Utilise des verbes d'action forts au passé (développé, conçu, piloté, optimisé, coordonné, déployé…).
- Si un champ est vide ou absent, laisse-le vide ("").
- Sois concis, orienté résultats, professionnel.
- Réponds en ${langLabel}.
- Retourne UNIQUEMENT un objet JSON valide, sans texte autour ni balises markdown.

Structure JSON de sortie attendue (respecte exactement ces clés) :
{
  "bio": "...",
  "experiences": [{ "id": "...", "description": "...", "impact": "..." }],
  "education": [{ "id": "...", "achievements": "..." }],
  "portfolio": [{ "id": "...", "description": "..." }]
}`;

  // N'envoie à l'IA que les champs textuels pour économiser les tokens
  const textPayload = {
    bio: profile.bio || '',
    experiences: (profile.experiences || []).map((e: any) => ({
      id: e.id || String(e._id) || '',
      description: e.description || '',
      impact: e.impact || '',
    })),
    education: (profile.education || []).map((e: any) => ({
      id: e.id || String(e._id) || '',
      achievements: e.achievements || '',
    })),
    portfolio: (profile.portfolio || []).map((p: any) => ({
      id: p.id || String(p._id) || '',
      description: p.description || '',
    })),
  };

  // Pas de contenu textuel à reformuler → retour immédiat
  const hasContent =
    textPayload.bio ||
    textPayload.experiences.some((e: any) => e.description || e.impact) ||
    textPayload.education.some((e: any) => e.achievements) ||
    textPayload.portfolio.some((p: any) => p.description);

  if (!hasContent) return profile;

  const result = await callWithFallback(
    [{ role: 'user', content: `Reformule les textes de ce profil CV :\n${JSON.stringify(textPayload, null, 2)}` }],
    systemPrompt,
    undefined,
    2000
  );

  const parsed = extractJson(result.content);
  const enriched = { ...profile };

  if (parsed.bio) enriched.bio = parsed.bio;

  if (Array.isArray(parsed.experiences) && parsed.experiences.length > 0) {
    enriched.experiences = (profile.experiences || []).map((exp: any) => {
      const expId = exp.id || String(exp._id) || '';
      const ref = parsed.experiences.find((r: any) => r.id === expId);
      if (!ref) return exp;
      return {
        ...exp,
        description: ref.description || exp.description,
        impact:      ref.impact      || exp.impact,
      };
    });
  }

  if (Array.isArray(parsed.education) && parsed.education.length > 0) {
    enriched.education = (profile.education || []).map((edu: any) => {
      const eduId = edu.id || String(edu._id) || '';
      const ref = parsed.education.find((r: any) => r.id === eduId);
      if (!ref) return edu;
      return { ...edu, achievements: ref.achievements || edu.achievements };
    });
  }

  if (Array.isArray(parsed.portfolio) && parsed.portfolio.length > 0) {
    enriched.portfolio = (profile.portfolio || []).map((port: any) => {
      const portId = port.id || String(port._id) || '';
      const ref = parsed.portfolio.find((r: any) => r.id === portId);
      if (!ref) return port;
      return { ...port, description: ref.description || port.description };
    });
  }

  return enriched;
}


router.post('/', authenticate, async (req: AuthRequest, res: Response) => {
  const { action, lang = 'fr', profile, opportunity } = req.body;

  if (!action || !VALID_ACTIONS.includes(action as ProfileAiAction)) {
    return res.status(400).json({
      error: `Action invalide. Valeurs acceptées : ${VALID_ACTIONS.join(', ')}`,
    });
  }

  try {
    // ─── analyze_profile ─────────────────────────────────────────────────────
    if (action === 'analyze_profile') {
      const aiUserId = req.user?.id;
      if (!aiUserId) return res.status(401).json({ error: 'Non authentifié' });

      // ── Rate limit: 1× per 30 days ─────────────────────────────────────────
      const collections = await getCollections();
      const aiUser = await collections.users.findOne({ _id: aiUserId }).lean() as any;
      if (aiUser?.lastAiInsightsAt) {
        const daysSince =
          (Date.now() - new Date(aiUser.lastAiInsightsAt).getTime()) /
          (1000 * 60 * 60 * 24);
        if (daysSince < 30) {
          const nextAvailableDate = new Date(
            new Date(aiUser.lastAiInsightsAt).getTime() + 30 * 24 * 60 * 60 * 1000
          );
          return res.status(429).json({
            error: 'rate_limited',
            message:
              lang === 'fr'
                ? 'Tu as déjà généré tes insights IA ce mois-ci.'
                : 'You already generated AI insights this month.',
            nextAvailableAt: nextAvailableDate,
          });
        }
      }

      const systemPrompt = `Tu es un expert en développement de carrière et analyse de profils professionnels pour des jeunes africains.
Tu reçois un profil JSON et tu dois retourner UNIQUEMENT un objet JSON valide, sans texte autour, sans balises markdown.
Structure de réponse attendue (respecte exactement ces clés) :
{
  "personality": "Une phrase décrivant la personnalité / le type de profil",
  "strengths": ["force 1", "force 2", "force 3"],
  "improvements": ["axe d'amélioration 1", "axe d'amélioration 2"],
  "tips_fr": ["conseil concret 1 en français", "conseil concret 2"],
  "tips_en": ["practical tip 1 in English", "practical tip 2"],
  "identity_labels": ["label 1", "label 2", "label 3"],
  "readiness": {
    "job": 0,
    "internship": 0,
    "freelance": 0,
    "entrepreneurship": 0,
    "leadership": 0
  }
}
Règles :
- Les scores readiness sont entre 0 et 100, basés sur le profil (compétences, expériences, formations, portfolio).
- identity_labels : 3 à 5 étiquettes courtes décrivant le profil (ex: "Tech & Innovation", "Entrepreneur", "Engagé socialement").
- Réponds dans la langue : ${lang === 'fr' ? 'français pour personality, strengths, improvements (tips_fr en français, tips_en en anglais)' : 'English for personality, strengths, improvements (tips_en in English, tips_fr in French)'}.
- Retourne UNIQUEMENT le JSON, rien d'autre.`;

      const userMessage = `Voici le profil JSON à analyser :\n${JSON.stringify(profile, null, 2)}`;

      const result = await callWithFallback(
        [{ role: 'user', content: userMessage }],
        systemPrompt,
        aiUserId,
        2048
      );

      let parsed: any;
      try {
        parsed = extractJson(result.content);
      } catch (parseErr) {
        console.error('[Profile AI] analyze_profile — parse error:', result.content.slice(0, 300));
        return res.status(502).json({ error: 'Réponse IA invalide — impossible de parser le JSON retourné.' });
      }

      // Update rate limit timestamp (non-fatal)
      try {
        await collections.users.updateOne(
          { _id: aiUserId },
          { $set: { lastAiInsightsAt: new Date() } }
        );
      } catch {}

      return res.json(parsed);
    }

    // ─── generate_cv ─────────────────────────────────────────────────────────
    if (action === 'generate_cv') {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ error: 'Non authentifié' });

      const collections = await getCollections();

      // ── Limite journalière configurable (CV_DAILY_LIMIT) ──────────────────
      // Try both string and ObjectId _id to handle legacy accounts
      let existingUser: any = await collections.users.findOne({ _id: userId }).lean();
      if (!existingUser) {
        try {
          const { ObjectId } = await import('mongodb');
          existingUser = await collections.users.findOne({ _id: new ObjectId(userId) as any }).lean();
        } catch { /* not a valid ObjectId, skip */ }
      }
      const today = new Date().toISOString().slice(0, 10); // "YYYY-MM-DD"
      const isToday = (existingUser as any)?.cvDailyResetDate === today;
      const dailyCount: number = isToday ? ((existingUser as any)?.cvDailyCount ?? 0) : 0;
      const limit = env.CV_DAILY_LIMIT;

      if (dailyCount >= limit) {
        const remaining = limit - dailyCount;
        return res.status(429).json({
          error: lang === 'fr'
            ? `Limite atteinte : ${limit} génération${limit > 1 ? 's' : ''} par jour. Réessaie demain.`
            : `Daily limit reached: ${limit} generation${limit > 1 ? 's' : ''} per day. Try again tomorrow.`,
          limit,
          used: dailyCount,
          remaining,
        });
      }

      // ── Slug profil public (génération si absent) ──────────────────────────
      let profileSlug = (existingUser as any)?.profileSlug ?? null;
      if (!profileSlug) {
        profileSlug = buildProfileSlug(
          (existingUser as any)?.firstName ?? 'user',
          (existingUser as any)?.lastName ?? 'profile',
        );
        try {
          // Use raw MongoDB driver to bypass Mongoose schema/index interference
          const db = (mongoose as any).connection.db;
          let upRes = await db.collection('users').updateOne({ _id: userId }, { $set: { profileSlug } });
          if (upRes.modifiedCount === 0) {
            console.warn('[Profile AI] profileSlug NOT saved (string _id) for userId:', userId);
            // Fallback: try ObjectId format for legacy accounts
            try {
              const { ObjectId } = await import('mongodb');
              upRes = await db.collection('users').updateOne({ _id: new ObjectId(userId) }, { $set: { profileSlug } });
              if (upRes.modifiedCount > 0) console.log('[Profile AI] profileSlug saved via ObjectId fallback');
            } catch { /* not a valid ObjectId, skip */ }
          }
        } catch (slugErr) {
          console.error('[Profile AI] profileSlug save error:', slugErr);
        }
      }

      // ── Reformulation IA du contenu CV ────────────────────────────────────
      console.log('[Profile AI] generate_cv — reformulation IA du contenu...');
      let enrichedProfile = profile as any;
      try {
        enrichedProfile = await reformulateCvContent(profile as any, lang as 'fr' | 'en');
        console.log('[Profile AI] generate_cv — reformulation OK');
      } catch (refErr) {
        console.warn('[Profile AI] generate_cv — reformulation échouée, utilisation du profil brut:', refErr instanceof Error ? refErr.message : refErr);
        // Fallback silencieux : le PDF sera généré avec les données d'origine
      }

      // ── Génération PDF ─────────────────────────────────────────────────────
      let pdfBuffer: Buffer;
      try {
        pdfBuffer = await generateCvPdfBuffer({ ...enrichedProfile, profileSlug }, lang as 'fr' | 'en');
      } catch (pdfErr) {
        console.error('[Profile AI] generate_cv — PDF error:', pdfErr);
        return res.status(500).json({ error: 'Erreur lors de la génération du PDF.' });
      }

      // ── Upload Supabase Storage (bucket privé, path fixe → upsert) ─────────
      const storagePath = `cv-${userId}.pdf`;
      let cvUrl: string;
      try {
        cvUrl = await uploadCvAndGetSignedUrl(pdfBuffer, storagePath);
      } catch (uploadErr) {
        console.error('[Profile AI] generate_cv — Supabase upload error:', uploadErr);
        return res.status(502).json({ error: 'Erreur lors de l\'upload du CV vers le stockage.' });
      }

      // ── Mise à jour du profil ───────────────────────────────────────────────
      const generatedAt = new Date();
      try {
        await collections.users.findOneAndUpdate(
          { _id: userId },
          {
            $set: {
              cvUrl,
              cvStoragePath: storagePath,
              cvGeneratedAt: generatedAt,
              cvDailyCount: dailyCount + 1,
              cvDailyResetDate: today,
              updatedAt: generatedAt,
            },
          }
        );
      } catch (dbErr) {
        console.error('[Profile AI] generate_cv — DB update error:', dbErr);
      }

      return res.json({ url: cvUrl, generatedAt });
    }

    // ─── score_match ──────────────────────────────────────────────────────────
    if (action === 'score_match') {
      const systemPrompt = `Tu es un expert en matching candidat/opportunité.
Analyse la correspondance entre le profil et l'opportunité fournis, et retourne UNIQUEMENT un JSON valide :
{
  "score": 0,
  "reasons": ["raison 1", "raison 2"],
  "missing": ["compétence ou critère manquant 1"]
}
- score : entier entre 0 et 100.
- reasons : 2-4 points forts de la correspondance.
- missing : 1-3 éléments manquants ou axes à améliorer.
Retourne UNIQUEMENT le JSON, rien d'autre.`;

      const result = await callWithFallback(
        [{ role: 'user', content: JSON.stringify({ profile, opportunity }) }],
        systemPrompt,
        req.user?.id,
        512
      );

      let parsed: any;
      try {
        parsed = extractJson(result.content);
      } catch {
        return res.status(502).json({ error: 'Réponse IA invalide.' });
      }

      return res.json(parsed);
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Internal server error';
    console.error('[Profile AI] Error:', msg);
    if (
      msg.includes('indisponible') ||
      msg.includes('timeout') ||
      msg.includes('failed') ||
      msg.includes('not initialized')
    ) {
      return res.status(502).json({ error: msg });
    }
    return res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as profileAiRoutes };
