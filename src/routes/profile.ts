import { Router, Response } from "express";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { refreshSignedUrl } from "../services/supabase-storage-service";
import { body, validationResult } from "express-validator";
import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { WEST_AFRICA_COUNTRIES, WEST_AFRICA_CITIES, AFRICAN_LANGUAGES, getCitiesByCountry, resolveCountryDisplay } from "../data/west-africa-data";

const router = Router();

// Dossier de stockage des fichiers (CV manuel uniquement — avatar → Cloudinary)
const uploadDir = path.join(process.cwd(), "uploads", "profiles");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// memoryStorage unique : req.file.buffer disponible pour tous les handlers
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 Mo max
});

// ============================================================================
// GET /api/profile/:userId - Get consolidated profile (all sections)
// ============================================================================
router.get("/:userId", authenticate, async (req: AuthRequest, res: Response) => {
  const { userId } = req.params;

  try {
    const collections = await getCollections();

    // Get all profile data in parallel
    const [user, education, certifications, experiences, skills, portfolio, badges, xpEvents] = await Promise.all([
      collections.users.findOne({ _id: userId }).lean(),
      collections.education.find({ userId }).sort({ startDate: -1 }).lean(),
      collections.certifications.find({ userId }).sort({ issueDate: -1 }).lean(),
      collections.experiences.find({ userId }).sort({ startDate: -1 }).lean(),
      collections.skills.find({ userId }).sort({ category: 1 }).lean(),
      collections.portfolio.find({ userId }).sort({ createdAt: -1 }).lean(),
      collections.badges.find({ userId }).sort({ awardedAt: -1 }).lean(),
      collections.xpEvents.find({ userId }).sort({ createdAt: -1 }).limit(30).lean(),
    ]);

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    // ── Refresh signed URL if approaching expiry (after 6 days of 7-day TTL) ─
    let activeCvUrl: string | null = user.cvUrl || null;
    if (user.cvStoragePath) {
      const SIX_DAYS_MS = 6 * 24 * 60 * 60 * 1000;
      const lastSigned = user.cvGeneratedAt ? new Date(user.cvGeneratedAt).getTime() : 0;
      if (Date.now() - lastSigned > SIX_DAYS_MS) {
        try {
          activeCvUrl = await refreshSignedUrl(user.cvStoragePath);
          await collections.users.findOneAndUpdate(
            { _id: userId },
            { $set: { cvUrl: activeCvUrl, cvGeneratedAt: new Date() } }
          );
        } catch (refreshErr) {
          console.error('[Profile] GET — signed URL refresh failed:', refreshErr);
          // Non-fatal: keep existing URL in response
        }
      }
    }

    res.json({
      profile: {
        id: user._id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        phone: user.phone,
        location: user.location,
        language: user.language,
        bio: user.bio || "",
        industries: user.industries || [],
        causes: user.causes || [],
        social_links: user.social_links || {},
        video_intro_url: user.video_intro_url || null,
        visibility: user.visibility || 'public',
        avatarUrl: user.avatarUrl || null,
        cvUrl: activeCvUrl,
        cvGeneratedAt: user.cvGeneratedAt || null,
        xp: user.xp,
        level: user.level,
        streakDays: user.streak_days,
        scores: user.scores,
        profileCompletion: user.profileCompletion || 0,
        interests: user.interests || [],
        identityLabels: user.identity_labels || [],
        goals: user.goals || [],
        isVerified: user.isVerified,
        isEmailVerified: user.isEmailVerified,
        onboarded: user.onboarded,
        // New personal info fields
        preferred_name: user.preferred_name || null,
        gender: user.gender || null,
        date_of_birth: user.date_of_birth || null,
        nationality: resolveCountryDisplay(user.nationality),
        residence_country: resolveCountryDisplay(user.residence_country || user.country),
        city: user.city || null,
        languages_spoken: user.languages_spoken || [],
        preferred_language: user.preferred_language || null,
        willing_to_relocate: user.willing_to_relocate || false,
        remote_available: user.remote_available || true,
        // Computed / alias fields expected by the frontend
        full_name: [user.firstName, user.lastName].filter(Boolean).join(' ') || null,
        streak: user.streak_days || 0,
        identity_labels: user.identity_labels || [],
        dream_career: user.dream_career || null,
        future_vision: user.future_vision || null,
        lastAiInsightsAt: (user as any).lastAiInsightsAt || null,
        lastProfileImportAt: (user as any).lastProfileImportAt || null,
        personality_insights: (user as any).personality_insights || null,
        profileSlug: (user as any).profileSlug ?? null,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      education: (education || []).map((e: any) => ({ ...e, id: String(e._id), institution: e.school })),
      certifications: (certifications || []).map((c: any) => ({ ...c, id: String(c._id), name: c.title, credentialUrl: c.url })),
      experiences: (experiences || []).map((e: any) => ({
        ...e,
        role: e.title,
        organization: e.company,
        isCurrent: e.currentlyWorking,
      })),
      skills: (skills || []).map((s: any) => ({ ...s, id: String(s._id) })),
      portfolio: (portfolio || []).map((p: any) => ({ ...p, id: String(p._id) })),
      badges: badges || [],
      xpEvents: xpEvents || [],
    });
  } catch (error) {
    console.error("Get profile error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ============================================================================
// PATCH /api/profile/:userId - Update profile
// ============================================================================
router.patch(
  "/:userId",
  authenticate,
  [
    body("firstName").optional().isString().trim().isLength({ min: 1, max: 50 }),
    body("lastName").optional().isString().trim().isLength({ min: 1, max: 50 }),
    body("full_name").optional().isString().trim().isLength({ min: 2 }),
    body("bio").optional().isString().isLength({ max: 1000 }),
    body("language").optional().isIn(['fr', 'en']),
    body("interests").optional().isArray(),
    body("goals").optional().isArray(),
    body("skills").optional().isArray(),
    body("industries").optional().isArray(),
    body("causes").optional().isArray(),
    body("social_links").optional().isObject(),
    body("video_intro_url").optional().isString().trim().isLength({ max: 255 }),
    body("visibility").optional().isIn(['public', 'recruiters', 'private']),
    body("identity_labels").optional().isArray(),
    body("identityLabels").optional().isArray(),
    body("scores").optional().isObject(),
    body("onboarded").optional().isBoolean(),
    // New personal info fields
    body("preferred_name").optional().isString().trim().isLength({ min: 1, max: 100 }),
    body("gender").optional().isIn(['male', 'female']),
    body("date_of_birth").optional().isISO8601(),
    body("nationality").optional().isString().trim().isLength({ min: 1, max: 100 }),
    body("residence_country").optional().isString().trim().isLength({ min: 1, max: 100 }),
    body("city").optional().isString().trim().isLength({ min: 1, max: 100 }),
    body("languages_spoken").optional().isArray(),
    body("preferred_language").optional().isString().trim().isLength({ min: 1, max: 50 }),
    body("willing_to_relocate").optional().isBoolean(),
    body("remote_available").optional().isBoolean(),
    body("avatarUrl").optional().isString(),
    body("cvUrl").optional().isString(),
    body("dream_career").optional().isString().isLength({ max: 255 }),
    body("future_vision").optional().isString().isLength({ max: 1000 }),
    body("personality_insights").optional().isObject(),
    body("readiness").optional().isObject(),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId } = req.params;
    const {
      firstName,
      lastName,
      full_name,
      bio,
      language,
      interests,
      goals,
      skills,
      identity_labels,
      identityLabels,
      scores,
      onboarded,
      // New personal info fields
      preferred_name,
      gender,
      date_of_birth,
      nationality,
      residence_country,
      city,
      languages_spoken,
      preferred_language,
      willing_to_relocate,
      remote_available,
      industries,
      causes,
      social_links,
      video_intro_url,
      visibility,
      avatarUrl,
      cvUrl,
      dream_career,
      future_vision,
      personality_insights,
      readiness: readinessData,
    } = req.body;

    try {
      const collections = await getCollections();

      const updateData: any = { updatedAt: new Date() };

      // Handle name (either as separate fields or as full_name)
      if (full_name) {
        const [first, ...rest] = full_name.trim().split(' ');
        if (first) updateData.firstName = first;
        if (rest.length > 0) updateData.lastName = rest.join(' ');
      } else {
        if (firstName) updateData.firstName = firstName;
        if (lastName) updateData.lastName = lastName;
      }

      if (bio !== undefined) updateData.bio = bio;
      if (language) updateData.language = language;
      if (interests) updateData.interests = interests;
      if (goals) updateData.goals = goals;
      if (skills) updateData.skills = skills;
      if (industries) updateData.industries = industries;
      if (causes) updateData.causes = causes;
      if (social_links) updateData.social_links = social_links;
      if (video_intro_url !== undefined) updateData.video_intro_url = video_intro_url;
      if (visibility) updateData.visibility = visibility;

      // Handle identityLabels (can be sent as either identity_labels or identityLabels)
      if (identity_labels) {
        updateData.identity_labels = identity_labels;
      } else if (identityLabels) {
        updateData.identity_labels = identityLabels;
      }

      if (scores && typeof scores === 'object') {
        updateData.scores = scores;
      }

      if (onboarded !== undefined) {
        updateData.onboarded = onboarded;
      }

      // Handle new personal info fields
      if (preferred_name !== undefined) updateData.preferred_name = preferred_name;
      if (gender !== undefined) updateData.gender = gender;
      if (date_of_birth !== undefined) updateData.date_of_birth = date_of_birth ? new Date(date_of_birth) : null;
      if (nationality !== undefined) updateData.nationality = nationality;
      if (residence_country !== undefined) updateData.residence_country = residence_country;
      if (city !== undefined) updateData.city = city;
      if (languages_spoken !== undefined) updateData.languages_spoken = languages_spoken;
      if (preferred_language !== undefined) updateData.preferred_language = preferred_language;
      if (willing_to_relocate !== undefined) updateData.willing_to_relocate = willing_to_relocate;
      if (remote_available !== undefined) updateData.remote_available = remote_available;
      if (avatarUrl !== undefined) updateData.avatarUrl = avatarUrl;
      if (cvUrl !== undefined) updateData.cvUrl = cvUrl;
      if (dream_career !== undefined) updateData.dream_career = dream_career;
      if (future_vision !== undefined) updateData.future_vision = future_vision;
      if (personality_insights !== undefined) updateData.personality_insights = personality_insights;
      if (readinessData !== undefined) updateData.readiness = readinessData;

      const updated = await collections.users.findByIdAndUpdate(userId, updateData, {
        new: true,
      });

      if (!updated) {
        return res.status(404).json({ error: "User not found" });
      }

      res.json({
        profile: {
          id: updated._id,
          firstName: updated.firstName,
          lastName: updated.lastName,
          email: updated.email,
          language: updated.language,
          bio: updated.bio || "",
          interests: updated.interests || [],
          goals: updated.goals || [],
          skills: updated.skills || [],
          industries: updated.industries || [],
          causes: updated.causes || [],
          social_links: updated.social_links || {},
          video_intro_url: updated.video_intro_url || null,
          visibility: updated.visibility || 'public',
          identityLabels: updated.identity_labels || [],
          scores: updated.scores || {},
          onboarded: updated.onboarded || false,
          // New personal info fields
          preferred_name: updated.preferred_name || null,
          gender: updated.gender || null,
          date_of_birth: updated.date_of_birth || null,
          nationality: resolveCountryDisplay(updated.nationality),
          residence_country: resolveCountryDisplay(updated.residence_country || updated.country),
          city: updated.city || null,
          languages_spoken: updated.languages_spoken || [],
          preferred_language: updated.preferred_language || null,
          willing_to_relocate: updated.willing_to_relocate || false,
          remote_available: updated.remote_available || true,
          updatedAt: updated.updatedAt,
        },
      });
    } catch (error) {
      console.error("Update profile error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ============================================================================
// POST /api/profile/:userId/avatar - Upload avatar to Cloudinary
// ============================================================================
router.post(
  "/:userId/avatar",
  authenticate,
  upload.single("file"),
  async (req: AuthRequest, res: Response) => {
    const { userId } = req.params;

    if (!req.file) {
      return res.status(400).json({ error: "Aucun fichier fourni" });
    }
    if (!req.file.buffer || req.file.buffer.length === 0) {
      return res.status(400).json({ error: "Fichier vide ou illisible" });
    }
    if (!req.file.mimetype.startsWith("image/")) {
      return res.status(400).json({ error: "Format non supporté. Utilisez JPG, PNG, WEBP ou GIF." });
    }

    // ── Upload Cloudinary ───────────────────────────────────────────────────
    let avatarUrl: string;
    try {
      const { uploadAvatarToCloudinary } = await import("../services/cloudinary-service");
      avatarUrl = await uploadAvatarToCloudinary(req.file.buffer, userId, req.file.mimetype);
    } catch (uploadErr: any) {
      console.error("Avatar Cloudinary upload error:", uploadErr);
      if (uploadErr.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({ error: "Fichier trop lourd. Maximum 5 Mo." });
      }
      return res.status(502).json({ error: "Erreur lors de l'upload de la photo vers Cloudinary. Vérifie les credentials ou réessaie." });
    }

    // ── Mise à jour DB ──────────────────────────────────────────────────────
    try {
      const collections = await getCollections();
      const updated = await collections.users.findByIdAndUpdate(
        userId,
        { avatarUrl, updatedAt: new Date() },
        { new: true }
      );
      if (!updated) {
        return res.status(404).json({ error: "Utilisateur introuvable" });
      }
      res.json({ avatarUrl, message: "Photo de profil mise à jour avec succès" });
    } catch (dbErr) {
      console.error("Avatar DB update error:", dbErr);
      res.status(500).json({ error: "Erreur interne lors de la mise à jour du profil" });
    }
  }
);

// ============================================================================
// POST /api/profile/:userId/cv - Upload CV
// ============================================================================
router.post(
  "/:userId/cv",
  authenticate,
  upload.single("file"),
  async (req: AuthRequest, res: Response) => {
    const { userId } = req.params;

    if (!req.file) {
      return res.status(400).json({ error: "No file provided" });
    }

    try {
      // memoryStorage → écriture manuelle sur disque avec nom unique
      const ext = path.extname(req.file.originalname || ".pdf");
      const filename = crypto.randomUUID() + ext;
      const filePath = path.join(uploadDir, filename);
      await fs.promises.writeFile(filePath, req.file.buffer);

      const cvUrl = `/uploads/profiles/${filename}`;
      const collections = await getCollections();
      const updated = await collections.users.findByIdAndUpdate(userId, { cvUrl, updatedAt: new Date() }, { new: true });

      if (!updated) {
        return res.status(404).json({ error: "User not found" });
      }

      res.json({
        cvUrl,
        message: "CV updated successfully",
      });
    } catch (error) {
      console.error("CV upload error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ============================================================================
// EDUCATION
// ============================================================================

// GET /api/profile/:userId/education
router.get("/:userId/education", authenticate, async (req: AuthRequest, res: Response) => {
  const { userId } = req.params;

  try {
    const collections = await getCollections();
    const education = await collections.education.find({ userId }).sort({ startDate: -1 }).lean();

    res.json({ education: education || [] });
  } catch (error) {
    console.error("Get education error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/profile/:userId/education
router.post(
  "/:userId/education",
  authenticate,
  [
    body("school").isString().notEmpty(),
    body("field").isString().notEmpty(),
    body("degree").isString().notEmpty(),
    body("startDate").isISO8601(),
    body("endDate").custom(value => value === null || value === undefined || /^\d{4}-\d{2}-\d{2}(T.*)?$/.test(value)).optional(),
    body("country").optional().isString().isLength({ max: 100 }),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId } = req.params;
    const { school, field, degree, startDate, endDate, currentlyStudying, description, country } = req.body;

    try {
      const collections = await getCollections();

      const education = await collections.education.create({
        userId,
        school,
        field,
        degree,
        startDate: new Date(startDate),
        endDate: endDate ? new Date(endDate) : null,
        currentlyStudying: currentlyStudying || false,
        description: description || "",
        country: country || null,
      });

      res.status(201).json(education);
    } catch (error) {
      console.error("Create education error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// PUT /api/profile/:userId/education/:educationId - Update education
router.put(
  "/:userId/education/:educationId",
  authenticate,
  [
    body("school").optional().isString(),
    body("field").optional().isString(),
    body("degree").optional().isString(),
    body("startDate").optional().isISO8601(),
    body("endDate").custom(value => value === null || value === undefined || /^\d{4}-\d{2}-\d{2}(T.*)?$/.test(value)).optional(),
    body("currentlyStudying").optional().isBoolean(),
    body("description").optional().isString(),
    body("country").optional().isString().isLength({ max: 100 }),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId, educationId } = req.params;
    const { school, field, degree, startDate, endDate, currentlyStudying, description, country } = req.body;

    try {
      const collections = await getCollections();

      const updateData: any = { updatedAt: new Date() };
      if (school !== undefined) updateData.school = school;
      if (field !== undefined) updateData.field = field;
      if (degree !== undefined) updateData.degree = degree;
      if (startDate !== undefined) updateData.startDate = new Date(startDate);
      if (endDate !== undefined) updateData.endDate = endDate ? new Date(endDate) : null;
      if (currentlyStudying !== undefined) updateData.currentlyStudying = currentlyStudying;
      if (description !== undefined) updateData.description = description;
      if (country !== undefined) updateData.country = country;

      const updated = await collections.education.findByIdAndUpdate(
        educationId,
        { $set: updateData },
        { new: true }
      );

      if (!updated) {
        return res.status(404).json({ error: "Education not found" });
      }

      res.json(updated);
    } catch (error) {
      console.error("Update education error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// DELETE /api/profile/:userId/education/:educationId
router.delete("/:userId/education/:educationId", authenticate, async (req: AuthRequest, res: Response) => {
  const { userId, educationId } = req.params;

  try {
    const collections = await getCollections();

    const result = await collections.education.deleteOne({ _id: educationId, userId });

    if (result.deletedCount === 0) {
      return res.status(404).json({ error: "Education not found or access denied" });
    }

    res.json({ message: "Education deleted" });
  } catch (error) {
    console.error("Delete education error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ============================================================================
// SKILLS
// ============================================================================

// GET /api/profile/:userId/skills
router.get("/:userId/skills", authenticate, async (req: AuthRequest, res: Response) => {
  const { userId } = req.params;

  try {
    const collections = await getCollections();
    const skills = await collections.skills.find({ userId }).sort({ category: 1 }).lean();

    res.json({ skills: skills || [] });
  } catch (error) {
    console.error("Get skills error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/profile/:userId/skills
router.post(
  "/:userId/skills",
  authenticate,
  [body("name").isString().notEmpty(), body("category").optional().isString(), body("level").optional().isInt({ min: 1, max: 4 })],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId } = req.params;
    const { name, category, level } = req.body;

    try {
      const collections = await getCollections();

      const skill = await collections.skills.create({
        userId,
        name,
        category: category || "other",
        level: level ?? 2,
        endorsements: 0,
      });

      res.status(201).json(skill);
    } catch (error) {
      console.error("Create skill error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// PUT /api/profile/:userId/skills/:skillId - Update skill
router.put(
  "/:userId/skills/:skillId",
  authenticate,
  [
    body("name").optional().isString(),
    body("category").optional().isString(),
    body("level").optional().isInt({ min: 1, max: 4 }),
    body("endorsements").optional().isInt({ min: 0 }),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId, skillId } = req.params;
    const { name, category, level, endorsements } = req.body;

    try {
      const collections = await getCollections();

      const updateData: any = { updatedAt: new Date() };
      if (name !== undefined) updateData.name = name;
      if (category !== undefined) updateData.category = category;
      if (level !== undefined) updateData.level = level;
      if (endorsements !== undefined) updateData.endorsements = endorsements;

      const updated = await collections.skills.findByIdAndUpdate(
        skillId,
        { $set: updateData },
        { new: true }
      );

      if (!updated) {
        return res.status(404).json({ error: "Skill not found" });
      }

      res.json(updated);
    } catch (error) {
      console.error("Update skill error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// DELETE /api/profile/:userId/skills/:skillId
router.delete("/:userId/skills/:skillId", authenticate, async (req: AuthRequest, res: Response) => {
  const { userId, skillId } = req.params;

  try {
    const collections = await getCollections();

    await collections.skills.deleteOne({ _id: skillId, userId });

    res.json({ message: "Skill deleted" });
  } catch (error) {
    console.error("Delete skill error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ============================================================================
// CERTIFICATIONS
// ============================================================================

// GET /api/profile/:userId/certifications
router.get("/:userId/certifications", authenticate, async (req: AuthRequest, res: Response) => {
  const { userId } = req.params;

  try {
    const collections = await getCollections();
    const certifications = await collections.certifications.find({ userId }).sort({ issueDate: -1 }).lean();

    res.json({ certifications: certifications || [] });
  } catch (error) {
    console.error("Get certifications error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/profile/:userId/certifications
router.post(
  "/:userId/certifications",
  authenticate,
  [
    body("title").isString().notEmpty(),
    body("issuer").isString().notEmpty(),
    body("issueDate").custom(value => !value || /^\d{4}-\d{2}-\d{2}(T.*)?$/.test(value)),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId } = req.params;
    const { title, issuer, issueDate, expirationDate, url, credentialId } = req.body;

    try {
      const collections = await getCollections();

      const certification = await collections.certifications.create({
        userId,
        title,
        issuer,
        issueDate: new Date(issueDate),
        expirationDate: expirationDate ? new Date(expirationDate) : null,
        url: url || "",
        credentialId: credentialId || "",
      });

      res.status(201).json(certification);
    } catch (error) {
      console.error("Create certification error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// PUT /api/profile/:userId/certifications/:certId - Update certification
router.put(
  "/:userId/certifications/:certId",
  authenticate,
  [
    body("title").optional().isString(),
    body("issuer").optional().isString(),
    body("issueDate").optional().custom(value => !value || /^\d{4}-\d{2}-\d{2}(T.*)?$/.test(value)),
    body("expirationDate").optional().custom(value => value === null || value === undefined || value === "" || /^\d{4}-\d{2}-\d{2}(T.*)?$/.test(value)),
    body("url").optional().isString(),
    body("credentialId").optional().isString(),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId, certId } = req.params;
    const { title, issuer, issueDate, expirationDate, url, credentialId } = req.body;

    try {
      const collections = await getCollections();

      const updateData: any = { updatedAt: new Date() };
      if (title !== undefined) updateData.title = title;
      if (issuer !== undefined) updateData.issuer = issuer;
      if (issueDate !== undefined && issueDate !== "") updateData.issueDate = new Date(issueDate);
      if (expirationDate !== undefined) updateData.expirationDate = expirationDate ? new Date(expirationDate) : null;
      if (url !== undefined) updateData.url = url;
      if (credentialId !== undefined) updateData.credentialId = credentialId;

      const updated = await collections.certifications.findByIdAndUpdate(
        certId,
        { $set: updateData },
        { new: true }
      );

      if (!updated) {
        return res.status(404).json({ error: "Certification not found" });
      }

      res.json(updated);
    } catch (error) {
      console.error("Update certification error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// DELETE /api/profile/:userId/certifications/:certId
router.delete("/:userId/certifications/:certId", authenticate, async (req: AuthRequest, res: Response) => {
  const { userId, certId } = req.params;

  try {
    const collections = await getCollections();

    const result = await collections.certifications.deleteOne({ _id: certId, userId });

    if (result.deletedCount === 0) {
      return res.status(404).json({ error: "Certification not found or access denied" });
    }

    res.json({ message: "Certification deleted" });
  } catch (error) {
    console.error("Delete certification error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ============================================================================
// EXPERIENCES
// ============================================================================

// GET /api/profile/:userId/experiences
router.get("/:userId/experiences", authenticate, async (req: AuthRequest, res: Response) => {
  const { userId } = req.params;

  try {
    const collections = await getCollections();
    const experiences = await collections.experiences.find({ userId }).sort({ startDate: -1 }).lean();

    res.json({ experiences: experiences || [] });
  } catch (error) {
    console.error("Get experiences error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/profile/:userId/experiences
router.post(
  "/:userId/experiences",
  authenticate,
  [
    body("title").isString().notEmpty(),
    body("startDate").custom(value => value === null || value === undefined || /^\d{4}-\d{2}-\d{2}(T.*)?$/.test(value)).optional(),
    body("endDate").custom(value => value === null || value === undefined || /^\d{4}-\d{2}-\d{2}(T.*)?$/.test(value)).optional(),
    body("company").optional().isString(),
    body("currentlyWorking").optional().isBoolean(),
    body("description").optional().isString(),
    body("location").optional().isString(),
    body("kind").optional().isString(),
    body("impact").optional().isString(),
    body("teamSize").optional().isInt({ min: 1 }),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId } = req.params;
    const { company, title, startDate, endDate, currentlyWorking, description, location, kind, impact, teamSize } = req.body;

    try {
      const collections = await getCollections();

      const experience = await collections.experiences.create({
        userId,
        company,
        title,
        startDate: new Date(startDate),
        endDate: endDate ? new Date(endDate) : null,
        currentlyWorking: currentlyWorking || false,
        description: description || "",
        location: location || "",
        kind: kind || 'job',
        impact: impact || '',
        teamSize: teamSize || null,
      });

      res.status(201).json(experience);
    } catch (error) {
      console.error("Create experience error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// PUT /api/profile/:userId/experiences/:expId - Update experience
router.put(
  "/:userId/experiences/:expId",
  authenticate,
  [
    body("title").optional().isString(),
    body("company").optional().isString(),
    body("startDate").custom(value => value === null || value === undefined || /^\d{4}-\d{2}-\d{2}(T.*)?$/.test(value)).optional(),
    body("endDate").custom(value => value === null || value === undefined || /^\d{4}-\d{2}-\d{2}(T.*)?$/.test(value)).optional(),
    body("currentlyWorking").optional().isBoolean(),
    body("description").optional().isString(),
    body("location").optional().isString(),
    body("kind").optional().isString(),
    body("impact").optional().isString(),
    body("teamSize").optional().isInt({ min: 1 }),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId, expId } = req.params;
    const { company, title, startDate, endDate, currentlyWorking, description, location, kind, impact, teamSize } = req.body;

    try {
      const collections = await getCollections();

      const updateData: any = { updatedAt: new Date() };
      if (company !== undefined) updateData.company = company;
      if (title !== undefined) updateData.title = title;
      if (startDate !== undefined) updateData.startDate = new Date(startDate);
      if (endDate !== undefined) updateData.endDate = endDate ? new Date(endDate) : null;
      if (currentlyWorking !== undefined) updateData.currentlyWorking = currentlyWorking;
      if (description !== undefined) updateData.description = description;
      if (location !== undefined) updateData.location = location;
      if (kind !== undefined) updateData.kind = kind;
      if (impact !== undefined) updateData.impact = impact;
      if (teamSize !== undefined) updateData.teamSize = teamSize;

      const updated = await collections.experiences.findByIdAndUpdate(
        expId,
        { $set: updateData },
        { new: true }
      );

      if (!updated) {
        return res.status(404).json({ error: "Experience not found" });
      }

      res.json(updated);
    } catch (error) {
      console.error("Update experience error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// DELETE /api/profile/:userId/experiences/:expId
router.delete("/:userId/experiences/:expId", authenticate, async (req: AuthRequest, res: Response) => {
  const { userId, expId } = req.params;

  try {
    const collections = await getCollections();

    await collections.experiences.deleteOne({ _id: expId, userId });

    res.json({ message: "Experience deleted" });
  } catch (error) {
    console.error("Delete experience error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ============================================================================
// PORTFOLIO
// ============================================================================

// GET /api/profile/:userId/portfolio
router.get("/:userId/portfolio", authenticate, async (req: AuthRequest, res: Response) => {
  const { userId } = req.params;

  try {
    const collections = await getCollections();
    const portfolio = await collections.portfolio.find({ userId }).sort({ createdAt: -1 }).lean();

    res.json({ portfolio: portfolio || [] });
  } catch (error) {
    console.error("Get portfolio error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/profile/:userId/portfolio
router.post(
  "/:userId/portfolio",
  authenticate,
  [
    body("title").isString().notEmpty(),
    body("description").optional().isString(),
    body("url").optional().isString(),
    body("imageUrl").optional().isString(),
    body("tags").optional().isArray(),
    body("kind").optional().isString(),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId } = req.params;
    const { title, description, url, imageUrl, tags, kind } = req.body;

    try {
      const collections = await getCollections();

      const portfolioItem = await collections.portfolio.create({
        userId,
        title,
        description: description || "",
        url: url || "",
        imageUrl: imageUrl || "",
        tags: tags || [],
        kind: kind || 'project',
      });

      res.status(201).json(portfolioItem);
    } catch (error) {
      console.error("Create portfolio item error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// PUT /api/profile/:userId/portfolio/:portId - Update portfolio item
router.put(
  "/:userId/portfolio/:portId",
  authenticate,
  [
    body("title").optional().isString(),
    body("description").optional().isString(),
    body("url").optional().isString(),
    body("imageUrl").optional().isString(),
    body("tags").optional().isArray(),
    body("kind").optional().isString(),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId, portId } = req.params;
const { title, description, url, imageUrl, tags, kind } = req.body;

      try {
        const collections = await getCollections();

        const updateData: any = { updatedAt: new Date() };
        if (title !== undefined) updateData.title = title;
        if (description !== undefined) updateData.description = description;
        if (url !== undefined) updateData.url = url;
        if (imageUrl !== undefined) updateData.imageUrl = imageUrl;
        if (tags !== undefined) updateData.tags = tags;
        if (kind !== undefined) updateData.kind = kind;

      const updated = await collections.portfolio.findByIdAndUpdate(
        portId,
        { $set: updateData },
        { new: true }
      );

      if (!updated) {
        return res.status(404).json({ error: "Portfolio item not found" });
      }

      res.json(updated);
    } catch (error) {
      console.error("Update portfolio item error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// DELETE /api/profile/:userId/portfolio/:portId
router.delete("/:userId/portfolio/:portId", authenticate, async (req: AuthRequest, res: Response) => {
  const { userId, portId } = req.params;

  try {
    const collections = await getCollections();

    const result = await collections.portfolio.deleteOne({ _id: portId, userId });

    if (result.deletedCount === 0) {
      return res.status(404).json({ error: "Portfolio item not found or access denied" });
    }

    res.json({ message: "Portfolio item deleted" });
  } catch (error) {
    console.error("Delete portfolio item error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ============================================================================
// GET /api/profile/data/countries - Get list of West African countries
// ============================================================================
router.get("/data/countries", (req, res) => {
  try {
    res.json({
      countries: WEST_AFRICA_COUNTRIES.map(c => ({
        code: c.code,
        name: c.name,
        name_fr: c.name_fr,
        name_pt: c.name_pt,
        name_ar: c.name_ar,
        name_es: c.name_es,
        name_sw: c.name_sw,
      })),
    });
  } catch (error) {
    console.error("Get countries error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ============================================================================
// GET /api/profile/data/cities/:countryCode - Get cities for a country
// ============================================================================
router.get("/data/cities/:countryCode", (req, res) => {
  try {
    const { countryCode } = req.params;
    const cities = getCitiesByCountry(countryCode.toUpperCase());
    
    if (!cities || cities.length === 0) {
      return res.status(404).json({ error: "Country not found" });
    }

    res.json({
      countryCode: countryCode.toUpperCase(),
      cities: cities.map(c => ({ name: c.name })),
    });
  } catch (error) {
    console.error("Get cities error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ============================================================================
// GET /api/profile/data/languages - Get list of African Union languages
// ============================================================================
router.get("/data/languages", (req, res) => {
  try {
    res.json({
      languages: AFRICAN_LANGUAGES.map(l => ({
        code: l.code,
        name: l.name,
        name_fr: l.name_fr,
        name_pt: l.name_pt,
        name_ar: l.name_ar,
        name_es: l.name_es,
        name_sw: l.name_sw,
      })),
    });
  } catch (error) {
    console.error("Get languages error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

export { router as profileRoutes };
