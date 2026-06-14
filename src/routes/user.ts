import { Router, Response } from "express";
import { getCollections } from "../db";
import { authenticate, AuthRequest } from "../middleware/auth";
import { body, validationResult } from "express-validator";
import bcrypt from "bcryptjs";
import { logAuthSuccess, logAuthError } from "../services/logger";
import { generateAISummary } from "../services/coach-ai/generate-ai-summary";
import { enrichUserDocuments, addExperienceToUserDocs, addEducationToUserDocs, addCertificationToUserDocs, addPortfolioToUserDocs } from "../services/coach-ai/enrich-user-docs";

const router = Router();

// ============================================================================
// GET /api/me - Get current user profile (PROTECTED)
// ============================================================================
router.get("/", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const collections = await getCollections();
    const user = await collections.users.findOne({ _id: req.user.id });

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    // Retourner les données utilisateur sans le password
    res.json({
      user: {
        id: user._id,
        phone: user.phone,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        location: user.location,
        country: user.country,
        language: user.language,
        isVerified: user.isVerified,
        phoneVerifiedAt: user.phoneVerifiedAt,
        balance: user.balance,
        pendingBalance: user.pendingBalance,
        status: user.status,
        role: user.role,
        interests: user.interests,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
    });
  } catch (error) {
    logAuthError("GET_ME_FAILED", "Error fetching user profile", req.user?.id, {
      error: error instanceof Error ? error.message : "Unknown error",
    });
    console.error("Get user error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ============================================================================
// PATCH /api/me - Update user profile (PROTECTED)
// ============================================================================
router.patch(
  "/",
  authenticate,
  [
    body("firstName")
      .optional()
      .isString()
      .trim()
      .isLength({ min: 2, max: 50 })
      .withMessage("First name must be 2-50 characters"),
    body("lastName")
      .optional()
      .isString()
      .trim()
      .isLength({ min: 2, max: 50 })
      .withMessage("Last name must be 2-50 characters"),
    body("email").optional().isEmail().normalizeEmail().withMessage("Invalid email"),
    body("location")
      .optional()
      .isString()
      .trim()
      .isLength({ min: 2, max: 100 })
      .withMessage("Location must be 2-100 characters"),
    body("country")
      .optional()
      .isString()
      .isLength({ min: 2, max: 2 })
      .withMessage("Country code must be 2 characters"),
    body("language")
      .optional()
      .isIn(["fr", "en"])
      .withMessage("Language must be fr or en"),
    body("interests").optional().isArray().withMessage("Interests must be an array"),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    if (!req.user) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const { firstName, lastName, email, location, country, language, interests } = req.body;

    try {
      const collections = await getCollections();
      const updateData: any = { updatedAt: new Date() };

      if (firstName !== undefined) updateData.firstName = firstName;
      if (lastName !== undefined) updateData.lastName = lastName;
      if (email !== undefined) {
        // Vérifier que l'email n'existe pas déjà
        const existingEmail = await collections.users.findOne({
          email,
          _id: { $ne: req.user.id },
        });
        if (existingEmail) {
          return res.status(409).json({ error: "Email already in use" });
        }
        updateData.email = email;
      }
      if (location !== undefined) updateData.location = location;
      if (country !== undefined) updateData.country = country;
      if (language !== undefined) updateData.language = language;
      if (interests !== undefined) updateData.interests = interests;

      const result = await collections.users.findOneAndUpdate(
        { _id: req.user.id },
        { $set: updateData },
        { new: true }
      );

      if (!result) {
        return res.status(404).json({ error: "User not found" });
      }

      logAuthSuccess("UPDATE_PROFILE", "User profile updated", req.user.id);

      // Régénérer le aiSummary et enrichir les user_docs de façon asynchrone
      if (
        firstName !== undefined ||
        lastName !== undefined ||
        interests !== undefined ||
        location !== undefined
      ) {
        // Faire la régénération et enrichissement de façon asynchrone (sans attendre)
        (async () => {
          try {
            const userLang = result.language || 'fr';
            
            // 1. Régénérer le aiSummary
            const newAISummary = await generateAISummary(result, userLang);
            await collections.users.updateOne(
              { _id: req.user!.id },
              {
                $set: {
                  aiSummary: newAISummary,
                  aiSummaryUpdatedAt: new Date(),
                },
              }
            );
            console.log('✅ AI summary regenerated for user', { userId: req.user!.id });

            // 2. Enrichir les user_docs avec les données du profil
            await enrichUserDocuments(req.user!.id, result);

          } catch (error) {
            console.error('⚠️ Error in profile enrichment:', {
              userId: req.user!.id,
              error: error instanceof Error ? error.message : 'Unknown error',
            });
            // Ne pas lever l'erreur - ce n'est pas critique
          }
        })();
      }

      res.json({
        user: {
          id: result._id,
          phone: result.phone,
          email: result.email,
          firstName: result.firstName,
          lastName: result.lastName,
          location: result.location,
          country: result.country,
          language: result.language,
          isVerified: result.isVerified,
          balance: result.balance,
          pendingBalance: result.pendingBalance,
          status: result.status,
          role: result.role,
          interests: result.interests,
          updatedAt: result.updatedAt,
        },
      });
    } catch (error) {
      logAuthError("UPDATE_PROFILE_FAILED", "Error updating user profile", req.user?.id, {
        error: error instanceof Error ? error.message : "Unknown error",
      });
      console.error("Update user error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ============================================================================
// PATCH /api/me/password - Change password (PROTECTED)
// ============================================================================
router.patch(
  "/password",
  authenticate,
  [
    body("currentPassword")
      .isString()
      .isLength({ min: 1 })
      .withMessage("Current password is required"),
    body("newPassword")
      .isString()
      .isLength({ min: 8, max: 100 })
      .withMessage("New password must be 8-100 characters"),
    body("confirmPassword")
      .isString()
      .custom((value, { req }) => value === req.body.newPassword)
      .withMessage("Passwords do not match"),
  ],
  async (req: AuthRequest, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    if (!req.user) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const { currentPassword, newPassword } = req.body;

    try {
      const collections = await getCollections();
      const user = await collections.users.findOne({ _id: req.user.id });

      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      // Vérifier le mot de passe actuel
      const passwordMatch = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!passwordMatch) {
        logAuthError("PASSWORD_CHANGE_FAILED", "Invalid current password", req.user.id);
        return res.status(401).json({ error: "Invalid current password" });
      }

      // Hash le nouveau mot de passe
      const newPasswordHash = await bcrypt.hash(newPassword, 10);

      // Mettre à jour
      await collections.users.updateOne(
        { _id: req.user.id },
        {
          $set: {
            passwordHash: newPasswordHash,
            updatedAt: new Date(),
          },
        }
      );

      logAuthSuccess("PASSWORD_CHANGED", "User password changed", req.user.id);

      res.json({ message: "Password changed successfully" });
    } catch (error) {
      logAuthError("PASSWORD_CHANGE_FAILED", "Error changing password", req.user?.id, {
        error: error instanceof Error ? error.message : "Unknown error",
      });
      console.error("Change password error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ============================================================================
// GET /api/me/transactions - Get user transactions (PROTECTED)
// ============================================================================
router.get("/transactions", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const collections = await getCollections();
    const transactions = await collections.transactions
      .find({ userId: req.user.id })
      .sort({ createdAt: -1 })
      .limit(50) as any;

    res.json({
      transactions: transactions || [],
      count: transactions?.length || 0,
    });
  } catch (error) {
    console.error("Get transactions error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ============================================================================
// GET /api/me/settings - Get user settings (PROTECTED)
// ============================================================================
router.get("/settings", authenticate, async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    res.json({
      settings: {
        language: req.user.language,
        phoneVerified: req.user.isVerified,
        phoneVerifiedAt: req.user.phoneVerifiedAt,
        notificationsEnabled: true, // TODO: Implémenter les paramètres
        twoFactorEnabled: false, // TODO: Implémenter 2FA
      },
    });
  } catch (error) {
    console.error("Get settings error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

export { router as userRoutes };
