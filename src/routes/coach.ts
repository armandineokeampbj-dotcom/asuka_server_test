import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { generateCoachResponse, streamCoachResponse } from '../services/genai-service';
import { checkUserQuota, incrementUserQuota, getUserQuotaStatus } from '../services/quota-service';
import { getCollections } from '../db';

const router = Router();

function midnight(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(0, 0, 0, 0);
  return d;
}

function buildProfileContext(user: any, education: any[], experiences: any[], skills: any[], certifications: any[], lang: string): string {
  const name = user.preferred_name || user.full_name || [user.firstName, user.lastName].filter(Boolean).join(' ') || 'N/A';
  const location = [user.city, user.residence_country || user.country].filter(Boolean).join(', ') || 'Not provided';
  const level = Math.floor((user.xp ?? 0) / 500) + 1;

  const eduLines = education.length === 0
    ? 'None listed.'
    : education.map((e: any) =>
        `- ${[e.degree, e.field].filter(Boolean).join(' ')} — ${e.school || e.institution || ''} (${e.country || ''}) : ${e.startDate ? new Date(e.startDate).getFullYear() : '?'} → ${e.currentlyStudying ? 'ongoing' : (e.endDate ? new Date(e.endDate).getFullYear() : '?')}${e.description ? ' | ' + e.description : ''}`
      ).join('\n');

  const expLines = experiences.length === 0
    ? 'None listed.'
    : experiences.map((e: any) => {
        const role = e.role || e.title || 'N/A';
        const org = e.organization || e.company || '';
        const isCurrent = e.isCurrent || e.is_current || e.currentlyWorking || false;
        const end = isCurrent ? 'present' : (e.endDate || e.end_date ? new Date(e.endDate || e.end_date).getFullYear() : '?');
        return `- ${role}${org ? ' @ ' + org : ''} (${e.kind || e.type || 'job'}) : ${e.startDate ? new Date(e.startDate).getFullYear() : '?'} → ${end}${e.impact ? ' | Impact: ' + e.impact : ''}${e.description ? '\n  ' + e.description : ''}`;
      }).join('\n');

  const skillsByCategory = skills.reduce((acc: Record<string, string[]>, s: any) => {
    const cat = s.category || 'General';
    (acc[cat] = acc[cat] || []).push(`${s.name}${s.level ? ' (lvl ' + s.level + ')' : ''}`);
    return acc;
  }, {});
  const skillLines = skills.length === 0
    ? 'None listed.'
    : Object.entries(skillsByCategory).map(([cat, names]) => `${cat}: ${(names as string[]).join(', ')}`).join('\n');

  const certLines = certifications.length === 0
    ? 'None.'
    : certifications.map((c: any) =>
        `- ${c.title || c.name}${c.issuer ? ' — ' + c.issuer : ''} (${c.issueDate || c.issue_date ? new Date(c.issueDate || c.issue_date).getFullYear() : '?'})`
      ).join('\n');

  const socialLinks = user.social_links ?? {};
  const links = [
    socialLinks.linkedin  && `LinkedIn: ${socialLinks.linkedin}`,
    socialLinks.github    && `GitHub: ${socialLinks.github}`,
    socialLinks.website   && `Website: ${socialLinks.website}`,
    user.video_intro_url  && `Video intro: ${user.video_intro_url}`,
  ].filter(Boolean).join(' | ');

  return `=== USER PROFILE ===
Name: ${name}
Location: ${location}
Open to relocation: ${user.willing_to_relocate ? 'yes' : 'no'} | Remote available: ${user.remote_available ? 'yes' : 'no'}
Bio: ${user.bio || 'Not provided'}
Dream career: ${user.dream_career || 'Not provided'}
Future vision: ${user.future_vision || 'Not provided'}
Industries of interest: ${(user.industries || []).join(', ') || 'Not provided'}
Causes & values: ${(user.causes || []).join(', ') || 'Not provided'}
Languages spoken: ${(user.languages_spoken || []).join(', ') || 'Not provided'}
Identity labels: ${(user.identity_labels || []).join(', ') || 'Not provided'}
XP: ${user.xp ?? 0} (Level ${level})${links ? '\nLinks: ' + links : ''}

=== EDUCATION ===
${eduLines}

=== EXPERIENCE ===
${expLines}

=== SKILLS ===
${skillLines}

=== CERTIFICATIONS ===
${certLines}`.trim();
}

function buildOppContext(opportunities: any[], lang: string): string {
  if (opportunities.length === 0) {
    return '=== AVAILABLE OPPORTUNITIES ===\nNone available at the moment.';
  }
  const lines = opportunities.map((o: any) => {
    const title = (lang === 'fr' ? o.title_fr : o.title_en) || o.title_fr || o.title_en || o.title || '';
    const org = o.org_name || o.organization || '';
    const deadline = o.deadline ? ' (deadline: ' + new Date(o.deadline).toLocaleDateString('en-GB') + ')' : '';
    const tags = o.tags?.length ? ' [' + o.tags.join(', ') + ']' : '';
    return `- [${(o.type || 'OPPORTUNITY').toUpperCase()}] ${title} — ${org}${o.location ? ', ' + o.location : ''}${deadline}${tags}`;
  }).join('\n');
  return `=== AVAILABLE OPPORTUNITIES ON THE PLATFORM ===\n${lines}`;
}

/**
 * POST /coach
 */
router.post('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { messages, lang, language } = req.body as {
      messages: Array<{ role: string; content: string }>;
      lang?: string;
      language?: string;
    };
    const detectedLang = language || lang || 'fr';

    if (!messages || messages.length === 0) {
      return res.status(400).json({ error: 'Messages array is required and cannot be empty' });
    }

    const userEmail = req.user?.email;
    if (!userEmail) {
      return res.status(401).json({ error: 'User email not found in token' });
    }

    const quotaCheck = await checkUserQuota(userEmail);

    if (!quotaCheck.allowed) {
      console.warn('⚠️ User quota exceeded', { email: userEmail, limit: quotaCheck.limit });
      return res.status(403).json({
        error: detectedLang === 'fr'
          ? `Limite quotidienne atteinte (${quotaCheck.limit} messages/jour). ASUKA COACH sera disponible à partir de minuit.`
          : `Daily limit reached (${quotaCheck.limit} messages/day). ASUKA COACH will be available again at midnight.`,
        quota: quotaCheck,
        resetAt: midnight().toISOString(),
      });
    }

    const lastUserMessage = messages[messages.length - 1]?.content;
    if (!lastUserMessage) {
      return res.status(400).json({ error: 'Last message must be from user with content' });
    }

    const conversationHistory = messages
      .slice(0, -1)
      .map((msg) => ({
        role: (msg.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
        content: msg.content,
      }));

    const collections = await getCollections();
    const user = await collections.users.findOne({ _id: req.user?.id });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const [education, experiences, skills, certifications, opportunities] = await Promise.all([
      collections.education.find({ userId: req.user?.id }).sort({ startDate: -1 }).limit(10).lean(),
      collections.experiences.find({ userId: req.user?.id }).sort({ startDate: -1 }).limit(10).lean(),
      collections.skills.find({ userId: req.user?.id }).lean(),
      collections.certifications.find({ userId: req.user?.id }).lean(),
      collections.opportunities.find({})
        .select({ title_fr: 1, title_en: 1, title: 1, type: 1, org_name: 1, organization: 1, location: 1, deadline: 1, tags: 1 })
        .limit(20).lean(),
    ]);

    const profileContext = buildProfileContext(user as any, education, experiences, skills, certifications, detectedLang);
    const oppContext = buildOppContext(opportunities as any[], detectedLang);

    const coachResponse = await generateCoachResponse(
      lastUserMessage,
      conversationHistory,
      detectedLang,
      user._id,
      profileContext + '\n\n' + oppContext
    );

    await incrementUserQuota(userEmail);
    const updatedQuota = await getUserQuotaStatus(userEmail);

    res.json({ response: coachResponse, quota: updatedQuota });
  } catch (error) {
    console.error('❌ Error in coach route', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    res.status(500).json({ error: 'Unable to generate coach response. Please try again later.' });
  }
});

/**
 * POST /coach/stream
 */
router.post('/stream', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { messages, lang, language } = req.body as {
      messages: Array<{ role: string; content: string }>;
      lang?: string;
      language?: string;
    };
    const detectedLang = language || lang || 'fr';

    if (!messages || messages.length === 0) {
      return res.status(400).json({ error: 'Messages array is required and cannot be empty' });
    }

    const userEmail = req.user?.email;
    if (!userEmail) {
      return res.status(401).json({ error: 'User email not found in token' });
    }

    const quotaCheck = await checkUserQuota(userEmail);

    if (!quotaCheck.allowed) {
      console.warn('⚠️ User quota exceeded for stream', { email: userEmail, limit: quotaCheck.limit });
      return res.status(403).json({
        error: detectedLang === 'fr'
          ? `Limite quotidienne atteinte (${quotaCheck.limit} messages/jour). ASUKA COACH sera disponible à partir de minuit.`
          : `Daily limit reached (${quotaCheck.limit} messages/day). ASUKA COACH will be available again at midnight.`,
        quota: quotaCheck,
        resetAt: midnight().toISOString(),
      });
    }

    const lastUserMessage = messages[messages.length - 1]?.content;
    if (!lastUserMessage) {
      return res.status(400).json({ error: 'Last message must be from user with content' });
    }

    const conversationHistory = messages
      .slice(0, -1)
      .map((msg) => ({
        role: (msg.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
        content: msg.content,
      }));

    const collections = await getCollections();
    const user = await collections.users.findOne({ _id: req.user?.id });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const [education, experiences, skills, certifications, opportunities] = await Promise.all([
      collections.education.find({ userId: req.user?.id }).sort({ startDate: -1 }).limit(10).lean(),
      collections.experiences.find({ userId: req.user?.id }).sort({ startDate: -1 }).limit(10).lean(),
      collections.skills.find({ userId: req.user?.id }).lean(),
      collections.certifications.find({ userId: req.user?.id }).lean(),
      collections.opportunities.find({})
        .select({ title_fr: 1, title_en: 1, title: 1, type: 1, org_name: 1, organization: 1, location: 1, deadline: 1, tags: 1 })
        .limit(20).lean(),
    ]);

    const profileContext = buildProfileContext(user as any, education, experiences, skills, certifications, detectedLang);
    const oppContext = buildOppContext(opportunities as any[], detectedLang);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('Access-Control-Allow-Origin', '*');

    res.write('data: {"status": "connected"}\n\n');

    await incrementUserQuota(userEmail);

    try {
      let fullResponse = '';

      for await (const chunk of streamCoachResponse(
        lastUserMessage,
        conversationHistory,
        detectedLang,
        user._id,
        profileContext + '\n\n' + oppContext
      )) {
        fullResponse += chunk;
        res.write(`data: ${JSON.stringify({ content: chunk, type: 'stream' })}\n\n`);
      }

      const updatedQuota = await getUserQuotaStatus(userEmail);
      res.write(`data: ${JSON.stringify({ status: 'complete', quota: updatedQuota })}\n\n`);

    } catch (streamError: any) {
      const msg = streamError?.message || '';
      console.error('❌ Error during coach stream', { error: msg });

      if (msg === 'QUOTA_EXCEEDED') {
        res.write(`data: ${JSON.stringify({
          status: 'error',
          error: detectedLang === 'fr'
            ? '⚠️ Limite de quota IA atteinte. Groq et Gemini sont tous les deux indisponibles. Réessaie dans quelques heures.'
            : '⚠️ AI quota limit reached. Both Groq and Gemini are unavailable. Please retry in a few hours.',
          errorCode: 'QUOTA_EXCEEDED',
        })}\n\n`);
      } else if (msg === 'MODEL_NOT_FOUND') {
        res.write(`data: ${JSON.stringify({
          status: 'error',
          error: detectedLang === 'fr'
            ? 'Configuration IA incorrecte. L\'équipe technique a été notifiée.'
            : 'AI configuration error. The technical team has been notified.',
          errorCode: 'MODEL_NOT_FOUND',
        })}\n\n`);
      } else {
        res.write(`data: ${JSON.stringify({ status: 'error', error: msg || 'Stream error occurred' })}\n\n`);
      }
    }

    res.end();
  } catch (error) {
    console.error('❌ Error in coach stream route', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    if (!res.headersSent) {
      res.status(500).json({ error: 'Unable to stream coach response. Please try again later.' });
    } else {
      res.write(`data: ${JSON.stringify({ status: 'error', error: 'Unexpected error occurred' })}\n\n`);
      res.end();
    }
  }
});

/**
 * GET /coach/quota
 */
router.get('/quota', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const userEmail = req.user?.email;
    if (!userEmail) {
      return res.status(401).json({ error: 'User email not found in token' });
    }

    const quotaStatus = await getUserQuotaStatus(userEmail);
    res.json({ quota: quotaStatus });
  } catch (error) {
    console.error('❌ Error getting quota status', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    res.status(500).json({ error: 'Unable to retrieve quota status' });
  }
});

export { router as coachRoutes };
