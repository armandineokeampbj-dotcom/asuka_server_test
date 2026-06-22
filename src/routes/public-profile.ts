import { Router, Request, Response } from 'express';
import mongoose from 'mongoose';
import {
  EducationModel,
  CertificationModel,
  ExperienceModel,
  SkillModel,
  PortfolioModel,
} from '../db';
import { getCollections } from '../db';
import { getDegreeLabelByLang } from '../utils/degree-labels';
import { resolveCountryDisplay } from '../data/west-africa-data';

export const publicProfileRoutes = Router();

publicProfileRoutes.get('/:slug', async (req: Request, res: Response) => {
  try {
    await getCollections(); // ensure DB connected
    const slug = req.params.slug;

    // Bypass Mongoose model entirely — use raw MongoDB driver to avoid index/strict mode issues
    const db = mongoose.connection.db;
    const user = await db.collection('users').findOne({ profileSlug: slug });

    if (!user) {
      console.warn('[public-profile] slug not found in DB:', slug);
      // Debug: log a sample to help diagnose
      const sample = await db.collection('users').findOne({ profileSlug: { $exists: true, $ne: null } });
      console.warn('[public-profile] sample slug in DB:', sample?.profileSlug ?? '(none)');
      return res.status(404).json({ error: 'not_found' });
    }
    if (user.visibility === 'private') {
      return res.status(403).json({ error: 'private' });
    }

    const lang = (user.language === 'fr' ? 'fr' : 'en') as 'fr' | 'en';

    const [education, certifications, experiences, skills, portfolio] = await Promise.all([
      EducationModel.find({ userId: user._id }).sort({ startDate: -1 }).lean(),
      CertificationModel.find({ userId: user._id }).sort({ issueDate: -1 }).lean(),
      ExperienceModel.find({ userId: user._id }).sort({ startDate: -1 }).lean(),
      SkillModel.find({ userId: user._id }).sort({ level: -1 }).lean(),
      PortfolioModel.find({ userId: user._id }).lean(),
    ]);

    res.json({
      firstName: user.firstName,
      lastName: user.lastName,
      preferred_name: user.preferred_name ?? null,
      avatarUrl: user.avatarUrl ?? null,
      bio: user.bio ?? '',
      email: user.visibility === 'public' ? user.email : null,
      phone: user.visibility === 'public' ? (user.phone ?? null) : null,
      dream_career: user.dream_career ?? null,
      current_status: user.current_status ?? null,
      city: user.city ?? null,
      country: resolveCountryDisplay(user.residence_country || user.country),
      nationality: resolveCountryDisplay(user.nationality),
      languages_spoken: user.languages_spoken ?? [],
      identity_labels: user.identity_labels ?? [],
      industries: user.industries ?? [],
      causes: user.causes ?? [],
      goals: user.goals ?? [],
      interests: user.interests ?? [],
      future_vision: user.future_vision ?? null,
      willing_to_relocate: user.willing_to_relocate ?? false,
      remote_available: user.remote_available ?? true,
      social_links: {
        linkedin: (user.social_links as any)?.linkedin || null,
        github:   (user.social_links as any)?.github   || null,
        behance:  (user.social_links as any)?.behance  || null,
        website:  (user.social_links as any)?.website  || null,
      },
      skills: skills.map((s) => ({ name: s.name, level: s.level, category: s.category })),
      education: education.map((e) => ({
        degree: getDegreeLabelByLang((e as any).degree ?? '', lang),
        field: (e as any).field ?? '',
        school: (e as any).school ?? '',
        country: (e as any).country ?? null,
        startDate: (e as any).startDate ?? null,
        endDate: (e as any).endDate ?? null,
        currentlyStudying: (e as any).currentlyStudying ?? false,
      })),
      certifications: certifications.map((c) => ({
        title: (c as any).title,
        issuer: (c as any).issuer,
        issueDate: (c as any).issueDate,
      })),
      experiences: experiences.map((x) => ({
        title: (x as any).title,
        company: (x as any).company,
        location: (x as any).location ?? '',
        startDate: (x as any).startDate,
        endDate: (x as any).endDate ?? null,
        currentlyWorking: (x as any).currentlyWorking ?? false,
        description: (x as any).description ?? '',
      })),
      portfolio: portfolio.map((p) => ({
        title: (p as any).title,
        description: (p as any).description ?? '',
        url: (p as any).url ?? '',
        tags: (p as any).tags ?? [],
      })),
    });
  } catch (err) {
    console.error('[public-profile]', err);
    res.status(500).json({ error: 'server_error' });
  }
});
