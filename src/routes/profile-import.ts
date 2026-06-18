// @ts-nocheck
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { callWithFallback } from '../services/coach-ai/multi-llm';
import { getCollections } from '../db';
import multer from 'multer';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const router = Router();

// ─── JSON extractor (same as profile-ai) ─────────────────────────────────────
function extractJson(text: string): any {
  const t = text.trim();
  try { return JSON.parse(t); } catch {}
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) return JSON.parse(fenced[1].trim());
  const block = t.match(/\{[\s\S]*\}/);
  if (block) return JSON.parse(block[0]);
  throw new Error('No JSON found');
}

// ─── Text extractor ───────────────────────────────────────────────────────────
async function extractText(
  buffer: Buffer,
  contentType: string,
  filename?: string
): Promise<string> {
  const mime = contentType.toLowerCase();
  const ext = (filename ?? '').split('.').pop()?.toLowerCase() ?? '';

  const isPdf = mime === 'application/pdf' || ext === 'pdf';
  const isDocx =
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/msword' ||
    ext === 'docx' ||
    ext === 'doc';
  const isTxt = mime === 'text/plain' || mime.startsWith('text/') || ext === 'txt';

  if (isTxt) return buffer.toString('utf-8');

  if (isPdf) {
    const { PDFParse } = await import('pdf-parse');
    const parser = new (PDFParse as any)({ data: buffer });
    const result = await parser.getText();
    await parser.destroy();
    return result.text;
  }

  if (isDocx) {
    const mammoth = await import('mammoth');
    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  }

  throw new Error(`Unsupported file type: ${contentType}`);
}

// ─── System prompt for AI extraction ─────────────────────────────────────────
const SYSTEM_PROMPT = `Tu es un expert en extraction d'informations de CV et profils professionnels.
À partir du texte brut fourni, extrais UNIQUEMENT les informations présentes et retourne un JSON structuré.
Ne jamais inventer de données. Si une information est absente, utilise null.
Les dates au format YYYY-MM-DD ou null si inconnues (ne pas inventer d'année).
Le niveau des compétences (level) : 1=débutant, 2=intermédiaire, 3=avancé, 4=expert — estime selon le contexte.
Réponds UNIQUEMENT avec le JSON valide, sans markdown, sans texte autour.
Structure exacte :
{
  "personal": {
    "preferred_name": null,
    "bio": null,
    "phone": null,
    "city": null,
    "country": null,
    "languages_spoken": []
  },
  "education": [
    { "institution": "", "degree": "", "field": "", "country": null, "startDate": null, "endDate": null, "currentlyStudying": false, "description": null }
  ],
  "experiences": [
    { "role": "", "organization": null, "kind": "job", "startDate": null, "endDate": null, "isCurrent": false, "description": null, "impact": null }
  ],
  "skills": [
    { "name": "", "category": "technical", "level": 2 }
  ],
  "certifications": [
    { "name": "", "issuer": null, "issueDate": null, "credentialUrl": null }
  ],
  "portfolio": [
    { "title": "", "kind": "project", "url": null, "description": null }
  ],
  "aspirations": {
    "dream_career": null,
    "industries": [],
    "causes": []
  }
}`;

// ─── POST / ──────────────────────────────────────────────────────────────────
router.post('/', authenticate, upload.single('file'), async (req: AuthRequest, res: Response) => {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ error: 'Non authentifié' });

  const { text, lang = 'fr' } = req.body;

  try {
    // ── 0. Rate limit check ───────────────────────────────────────────────────
    const collections = await getCollections();
    const existingUser = await collections.users.findOne({ _id: userId }).lean() as any;
    if (!existingUser) return res.status(404).json({ error: 'Utilisateur introuvable' });

    if (existingUser.lastProfileImportAt) {
      const daysSince =
        (Date.now() - new Date(existingUser.lastProfileImportAt).getTime()) /
        (1000 * 60 * 60 * 24);
      if (daysSince < 30) {
        const nextAvailableDate = new Date(
          new Date(existingUser.lastProfileImportAt).getTime() + 30 * 24 * 60 * 60 * 1000
        );
        return res.status(429).json({
          error: 'rate_limited',
          message:
            lang === 'fr'
              ? 'Tu as déjà utilisé le remplissage automatique ce mois-ci.'
              : 'You already used auto-fill this month.',
          nextAvailableAt: nextAvailableDate,
        });
      }
    }

    // ── 1. Get source text ────────────────────────────────────────────────────
    let sourceText = '';

    if (req.file) {
      try {
        sourceText = await extractText(req.file.buffer, req.file.mimetype, req.file.originalname);
      } catch (e: any) {
        return res.status(400).json({ error: `Impossible d'extraire le texte : ${e.message}` });
      }
    } else if (text && typeof text === 'string') {
      sourceText = text.trim();
    }

    if (!sourceText || sourceText.length < 30) {
      return res.status(400).json({ error: 'Document illisible ou vide (moins de 30 caractères extraits).' });
    }

    // ── 2. AI extraction ──────────────────────────────────────────────────────
    const userMsg = `Voici le texte à analyser :\n\n${sourceText.slice(0, 12000)}`;
    let aiResult: any;
    try {
      const result = await callWithFallback(
        [{ role: 'user', content: userMsg }],
        SYSTEM_PROMPT,
        userId,
        3000
      );
      aiResult = extractJson(result.content);
    } catch (e: any) {
      console.error('[profile-import] AI error:', e.message);
      return res.status(502).json({ error: `IA indisponible ou réponse invalide : ${e.message}` });
    }

    // ── 3. Apply to profile ───────────────────────────────────────────────────
    const summary = {
      personal_fields_updated: [] as string[],
      education_added: 0,
      experiences_added: 0,
      skills_added: 0,
      certifications_added: 0,
      portfolio_added: 0,
      aspirations_updated: false,
    };

    // ── Personal fields ────────────────────────────────────────────────────────
    const personalPatch: Record<string, any> = {};
    const personal = aiResult.personal ?? {};

    const pMap: [string, string][] = [
      ['preferred_name', 'preferred_name'],
      ['bio', 'bio'],
      ['phone', 'phone'],
      ['city', 'city'],
      ['country', 'residence_country'],
    ];

    for (const [aiKey, dbKey] of pMap) {
      const aiVal = personal[aiKey];
      if (aiVal && typeof aiVal === 'string' && aiVal.trim()) {
        const existing = existingUser[dbKey];
        if (!existing || (typeof existing === 'string' && !existing.trim())) {
          personalPatch[dbKey] = aiVal.trim();
          summary.personal_fields_updated.push(dbKey);
        }
      }
    }

    if (
      Array.isArray(personal.languages_spoken) &&
      personal.languages_spoken.length > 0
    ) {
      const existing: string[] = existingUser.languages_spoken ?? [];
      if (existing.length === 0) {
        personalPatch.languages_spoken = personal.languages_spoken.filter(
          (l: any) => typeof l === 'string' && l.trim()
        );
        if (personalPatch.languages_spoken.length > 0) {
          summary.personal_fields_updated.push('languages_spoken');
        } else {
          delete personalPatch.languages_spoken;
        }
      }
    }

    if (Object.keys(personalPatch).length > 0) {
      personalPatch.updatedAt = new Date();
      await collections.users.updateOne({ _id: userId }, { $set: personalPatch });
    }

    // ── Education ──────────────────────────────────────────────────────────────
    const eduList: any[] = Array.isArray(aiResult.education) ? aiResult.education : [];
    for (const edu of eduList) {
      const school = (edu.institution || '').trim();
      const degree = (edu.degree || '').trim();
      const field  = (edu.field  || degree || '').trim();
      if (!school || !degree) continue;

      const exists = await collections.education.findOne({
        userId,
        school: { $regex: new RegExp(`^${school}$`, 'i') },
        degree: { $regex: new RegExp(`^${degree}$`, 'i') },
      });
      if (exists) continue;

      await collections.education.create({
        userId,
        school,
        degree,
        field,
        country:          edu.country   ?? null,
        startDate:        edu.startDate ? new Date(edu.startDate) : new Date('2020-01-01'),
        endDate:          edu.endDate   ? new Date(edu.endDate)   : null,
        currentlyStudying: !!edu.currentlyStudying,
        description:      edu.description ?? '',
      });
      summary.education_added++;
    }

    // ── Experiences ────────────────────────────────────────────────────────────
    const expList: any[] = Array.isArray(aiResult.experiences) ? aiResult.experiences : [];
    for (const exp of expList) {
      const title   = (exp.role || '').trim();
      const company = (exp.organization || '').trim() || 'N/A';
      if (!title) continue;

      const exists = await collections.experiences.findOne({
        userId,
        title:   { $regex: new RegExp(`^${title}$`, 'i') },
        company: { $regex: new RegExp(`^${company}$`, 'i') },
      });
      if (exists) continue;

      await collections.experiences.create({
        userId,
        title,
        company,
        kind:            exp.kind ?? 'job',
        startDate:       exp.startDate ? new Date(exp.startDate) : new Date('2020-01-01'),
        endDate:         exp.endDate   ? new Date(exp.endDate)   : null,
        currentlyWorking: !!exp.isCurrent,
        description:     exp.description ?? '',
        impact:          exp.impact      ?? '',
        location:        '',
      });
      summary.experiences_added++;
    }

    // ── Skills ─────────────────────────────────────────────────────────────────
    const skillList: any[] = Array.isArray(aiResult.skills) ? aiResult.skills : [];
    for (const sk of skillList) {
      const name = (sk.name || '').trim();
      if (!name) continue;

      const exists = await collections.skills.findOne({
        userId,
        name: { $regex: new RegExp(`^${name}$`, 'i') },
      });
      if (exists) continue;

      await collections.skills.create({
        userId,
        name,
        category:     sk.category    ?? 'technical',
        level:        Math.min(Math.max(Number(sk.level) || 2, 1), 4),
        endorsements: 0,
      });
      summary.skills_added++;
    }

    // ── Certifications ─────────────────────────────────────────────────────────
    const certList: any[] = Array.isArray(aiResult.certifications) ? aiResult.certifications : [];
    for (const cert of certList) {
      const title  = (cert.name || '').trim();
      const issuer = (cert.issuer || '').trim() || 'N/A';
      if (!title) continue;

      const exists = await collections.certifications.findOne({
        userId,
        title:  { $regex: new RegExp(`^${title}$`, 'i') },
      });
      if (exists) continue;

      await collections.certifications.create({
        userId,
        title,
        issuer,
        issueDate:   cert.issueDate ? new Date(cert.issueDate) : new Date(),
        url:         cert.credentialUrl ?? '',
        credentialId: '',
      });
      summary.certifications_added++;
    }

    // ── Portfolio ─────────────────────────────────────────────────────────────
    const portList: any[] = Array.isArray(aiResult.portfolio) ? aiResult.portfolio : [];
    for (const item of portList) {
      const title = (item.title || '').trim();
      if (!title) continue;

      const exists = await collections.portfolio.findOne({
        userId,
        title: { $regex: new RegExp(`^${title}$`, 'i') },
      });
      if (exists) continue;

      await collections.portfolio.create({
        userId,
        title,
        description: item.description ?? '',
        url:         item.url         ?? '',
        imageUrl:    '',
        tags:        [],
        kind:        item.kind ?? 'project',
      });
      summary.portfolio_added++;
    }

    // ── Aspirations ────────────────────────────────────────────────────────────
    const aspirations = aiResult.aspirations ?? {};
    const aspirPatch: Record<string, any> = {};

    if (aspirations.dream_career && !existingUser.dream_career) {
      aspirPatch.dream_career = aspirations.dream_career;
      summary.aspirations_updated = true;
    }
    if (
      Array.isArray(aspirations.industries) &&
      aspirations.industries.length > 0 &&
      !(existingUser.industries?.length)
    ) {
      aspirPatch.industries = aspirations.industries;
      summary.aspirations_updated = true;
    }
    if (
      Array.isArray(aspirations.causes) &&
      aspirations.causes.length > 0 &&
      !(existingUser.causes?.length)
    ) {
      aspirPatch.causes = aspirations.causes;
      summary.aspirations_updated = true;
    }

    if (Object.keys(aspirPatch).length > 0) {
      await collections.users.updateOne({ _id: userId }, { $set: aspirPatch });
    }

    // ── 4. XP ─────────────────────────────────────────────────────────────────
    const XP_AMOUNT = 50;
    try {
      const userNow = await collections.users.findOne({ _id: userId }).lean() as any;
      const newXp    = (userNow?.xp ?? 0) + XP_AMOUNT;
      const newLevel = Math.max(1, Math.floor(newXp / 500) + 1);
      await Promise.all([
        collections.users.updateOne(
          { _id: userId },
          { $set: { xp: newXp, level: newLevel, lastProfileImportAt: new Date(), updatedAt: new Date() } }
        ),
        collections.xpEvents.create({
          userId,
          type:      'profile_auto_import',
          amount:    XP_AMOUNT,
          label:     lang === 'fr' ? 'Profil complété automatiquement' : 'Profile auto-completed',
          metadata:  { summary },
          createdAt: new Date(),
        }),
      ]);
    } catch (xpErr) {
      console.error('[profile-import] XP error (non-fatal):', xpErr);
    }

    return res.json({ summary });
  } catch (err: any) {
    console.error('[profile-import] Unexpected error:', err);
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: lang === 'fr' ? 'Fichier trop volumineux. Maximum 5 Mo.' : 'File too large. Maximum 5 MB.' });
    }
    return res.status(500).json({ error: err.message ?? 'Erreur interne' });
  }
});

export { router as profileImportRoutes };
