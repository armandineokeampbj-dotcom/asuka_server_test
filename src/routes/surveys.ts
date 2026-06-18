import { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { body, validationResult } from "express-validator";
import env from "../config";

const router = Router();

// ─── Helpers ─────────────────────────────────────────────────────────────────

const optionalAuthenticate = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (!token) return next();
  try {
    if (env.JWT_SECRET) {
      const decoded = jwt.verify(token, env.JWT_SECRET) as any;
      const collections = await getCollections();
      const user = await collections.users.findOne({ _id: decoded.id });
      if (user) req.user = { id: user._id } as any;
    }
  } catch { /* invalid token — continue as anon */ }
  next();
};

function computeAge(dob: string | Date): number {
  const d = new Date(dob);
  const today = new Date();
  let age = today.getFullYear() - d.getFullYear();
  const m = today.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < d.getDate())) age--;
  return age;
}

function hashIP(ip: string): string {
  const day = new Date().toISOString().slice(0, 10);
  return crypto.createHash("sha256").update(ip + day).digest("hex");
}

function getClientIP(req: Request): string {
  return (
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket.remoteAddress ||
    "unknown"
  );
}

// ─── Public routes (no auth required for is_public surveys) ──────────────────

// GET /api/surveys/public/:id
router.get("/public/:id", optionalAuthenticate, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  try {
    const collections = await getCollections();
    const survey = await collections.surveys.findOne({ _id: id }).lean();

    if (!survey) return res.status(404).json({ error: "Survey not found" });

    if (!survey.is_public && !req.user) {
      return res.status(401).json({
        error: "AUTH_REQUIRED",
        message: "Ce sondage est réservé aux membres",
      });
    }

    // Return existing user response so the frontend can detect update availability
    let userResponse: any = null;
    if (req.user) {
      const existing = await collections.surveyResponses.findOne({ surveyId: id, userId: req.user.id }).lean();
      if (existing) {
        userResponse = {
          answers: existing.answers,
          createdAt: existing.createdAt,
          updatedAt: (existing as any).updatedAt ?? null,
          survey_updated_at: (existing as any).survey_updated_at ?? null,
        };
      }
    } else {
      const ipHash = hashIP(getClientIP(req));
      const existing = await collections.surveyResponses.findOne({ surveyId: id, ip_hash: ipHash }).lean();
      if (existing) {
        userResponse = {
          answers: existing.answers,
          createdAt: existing.createdAt,
          updatedAt: (existing as any).updatedAt ?? null,
          survey_updated_at: (existing as any).survey_updated_at ?? null,
        };
      }
    }

    res.json({ survey, userResponse });
  } catch (error) {
    console.error("Get public survey error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/surveys/public/:id/responses
router.post(
  "/public/:id/responses",
  optionalAuthenticate,
  [body("answers").isObject()],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const surveyId = req.params.id;
    const { answers, dob, gender, respondent } = req.body;

    try {
      const collections = await getCollections();
      const survey = await collections.surveys.findOne({ _id: surveyId }).lean();

      if (!survey) return res.status(404).json({ error: "Survey not found" });

      // Access check: private survey requires auth
      if (!survey.is_public && !req.user) {
        return res.status(401).json({ error: "AUTH_REQUIRED", message: "Ce sondage est réservé aux membres" });
      }

      // ── Demographic checks ─────────────────────────────────────────────────
      if (survey.age_min != null || survey.age_max != null) {
        if (!dob) {
          return res.status(400).json({ error: "DOB_REQUIRED", message: "Date de naissance requise" });
        }
        const age = computeAge(dob);
        if (survey.age_min != null && age < survey.age_min) {
          return res.status(403).json({
            error: "AGE_BLOCKED",
            message: `Ce sondage s'adresse aux personnes de ${survey.age_min} à ${survey.age_max ?? "∞"} ans`,
          });
        }
        if (survey.age_max != null && age > survey.age_max) {
          return res.status(403).json({
            error: "AGE_BLOCKED",
            message: `Ce sondage s'adresse aux personnes de ${survey.age_min ?? 0} à ${survey.age_max} ans`,
          });
        }
      }

      if (survey.gender_restriction) {
        if (!gender) {
          return res.status(400).json({ error: "GENDER_REQUIRED", message: "Genre requis" });
        }
        if (gender !== survey.gender_restriction) {
          return res.status(403).json({
            error: "GENDER_BLOCKED",
            message: "Ce sondage est réservé à un autre genre",
          });
        }
      }

      // ── Respondent info required if not anonymous ──────────────────────────
      if (survey.is_anonymous === false) {
        if (!respondent?.name || !respondent?.firstname || !respondent?.email || !respondent?.phone) {
          return res.status(400).json({ error: "RESPONDENT_REQUIRED", message: "Informations personnelles requises" });
        }
        const emailRx = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRx.test(respondent.email)) {
          return res.status(400).json({ error: "INVALID_EMAIL", message: "Format e-mail invalide" });
        }
      }

      // ── Anti-doublon ───────────────────────────────────────────────────────
      if (req.user) {
        const existing = await collections.surveyResponses.findOne({ surveyId, userId: req.user.id });
        if (existing) return res.status(400).json({ error: "ALREADY_RESPONDED", message: "Vous avez déjà répondu à ce sondage" });
      } else {
        const ipHash = hashIP(getClientIP(req));
        const existing = await collections.surveyResponses.findOne({ surveyId, ip_hash: ipHash });
        if (existing) return res.status(400).json({ error: "ALREADY_RESPONDED", message: "Vous avez déjà répondu à ce sondage (depuis cette connexion)" });
      }

      const ipHash = req.user ? null : hashIP(getClientIP(req));
      const responseDoc = {
        _id: crypto.randomUUID(),
        surveyId,
        surveyTitle: survey.title ?? "",
        userId: req.user?.id ?? null,
        answers,
        reward: survey.reward ?? 0,
        ip_hash: ipHash,
        respondent_name: respondent?.name ?? null,
        respondent_firstname: respondent?.firstname ?? null,
        respondent_email: respondent?.email ?? null,
        respondent_phone: respondent?.phone ?? null,
        survey_updated_at: (survey as any).updatedAt ?? null,
        createdAt: new Date(),
      };

      await collections.surveyResponses.create(responseDoc);

      res.json({ response: responseDoc });
    } catch (error) {
      console.error("Submit public survey response error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// PATCH /api/surveys/public/:id/responses — update existing response (no XP)
router.patch(
  "/public/:id/responses",
  optionalAuthenticate,
  [body("answers").isObject()],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const surveyId = req.params.id;
    const { answers, dob, gender, respondent } = req.body;

    try {
      const collections = await getCollections();
      const survey = await collections.surveys.findOne({ _id: surveyId }).lean();
      if (!survey) return res.status(404).json({ error: "Survey not found" });

      if (!survey.is_public && !req.user) {
        return res.status(401).json({ error: "AUTH_REQUIRED" });
      }

      // Find the existing response
      let existing: any = null;
      if (req.user) {
        existing = await collections.surveyResponses.findOne({ surveyId, userId: req.user.id });
      } else {
        const ipHash = hashIP(getClientIP(req));
        existing = await collections.surveyResponses.findOne({ surveyId, ip_hash: ipHash });
      }

      if (!existing) {
        return res.status(404).json({ error: "NO_EXISTING_RESPONSE", message: "Aucune réponse existante à mettre à jour" });
      }

      // Validate demographic fields if applicable
      if (survey.is_anonymous === false) {
        if (!respondent?.name || !respondent?.firstname || !respondent?.email || !respondent?.phone) {
          return res.status(400).json({ error: "RESPONDENT_REQUIRED" });
        }
      }

      const patch: Record<string, any> = {
        answers,
        survey_updated_at: (survey as any).updatedAt ?? null,
        updatedAt: new Date(),
      };
      if (dob) patch.dob = dob;
      if (gender) patch.gender = gender;
      if (respondent?.name) patch.respondent_name = respondent.name;
      if (respondent?.firstname) patch.respondent_firstname = respondent.firstname;
      if (respondent?.email) patch.respondent_email = respondent.email;
      if (respondent?.phone) patch.respondent_phone = respondent.phone;

      await collections.surveyResponses.findOneAndUpdate({ _id: existing._id }, patch);

      res.json({ updated: true });
    } catch (error) {
      console.error("Update survey response error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ─── Authenticated routes (existing) ─────────────────────────────────────────

// GET /api/surveys - Get available surveys
router.get("/", authenticate, async (req: AuthRequest, res) => {
  try {
    const collections = await getCollections();
    const availableSurveys = await collections.surveys.find({ isActive: true }).lean();
    res.json({ surveys: availableSurveys });
  } catch (error) {
    console.error("Get surveys error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /api/surveys/responses - Get user's survey responses
router.get("/responses", authenticate, async (req: AuthRequest, res) => {
  try {
    const collections = await getCollections();

    const responses = await collections.surveyResponses
      .aggregate([
        { $match: { userId: req.user!.id } },
        {
          $lookup: {
            from: "surveys",
            localField: "surveyId",
            foreignField: "_id",
            as: "survey",
          },
        },
        { $unwind: { path: "$survey", preserveNullAndEmptyArrays: true } },
        {
          $project: {
            _id: 1,
            surveyId: 1,
            surveyTitle: "$survey.title",
            answers: 1,
            reward: 1,
            createdAt: 1,
          },
        },
      ])
      .exec();

    res.json({
      responses: responses.map((item: any) => ({
        id: item._id,
        surveyId: item.surveyId,
        surveyTitle: item.surveyTitle ?? "",
        userPhone: req.user!.phone,
        answers: item.answers,
        reward: item.reward,
        createdAt: item.createdAt,
      })),
    });
  } catch (error) {
    console.error("Get responses error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST /api/surveys/:id/responses - Submit survey response (authenticated)
router.post(
  "/:id/responses",
  authenticate,
  [body("answers").isObject()],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const surveyId = req.params.id;
    const { answers } = req.body;

    try {
      const collections = await getCollections();
      const survey = await collections.surveys.findOne({ _id: surveyId, isActive: true });
      if (!survey) return res.status(404).json({ error: "Survey not found" });

      const existingResponse = await collections.surveyResponses.findOne({ surveyId, userId: req.user!.id });
      if (existingResponse) return res.status(400).json({ error: "Already responded to this survey" });

      const responseDoc = {
        _id: crypto.randomUUID(),
        surveyId,
        surveyTitle: survey.title,
        userId: req.user!.id,
        answers,
        reward: survey.reward ?? 0,
        createdAt: new Date(),
      };

      await collections.surveyResponses.create(responseDoc);

      await collections.transactions.create({
        _id: crypto.randomUUID(),
        userId: req.user!.id,
        type: "reward" as const,
        label: `Survey: ${survey.title}`,
        amount: survey.reward ?? 0,
        createdAt: new Date(),
      });

      res.json({ response: responseDoc });
    } catch (error) {
      console.error("Submit response error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

export { router as surveyRoutes };
