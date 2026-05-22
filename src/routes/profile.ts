import { Router, Response } from "express";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { body, validationResult } from "express-validator";
import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";

const router = Router();

// Configure multer for file uploads
const uploadDir = path.join(process.cwd(), "uploads", "profiles");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req: any, file: any, cb: any) => {
    cb(null, uploadDir);
  },
  filename: (req: any, file: any, cb: any) => {
    const ext = path.extname(file.originalname);
    const name = crypto.randomUUID() + ext;
    cb(null, name);
  },
});

const upload = multer({ storage });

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

    res.json({
      profile: {
        id: user._id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        phone: user.phone,
        location: user.location,
        country: user.country,
        language: user.language,
        bio: user.bio || "",
        avatarUrl: user.avatarUrl || null,
        cvUrl: user.cvUrl || null,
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
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      education: education || [],
      certifications: certifications || [],
      experiences: experiences || [],
      skills: skills || [],
      portfolio: portfolio || [],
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
    body("country").optional().isString().trim().isLength({ min: 1, max: 100 }),
    body("language").optional().isIn(['fr', 'en']),
    body("interests").optional().isArray(),
    body("goals").optional().isArray(),
    body("skills").optional().isArray(),
    body("identity_labels").optional().isArray(),
    body("identityLabels").optional().isArray(),
    body("scores").optional().isObject(),
    body("onboarded").optional().isBoolean(),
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
      country,
      language,
      interests,
      goals,
      skills,
      identity_labels,
      identityLabels,
      scores,
      onboarded,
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
      if (country) updateData.country = country;
      if (language) updateData.language = language;
      if (interests) updateData.interests = interests;
      if (goals) updateData.goals = goals;
      if (skills) updateData.skills = skills;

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
          country: updated.country,
          language: updated.language,
          bio: updated.bio || "",
          interests: updated.interests || [],
          goals: updated.goals || [],
          skills: updated.skills || [],
          identityLabels: updated.identity_labels || [],
          scores: updated.scores || {},
          onboarded: updated.onboarded || false,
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
// POST /api/profile/:userId/avatar - Upload avatar
// ============================================================================
router.post(
  "/:userId/avatar",
  authenticate,
  upload.single("file"),
  async (req: AuthRequest, res: Response) => {
    const { userId } = req.params;

    if (!req.file) {
      return res.status(400).json({ error: "No file provided" });
    }

    try {
      const collections = await getCollections();

      const avatarUrl = `/uploads/profiles/${req.file.filename}`;
      const updated = await collections.users.findByIdAndUpdate(
        userId,
        { avatarUrl, updatedAt: new Date() },
        { new: true }
      );

      if (!updated) {
        return res.status(404).json({ error: "User not found" });
      }

      res.json({
        avatarUrl,
        message: "Avatar updated successfully",
      });
    } catch (error) {
      console.error("Avatar upload error:", error);
      res.status(500).json({ error: "Internal server error" });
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
      const collections = await getCollections();

      const cvUrl = `/uploads/profiles/${req.file.filename}`;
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
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId } = req.params;
    const { school, field, degree, startDate, endDate, currentlyStudying, description } = req.body;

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
      });

      res.status(201).json(education);
    } catch (error) {
      console.error("Create education error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// DELETE /api/profile/:userId/education/:educationId
router.delete("/:userId/education/:educationId", authenticate, async (req: AuthRequest, res: Response) => {
  const { userId, educationId } = req.params;

  try {
    const collections = await getCollections();

    await collections.education.deleteOne({ _id: educationId, userId });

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
  [body("name").isString().notEmpty(), body("category").optional().isString()],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId } = req.params;
    const { name, category } = req.body;

    try {
      const collections = await getCollections();

      const skill = await collections.skills.create({
        userId,
        name,
        category: category || "other",
        endorsements: 0,
      });

      res.status(201).json(skill);
    } catch (error) {
      console.error("Create skill error:", error);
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
    body("issueDate").isISO8601(),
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

// DELETE /api/profile/:userId/certifications/:certId
router.delete("/:userId/certifications/:certId", authenticate, async (req: AuthRequest, res: Response) => {
  const { userId, certId } = req.params;

  try {
    const collections = await getCollections();

    await collections.certifications.deleteOne({ _id: certId, userId });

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
    body("company").isString().notEmpty(),
    body("title").isString().notEmpty(),
    body("startDate").isISO8601(),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId } = req.params;
    const { company, title, startDate, endDate, currentlyWorking, description, location } = req.body;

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
      });

      res.status(201).json(experience);
    } catch (error) {
      console.error("Create experience error:", error);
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
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId } = req.params;
    const { title, description, url, imageUrl, tags } = req.body;

    try {
      const collections = await getCollections();

      const portfolioItem = await collections.portfolio.create({
        userId,
        title,
        description: description || "",
        url: url || "",
        imageUrl: imageUrl || "",
        tags: tags || [],
      });

      res.status(201).json(portfolioItem);
    } catch (error) {
      console.error("Create portfolio item error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// DELETE /api/profile/:userId/portfolio/:portId
router.delete("/:userId/portfolio/:portId", authenticate, async (req: AuthRequest, res: Response) => {
  const { userId, portId } = req.params;

  try {
    const collections = await getCollections();

    await collections.portfolio.deleteOne({ _id: portId, userId });

    res.json({ message: "Portfolio item deleted" });
  } catch (error) {
    console.error("Delete portfolio item error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

export { router as profileRoutes };
