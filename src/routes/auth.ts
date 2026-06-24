import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import crypto, { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { getCollections } from '../db';
import { body, validationResult } from 'express-validator';
import env from '../config';
import { createOTP, verifyOTP, invalidateOTP } from '../services/otp';
import { sendOTPSMS } from '../services/sms';
import { createEmailOTP, verifyEmailOTP, invalidateEmailOTP } from '../services/email-otp';
import { sendOTPEmail, sendValidationEmail, sendPasswordResetEmail } from '../services/email';
import { generateValidationLink, verifyEmailValidationToken } from '../services/email-validation-token';
import { generatePasswordResetLink, verifyPasswordResetToken } from '../services/password-reset-token';
import { logAuthEvent, logAuthError, logAuthSuccess } from '../services/logger';
import { AuthRequest, authenticate } from '../middleware/auth';
import { createError, sendError, validateEmail, validatePassword, validateFullName, validatePhone } from '../services/error-handler';

const router = Router();

// ============================================================================
// UTILITIES
// ============================================================================

const normalizePhone = (phone: string) => phone.replace(/\s+/g, '').trim();

const generateJWT = (userId: string, extraPayload: Record<string, any> = {}, expiresIn: string = '7d'): string => {
  if (!env.JWT_SECRET) {
    throw new Error('JWT_SECRET not configured');
  }
  const secret: string = env.JWT_SECRET;
  return jwt.sign({ id: userId, ...extraPayload }, secret, { expiresIn } as any);
};

// ============================================================================
// GET /api/auth/verify-email?token=xxx — vérification par lien (comptes admin)
// ============================================================================
router.get('/verify-email', async (req: Request, res: Response) => {
  const { token } = req.query;
  if (!token || typeof token !== 'string') {
    return res.status(400).json({ error: 'Token manquant' });
  }

  try {
    const collections = await getCollections();
    const user = await collections.users.findOne({
      verificationToken: token,
    } as any);

    if (!user) {
      return res.status(400).json({ error: { code: 'TOKEN_INVALID', message: 'Lien invalide ou expiré' } });
    }

    const userDoc = user as any;
    if (userDoc.verificationTokenExpiry && userDoc.verificationTokenExpiry < new Date()) {
      return res.status(400).json({ error: { code: 'TOKEN_EXPIRED', message: 'Lien expiré. Contactez un administrateur pour en obtenir un nouveau.' } });
    }

    const now = new Date();
    await collections.users.updateOne(
      { _id: user._id },
      {
        $set: {
          isVerified: true,
          isEmailVerified: true,
          emailVerifiedAt: now,
          verificationToken: null,
          verificationTokenExpiry: null,
          updatedAt: now,
        },
      } as any
    );

    // Activate adminProfile if present
    if (user.adminProfile) {
      await (collections.adminProfiles as any).updateOne(
        { _id: user.adminProfile },
        { $set: { status: 'active', updatedAt: now } }
      );
    }

    logAuthSuccess('ADMIN_EMAIL_VERIFIED', 'Admin account verified via link', user._id, { email: user.email });

    return res.json({
      success: true,
      email: user.email,
      role: user.role,
      mustChangePassword: userDoc.mustChangePassword ?? false,
    });
  } catch (error) {
    console.error('verify-email error:', error);
    return sendError(res, createError('INTERNAL_ERROR'));
  }
});

// ============================================================================
// POST /api/auth/change-password — changement de mot de passe (première connexion)
// ============================================================================
router.post('/change-password', authenticate, async (req: AuthRequest, res: Response) => {
  const { currentPassword, newPassword } = req.body;

  if (!newPassword || newPassword.length < 8) {
    return res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères' });
  }

  try {
    const collections = await getCollections();
    const user = await collections.users.findOne({ _id: req.user!.id });
    if (!user) return sendError(res, createError('USER_NOT_FOUND'));

    const userDoc = user as any;

    // Vérifier l'ancien mot de passe seulement si ce n'est pas une première connexion forcée
    if (!userDoc.mustChangePassword) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Mot de passe actuel requis' });
      }
      const valid = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!valid) return res.status(400).json({ error: 'Mot de passe actuel incorrect' });
    }

    // Refuser si identique au mot de passe temporaire
    const sameAsCurrent = await bcrypt.compare(newPassword, user.passwordHash);
    if (sameAsCurrent) {
      return res.status(400).json({ error: 'Le nouveau mot de passe doit être différent du mot de passe temporaire' });
    }

    await collections.users.updateOne(
      { _id: user._id },
      {
        $set: {
          passwordHash: await bcrypt.hash(newPassword, 12),
          mustChangePassword: false,
          updatedAt: new Date(),
        },
      } as any
    );

    // Génère un nouveau JWT sans le flag mustChangePassword (conserve adminRole + mustCompleteProfile si encore actif)
    const cpAdminPayload: Record<string, any> = {};
    if (req.user!.adminRole) {
      cpAdminPayload.adminProfileId = req.user!.adminProfileId;
      cpAdminPayload.adminRole = req.user!.adminRole;
      cpAdminPayload.permissions = req.user!.permissions ?? null;
      cpAdminPayload.parentAdminId = req.user!.parentAdminId ?? null;
    }
    if (userDoc.mustCompleteProfile) cpAdminPayload.mustCompleteProfile = true;
    const newCpToken = generateJWT(user._id, cpAdminPayload);

    logAuthSuccess('PASSWORD_CHANGED', 'Password changed successfully', user._id, { email: user.email });
    res.json({ success: true, message: 'Mot de passe modifié avec succès', token: newCpToken });
  } catch (error) {
    console.error('change-password error:', error);
    return sendError(res, createError('INTERNAL_ERROR'));
  }
});

// ============================================================================
// PATCH /api/auth/complete-profile-flag — marque mustCompleteProfile: false + sync adminProfile
// ============================================================================
router.patch('/complete-profile-flag', authenticate, async (req: AuthRequest, res: Response) => {
  const { firstName, lastName } = req.body;

  try {
    const collections = await getCollections();

    await collections.users.updateOne(
      { _id: req.user!.id },
      { $set: { mustCompleteProfile: false, updatedAt: new Date() } } as any
    );

    // Sync adminProfile si applicable
    if (req.user!.adminRole && (firstName || lastName)) {
      await (collections.adminProfiles as any).updateOne(
        { userId: req.user!.id },
        { $set: { firstName: firstName || '', lastName: lastName || '', updatedAt: new Date() } }
      );
    }

    // Génère un nouveau JWT sans aucun flag first-login (le profil est complet)
    const profAdminPayload: Record<string, any> = {};
    if (req.user!.adminRole) {
      profAdminPayload.adminProfileId = req.user!.adminProfileId;
      profAdminPayload.adminRole = req.user!.adminRole;
      profAdminPayload.permissions = req.user!.permissions ?? null;
      profAdminPayload.parentAdminId = req.user!.parentAdminId ?? null;
    }
    const newProfToken = generateJWT(req.user!.id, profAdminPayload);

    res.json({ success: true, token: newProfToken });
  } catch (error) {
    console.error('complete-profile-flag error:', error);
    return sendError(res, createError('INTERNAL_ERROR'));
  }
});

// ============================================================================
// GET /api/auth/google - Stub for frontend OAuth redirect
// ============================================================================
router.get('/google', (req: Request, res: Response) => {
  res.status(501).json({ error: 'Google OAuth is not configured on this backend.' });
});

// ============================================================================
// POST /api/auth/signup - Inscription avec OTP email
// PHASE 1: Créer l'utilisateur et envoyer OTP
// ============================================================================
router.post(
  '/signup',
  [
    body('email').isEmail().customSanitizer((v: string) => v.toLowerCase().trim()).withMessage('Valid email is required'),
    body('password').isString().isLength({ min: 8, max: 100 }).withMessage('Password must be 8-100 characters'),
    body('full_name').isString().trim().isLength({ min: 2 }).withMessage('Full name is required'),
    body('phone').optional().isString().trim().withMessage('Phone must be a valid string'),
    body('language').optional().isIn(['fr', 'en']).withMessage('Language must be fr or en'),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return sendError(res, createError('VALIDATION_ERROR', undefined, { errors: errors.array() }));
    }

    const { email, password, full_name, phone = '', language = 'en' } = req.body;

    // Valider email et mot de passe
    const emailVal = validateEmail(email);
    if (!emailVal.valid) {
      return sendError(res, createError('INVALID_EMAIL', emailVal.error));
    }

    const passwordVal = validatePassword(password);
    if (!passwordVal.valid) {
      return sendError(res, createError('WEAK_PASSWORD', passwordVal.error));
    }

    const nameVal = validateFullName(full_name);
    if (!nameVal.valid) {
      return sendError(res, createError('VALIDATION_ERROR', nameVal.error));
    }

    // Valider numéro de téléphone (optionnel)
    const phoneVal = validatePhone(phone);
    if (!phoneVal.valid) {
      return sendError(res, createError('INVALID_PHONE', phoneVal.error));
    }

    const [firstName, ...rest] = full_name.trim().split(' ');
    const lastName = rest.length > 0 ? rest.join(' ') : firstName;
    const normalizedPhone = phone ? normalizePhone(phone) : null;

    try {
      const collections = await getCollections();

      // Vérifier si l'email existe déjà
      const existingEmail = await collections.users.findOne({ email });
      if (existingEmail) {
        const existingRole = (existingEmail as any).role as string;
        if (['admin_super', 'admin_b', 'collaborator_c'].includes(existingRole)) {
          return sendError(res, createError('VALIDATION_ERROR', 'Cet email est déjà associé à un compte administrateur. Contactez votre administrateur pour accéder à la plateforme.'));
        }
        return sendError(res, createError('EMAIL_EXISTS'));
      }

      // Créer le nouvel utilisateur
      const userId = crypto.randomUUID();
      const passwordHash = await bcrypt.hash(password, 10);
      const now = new Date();

      const newUser = await collections.users.create({
        _id: userId,
        phone: normalizedPhone,
        email,
        firstName,
        lastName,
        location: 'Unknown',
        country: 'XX',
        language,
        passwordHash,
        isVerified: false,
        phoneVerifiedAt: null,
        isEmailVerified: false,
        emailVerifiedAt: null,
        balance: 0,
        pendingBalance: 0,
        status: 'active',
        role: 'user',
        hasUserProfile: true,
        interests: [],
        failedLoginAttempts: 0,
        emailOtpAttempts: 0,
        createdAt: now,
        updatedAt: now,
        xp: 0,
        level: 1,
        streak_days: 0,
        scores: {
          employability: 60,
          leadership: 55,
          digital: 65,
          communication: 60,
          entrepreneurship: 50,
          community: 55,
        },
        identity_labels: [],
        skills: [],
        goals: [],
        onboarded: false,
        badges: [],
        notifications: [],
      });

      // Générer et envoyer lien de validation par email
      const { token: validationToken, link: validationLink } = generateValidationLink(userId, email);
      
      console.log('📧 EMAIL VALIDATION LINK GENERATED');
      console.log(`   Email: ${email}`);
      console.log(`   Link: ${validationLink}`);
      console.log('');

      const emailResult = await sendValidationEmail({
        email,
        validationLink,
        firstName,
        language,
      });

      if (!emailResult.success) {
        logAuthError('EMAIL_VALIDATION_SEND_FAILED', 'Failed to send validation email', userId, { email });
        return sendError(res, createError('EMAIL_SEND_FAILED'));
      }

      logAuthSuccess('SIGNUP_SUCCESS', 'User registered, validation email sent', userId, { email });

      return res.status(201).json({
        success: true,
        message: language === 'fr' 
          ? 'Compte créé. Vérifiez votre email pour confirmer votre adresse.'
          : 'Account created. Check your email to confirm your address.',
        userId,
        email,
      });
    } catch (error) {
      // Handle MongoDB unique constraint errors
      if (error instanceof Error && (error as any).code === 11000) {
        const keyPattern = (error as any).keyPattern;
        if (keyPattern?.email) {
          logAuthError('REGISTER_FAILED', 'Email already registered', undefined, { email });
          return res.status(409).json({
            message: 'Adresse email déjà utilisée',
            code: 'EMAIL_EXISTS'
          });
        }
      }
      
      logAuthError('REGISTER_FAILED', 'Unexpected error during signup', undefined, {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      console.error('Auth signup error:', error);
      return sendError(res, createError('INTERNAL_ERROR'));
    }
  }
);

// ============================================================================
// POST /api/auth/validate-email-link - Valider l'email avec le lien
// Utilisé quand l'utilisateur clique sur le lien de validation
// ============================================================================
router.get(
  '/validate-email-link',
  async (req: Request, res: Response) => {
    const { token } = req.query;

    if (!token || typeof token !== 'string') {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Token is required',
        },
      });
    }

    try {
      const collections = await getCollections();

      // --- Chemin 1 : Token JWT signé (utilisateurs normaux) ---
      const validatedToken = verifyEmailValidationToken(token);
      if (validatedToken) {
        const user = await collections.users.findOne({ _id: validatedToken.userId });
        if (!user) {
          return sendError(res, createError('USER_NOT_FOUND'));
        }

        if (user.isEmailVerified) {
          const jwtToken = generateJWT(user._id);
          logAuthSuccess('EMAIL_ALREADY_VERIFIED', 'User email already verified', user._id, { email: user.email });
          return res.json({
            success: true,
            message: 'Email already verified',
            token: jwtToken,
            user: {
              id: user._id,
              email: user.email,
              firstName: user.firstName,
              lastName: user.lastName,
              language: user.language,
              isVerified: user.isVerified,
              isEmailVerified: true,
              role: user.role,
              onboarded: user.onboarded,
            },
            isAdmin: false,
          });
        }

        const now = new Date();
        await collections.users.updateOne(
          { _id: user._id },
          { $set: { isEmailVerified: true, emailVerifiedAt: now, isVerified: true, phoneVerifiedAt: now, updatedAt: now } }
        );

        const jwtToken = generateJWT(user._id);
        logAuthSuccess('EMAIL_LINK_VERIFIED', 'Email verified successfully via link', user._id, { email: user.email });

        return res.json({
          success: true,
          message: 'Email verified successfully. You are now logged in.',
          token: jwtToken,
          user: {
            id: user._id,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            language: user.language,
            isVerified: true,
            isEmailVerified: true,
            role: user.role,
            onboarded: user.onboarded || false,
          },
          isAdmin: false,
        });
      }

      // --- Chemin 2 : Token UUID stocké en base (comptes admin) ---
      const adminUser = await collections.users.findOne({ verificationToken: token } as any);
      if (!adminUser) {
        logAuthError('EMAIL_VALIDATION_TOKEN_INVALID', 'Invalid or expired validation token', undefined, {});
        return res.status(400).json({
          error: { code: 'TOKEN_INVALID', message: 'Lien de validation invalide ou expiré' },
        });
      }

      const adminDoc = adminUser as any;
      if (adminDoc.verificationTokenExpiry && adminDoc.verificationTokenExpiry < new Date()) {
        return res.status(400).json({
          error: { code: 'TOKEN_EXPIRED', message: 'Lien expiré. Utilisez le formulaire ci-dessous pour en recevoir un nouveau.' },
        });
      }

      if (adminUser.isEmailVerified) {
        // Email déjà vérifié (2e clic sur le lien, ou retour après interruption)
        // On génère un JWT COMPLET avec les flags first-login si encore en attente
        const adminProfile = await (collections.adminProfiles as any).findOne({ userId: adminUser._id }).lean() as any;
        const adminPayload: Record<string, any> = adminProfile ? {
          adminProfileId: adminProfile._id,
          adminRole: adminProfile.role,
          permissions: adminProfile.permissions ?? null,
          parentAdminId: adminProfile.parentAdminId ?? null,
        } : {};
        // Inclure les flags first-login s'ils sont encore actifs en base
        const alreadyFlagPayload: Record<string, any> = {};
        if (adminDoc.mustChangePassword) alreadyFlagPayload.mustChangePassword = true;
        if (adminDoc.mustCompleteProfile) alreadyFlagPayload.mustCompleteProfile = true;
        const jwtToken = generateJWT(adminUser._id, { ...adminPayload, ...alreadyFlagPayload });
        return res.json({
          success: true,
          message: 'Compte activé',
          token: jwtToken,
          user: {
            id: adminUser._id,
            email: adminUser.email,
            firstName: adminUser.firstName,
            lastName: adminUser.lastName,
            language: adminUser.language,
            isVerified: true,
            isEmailVerified: true,
            role: adminUser.role,
            onboarded: false,
            mustChangePassword: adminDoc.mustChangePassword ?? false,
            mustCompleteProfile: adminDoc.mustCompleteProfile ?? false,
          },
          isAdmin: true,
        });
      }

      const now = new Date();
      await collections.users.updateOne(
        { _id: adminUser._id },
        {
          $set: {
            isVerified: true,
            isEmailVerified: true,
            emailVerifiedAt: now,
            verificationToken: null,
            verificationTokenExpiry: null,
            updatedAt: now,
          },
        } as any
      );

      // Activer l'adminProfile
      if (adminUser.adminProfile) {
        await (collections.adminProfiles as any).updateOne(
          { _id: adminUser.adminProfile },
          { $set: { status: 'active', updatedAt: now } }
        );
      }

      // Construire le payload JWT avec les infos admin
      const adminProfile = await (collections.adminProfiles as any).findOne({ userId: adminUser._id }).lean() as any;
      const adminPayload: Record<string, any> = adminProfile ? {
        adminProfileId: adminProfile._id,
        adminRole: adminProfile.role,
        permissions: adminProfile.permissions ?? null,
        parentAdminId: adminProfile.parentAdminId ?? null,
      } : {};

      const flagPayload: Record<string, any> = {};
      if (adminDoc.mustChangePassword) flagPayload.mustChangePassword = true;
      if (adminDoc.mustCompleteProfile) flagPayload.mustCompleteProfile = true;

      const adminJwt = generateJWT(adminUser._id, { ...adminPayload, ...flagPayload });
      logAuthSuccess('ADMIN_EMAIL_VERIFIED', 'Admin account verified via link', adminUser._id, { email: adminUser.email });

      return res.json({
        success: true,
        message: 'Compte administrateur activé avec succès',
        token: adminJwt,
        user: {
          id: adminUser._id,
          email: adminUser.email,
          firstName: adminUser.firstName,
          lastName: adminUser.lastName,
          language: adminUser.language,
          isVerified: true,
          isEmailVerified: true,
          role: adminUser.role,
          onboarded: false,
          mustChangePassword: adminDoc.mustChangePassword ?? false,
          mustCompleteProfile: adminDoc.mustCompleteProfile ?? false,
        },
        isAdmin: true,
      });
    } catch (error) {
      logAuthError('EMAIL_VALIDATION_FAILED', 'Unexpected error during email validation', undefined, {
        token: token?.substring(0, 10) + '...',
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      console.error('Auth validate-email-link error:', error);
      return sendError(res, createError('INTERNAL_ERROR'));
    }
  }
);

// ============================================================================
// POST /api/auth/verify-email-otp - Vérifier le code OTP email (LEGACY)
// PHASE 2: Après signup, l'utilisateur vérifie l'OTP et obtient un token
// ============================================================================
router.post(
  '/verify-email-otp',
  [
    body('email').isEmail().customSanitizer((v: string) => v.toLowerCase().trim()).withMessage('Valid email is required'),
    body('otp').isString().isLength({ min: 4, max: 6 }).isNumeric().withMessage('OTP must be 4-6 digits'),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return sendError(res, createError('VALIDATION_ERROR', undefined, { errors: errors.array() }));
    }

    const { email, otp } = req.body;

    try {
      const collections = await getCollections();

      // Récupérer l'utilisateur
      const user = await collections.users.findOne({ email });
      if (!user) {
        return sendError(res, createError('USER_NOT_FOUND'));
      }

      // Si l'email est déjà vérifié, retourner un token
      if (user.isEmailVerified) {
        const token = generateJWT(user._id);
        return res.json({
          success: true,
          message: 'Email already verified',
          token,
          user: {
            id: user._id,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            language: user.language,
            isVerified: user.isVerified,
            isEmailVerified: true,
            role: user.role,
            onboarded: user.onboarded,
          },
        });
      }

      // Vérifier OTP email
      const otpVerifyResult = await verifyEmailOTP(email, otp);
      if (!otpVerifyResult.success) {
        logAuthError('EMAIL_OTP_VERIFY_FAILED', otpVerifyResult.error || 'Invalid OTP', user._id, { email });
        const code = otpVerifyResult.error?.includes('expired') ? 'OTP_EXPIRED' : 
                     otpVerifyResult.error?.includes('Too many') ? 'OTP_MAX_ATTEMPTS' : 'OTP_INVALID';
        return sendError(res, createError(code as any, otpVerifyResult.error));
      }

      // Marquer l'email comme vérifié
      const now = new Date();
      await collections.users.updateOne(
        { email },
        {
          $set: {
            isEmailVerified: true,
            emailVerifiedAt: now,
            isVerified: true,
            phoneVerifiedAt: now,
            updatedAt: now,
          },
        }
      );

      // Générer JWT token
      const token = generateJWT(user._id);

      logAuthSuccess('EMAIL_OTP_VERIFY_SUCCESS', 'Email verified successfully', user._id, { email });

      return res.json({
        success: true,
        message: 'Email verified successfully',
        token,
        user: {
          id: user._id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          language: user.language,
          isVerified: true,
          isEmailVerified: true,
          role: user.role,
          onboarded: user.onboarded || false,
        },
      });
    } catch (error) {
      logAuthError('EMAIL_OTP_VERIFY_FAILED', 'Unexpected error during email verification', undefined, {
        email,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      console.error('Auth verify-email-otp error:', error);
      return sendError(res, createError('INTERNAL_ERROR'));
    }
  }
);

// ============================================================================
// POST /api/auth/resend-verification — Renvoyer un lien de vérification (admin ou user)
// ============================================================================
router.post('/resend-verification', async (req: Request, res: Response) => {
  const { email } = req.body;
  if (!email || typeof email !== 'string') {
    return res.status(400).json({ error: 'Email requis' });
  }

  try {
    const collections = await getCollections();
    const user = await collections.users.findOne({ email: email.toLowerCase().trim() });

    // Toujours retourner le même message (sécurité — ne pas révéler si l'email existe)
    const safeResponse = { message: 'Si cet email est enregistré et non vérifié, un nouveau lien a été envoyé.' };

    if (!user || user.isEmailVerified) {
      return res.json(safeResponse);
    }

    const userDoc = user as any;
    const isAdmin = ['admin_super', 'admin_b', 'collaborator_c'].includes(String(user.role));

    if (isAdmin) {
      // Comptes admin : nouveau UUID stocké en base
      const newToken = randomUUID();
      const newExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      await collections.users.updateOne(
        { _id: user._id },
        { $set: { verificationToken: newToken, verificationTokenExpiry: newExpiry, updatedAt: new Date() } } as any
      );

      const verificationUrl = `${env.FRONTEND_URL || 'http://localhost:5173'}/auth/validate-email?token=${newToken}&role=admin`;
      await sendValidationEmail({
        email: user.email,
        validationLink: verificationUrl,
        firstName: userDoc.firstName || 'Admin',
        language: userDoc.language || 'fr',
      });
    } else {
      // Utilisateurs normaux : nouveau token JWT via le service existant
      const { generateValidationLink } = await import('../services/email-validation-token');
      const { link: validationLink } = generateValidationLink(user._id, user.email);
      await sendValidationEmail({
        email: user.email,
        validationLink,
        firstName: userDoc.firstName || '',
        language: userDoc.language || 'fr',
      });
    }

    logAuthSuccess('RESEND_VERIFICATION', 'Verification email resent', user._id, { email: user.email, isAdmin });
    return res.json(safeResponse);
  } catch (error) {
    console.error('resend-verification error:', error);
    return sendError(res, createError('INTERNAL_ERROR'));
  }
});

// ============================================================================
// POST /api/auth/resend-otp - Envoyer un nouveau code OTP par email
// ============================================================================
router.post(
  '/resend-otp',
  [body('email').isEmail().customSanitizer((v: string) => v.toLowerCase().trim()).withMessage('Valid email is required')],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return sendError(res, createError('VALIDATION_ERROR', undefined, { errors: errors.array() }));
    }

    const { email } = req.body;

    try {
      const collections = await getCollections();
      const user = await collections.users.findOne({ email });

      if (!user) {
        return sendError(res, createError('USER_NOT_FOUND'));
      }

      if (user.isEmailVerified) {
        return res.json({
          success: true,
          message: 'Email already verified',
        });
      }

      // Générer et envoyer OTP
      const otpResult = await createEmailOTP(email);
      const emailResult = await sendOTPEmail({
        email,
        otp: otpResult.code,
        language: user.language || 'en',
        expirationMinutes: 10,
      });

      if (!emailResult.success) {
        logAuthError('EMAIL_OTP_SEND_FAILED', 'Failed to send OTP email', user._id, { email });
        return sendError(res, createError('EMAIL_SEND_FAILED'));
      }

      console.log('📧 OTP RESENT');
      console.log(`   Email: ${email}`);
      console.log(`   OTP: ${otpResult.code}`);

      return res.json({
        success: true,
        message: 'OTP sent to your email',
        otpExpiresIn: '10 minutes',
      });
    } catch (error) {
      logAuthError('EMAIL_OTP_SEND_FAILED', 'Unexpected error while resending OTP', undefined, {
        email,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      return sendError(res, createError('INTERNAL_ERROR'));
    }
  }
);

// ============================================================================
// POST /api/auth/signin - Connexion avec email et mot de passe
// ============================================================================
// ============================================================================
// POST /api/auth/signin - Connexion avec email et mot de passe
// ============================================================================
router.post(
  '/signin',
  [
    body('email').isEmail().customSanitizer((v: string) => v.toLowerCase().trim()).withMessage('Valid email is required'),
    body('password').isString().withMessage('Password is required'),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return sendError(res, createError('VALIDATION_ERROR', undefined, { errors: errors.array() }));
    }

    const { email, password } = req.body;
    try {
      const collections = await getCollections();
      const user = await collections.users.findOne({ email });

      if (!user) {
        return sendError(res, createError('INVALID_CREDENTIALS'));
      }

      const passwordMatch = await bcrypt.compare(password, user.passwordHash);
      if (!passwordMatch) {
        await collections.users.updateOne(
          { _id: user._id },
          {
            $inc: { failedLoginAttempts: 1 },
            $set: { lastFailedLoginAt: new Date(), updatedAt: new Date() },
          }
        );
        return sendError(res, createError('INVALID_CREDENTIALS'));
      }

      if (user.status !== 'active') {
        return sendError(res, createError('ACCOUNT_SUSPENDED', `Your account is ${user.status}`));
      }

      // Si l'email n'est pas vérifié, retourner un message d'erreur avec userId pour que le frontend envoie OTP
      if (!user.isEmailVerified) {
        return res.status(403).json({
          error: {
            code: 'EMAIL_NOT_VERIFIED',
            message: 'Please verify your email to continue',
            details: {
              email: user.email,
              requiresOTP: true,
            },
          },
        });
      }

      // Include admin fields in JWT for admins (avoids extra DB query on each request)
      let adminPayload: Record<string, any> = {};
      const userRoleStr = (user as any).role as string;
      if (['admin_super', 'admin_b', 'collaborator_c'].includes(userRoleStr)) {
        const adminProfile = await (collections.adminProfiles as any).findOne({ userId: user._id }).lean() as any;
        if (adminProfile) {
          if (adminProfile.status === 'blocked') {
            return sendError(res, createError('ACCOUNT_SUSPENDED', 'Ce compte administrateur a été bloqué. Contactez votre administrateur.'));
          }
          adminPayload = {
            adminProfileId: adminProfile._id,
            adminRole: adminProfile.role,
            permissions: adminProfile.permissions ?? null,
            parentAdminId: adminProfile.parentAdminId ?? null,
          };
        }
      }

      const userDoc = user as any;
      const flagPayload: Record<string, any> = {};
      if (userDoc.mustChangePassword) flagPayload.mustChangePassword = true;
      if (userDoc.mustCompleteProfile) flagPayload.mustCompleteProfile = true;

      const token = generateJWT(user._id, { ...adminPayload, ...flagPayload });
      await collections.users.updateOne(
        { _id: user._id },
        {
          $set: {
            lastLoginAt: new Date(),
            failedLoginAttempts: 0,
            updatedAt: new Date(),
          },
        }
      );

      logAuthSuccess('LOGIN_SUCCESS', 'User signed in successfully', user._id, { email });

      return res.json({
        success: true,
        token,
        user: {
          id: user._id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          language: user.language,
          isVerified: user.isVerified,
          isEmailVerified: user.isEmailVerified,
          role: user.role,
          onboarded: user.onboarded || false,
          mustChangePassword: userDoc.mustChangePassword ?? false,
          mustCompleteProfile: userDoc.mustCompleteProfile ?? false,
          hasUserProfile: userDoc.hasUserProfile ?? (user.role === 'user'),
        },
      });
    } catch (error) {
      logAuthError('LOGIN_FAILED', 'Unexpected error during signin', undefined, {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      console.error('Auth signin error:', error);
      return sendError(res, createError('INTERNAL_ERROR'));
    }
  }
);

// ============================================================================
// POST /api/auth/activate-user-profile
// Permet à un compte admin d'activer un profil utilisateur sur la plateforme
// ============================================================================
router.post('/activate-user-profile', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user) return sendError(res, createError('UNAUTHORIZED'));

    const collections = await getCollections();
    const user = await collections.users.findOne({ _id: req.user.id });
    if (!user) return sendError(res, createError('USER_NOT_FOUND'));

    const userDoc = user as any;
    if (userDoc.hasUserProfile) {
      return res.status(409).json({ error: { code: 'ALREADY_ACTIVATED', message: 'Un profil utilisateur est déjà activé pour ce compte.' } });
    }

    if (!user.isEmailVerified) {
      return res.status(403).json({ error: { code: 'EMAIL_NOT_VERIFIED', message: 'Vous devez vérifier votre email avant d\'activer un profil utilisateur.' } });
    }

    await collections.users.updateOne({ _id: user._id }, { $set: { hasUserProfile: true, updatedAt: new Date() } });

    return res.json({ success: true, message: 'Profil utilisateur activé avec succès.' });
  } catch (error) {
    console.error('Activate user profile error:', error);
    return sendError(res, createError('INTERNAL_ERROR'));
  }
});

// ============================================================================
// GET /api/auth/me - Obtenir l'utilisateur actuellement authentifié
// ============================================================================
router.get('/me', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user) {
      return sendError(res, createError('UNAUTHORIZED'));
    }

    const collections = await getCollections();
    const user = await collections.users.findOne({ _id: req.user.id });
    if (!user) {
      return sendError(res, createError('USER_NOT_FOUND'));
    }

    const meDoc = user as any;
    return res.json({
      success: true,
      user: {
        id: user._id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        language: user.language,
        isVerified: user.isVerified,
        isEmailVerified: user.isEmailVerified,
        role: user.role,
        onboarded: user.onboarded || false,
        mustChangePassword: meDoc.mustChangePassword ?? false,
        mustCompleteProfile: meDoc.mustCompleteProfile ?? false,
        hasUserProfile: meDoc.hasUserProfile ?? (user.role === 'user'),
      },
    });
  } catch (error) {
    logAuthError('GET_ME_FAILED', 'Unexpected error fetching user', req.user?.id);
    console.error('Auth me error:', error);
    return sendError(res, createError('INTERNAL_ERROR'));
  }
});

// ============================================================================
// POST /api/auth/logout - Déconnexion (sans état)
// ============================================================================
router.post('/logout', authenticate, async (req: AuthRequest, res: Response) => {
  // La déconnexion est sans état - le client supprime simplement le token
  res.json({ success: true, message: 'Logged out successfully' });
});

// ============================================================================
// POST /api/auth/register - PHASE 1: Start Registration (Email OTP)
// ============================================================================
router.post(
  '/register',
  [
    body('phone').optional().isMobilePhone('any').withMessage('Invalid phone number'),
    body('firstName')
      .isString()
      .trim()
      .isLength({ min: 2, max: 50 })
      .withMessage('First name must be 2-50 characters'),
    body('lastName')
      .isString()
      .trim()
      .isLength({ min: 2, max: 50 })
      .withMessage('Last name must be 2-50 characters'),
    body('email')
      .isEmail()
      .customSanitizer((v: string) => v.toLowerCase().trim())
      .withMessage('Valid email is required'),
    body('password')
      .isString()
      .isLength({ min: 8, max: 100 })
      .withMessage('Password must be 8-100 characters'),
    body('location')
      .isString()
      .trim()
      .isLength({ min: 2, max: 100 })
      .withMessage('Location must be 2-100 characters'),
    body('country').isString().isLength({ min: 2, max: 2 }).withMessage('Country code must be 2 characters'),
    body('language').isIn(['fr', 'en']).withMessage('Language must be fr or en'),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      logAuthEvent({
        eventType: 'REGISTER_START',
        phone: req.body.phone,
        status: 'error',
        message: 'Validation failed',
        details: { errors: errors.array() },
      });
      return res.status(400).json({ errors: errors.array() });
    }

    const { phone, firstName, lastName, email, password, location, country, language } = req.body;
    const normalizedPhone = normalizePhone(phone);

    try {
      const collections = await getCollections();

      // Vérifier si l'email existe (phone is no longer unique)
      const existingEmail = await collections.users.findOne({ email });
      if (existingEmail) {
        logAuthWarning('REGISTER_START', 'Email already registered', undefined, { email });
        return res.status(409).json({ error: 'Email already registered' });
      }

      // Créer nouvel utilisateur avec isEmailVerified=false
      const userId = crypto.randomUUID();
      const passwordHash = await bcrypt.hash(password, 10);

      const newUser = await collections.users.create({
        _id: userId,
        phone: normalizedPhone || null,
        email,
        firstName,
        lastName,
        location,
        country,
        language,
        passwordHash,
        isVerified: false, // Phone verification (legacy, not used)
        isEmailVerified: false, // Email verification (primary)
        balance: 0,
        pendingBalance: 0,
        status: 'active',
        role: 'user',
        interests: [],
        failedLoginAttempts: 0,
        emailOtpAttempts: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      // Générer OTP email
      const otpResult = await createEmailOTP(email);

      console.log('📧 EMAIL OTP GENERATED');
      console.log(`   Email: ${email}`);
      console.log(`   OTP: ${otpResult.code}`);
      console.log(`   Expires: ${otpResult.expiresAt}`);

      // Envoyer OTP par email
      const emailResult = await sendOTPEmail({
        email,
        otp: otpResult.code,
        language,
        expirationMinutes: 10,
      });

      if (!emailResult.success) {
        logAuthError('EMAIL_OTP_SEND_FAILED', 'Failed to send OTP email', userId, {
          email,
          error: emailResult.error,
        });
        return res.status(500).json({ error: 'Failed to send verification code to email' });
      }

      logAuthSuccess('REGISTER_SUCCESS', 'User registered, OTP email sent', userId, {
        phone: normalizedPhone,
        email,
      });

      return res.status(201).json({
        success: true,
        message: 'Registration successful. Check your email for the verification code.',
        userId,
        email,
        emailSent: true,
        otpExpiresIn: '10 minutes',
      });
    } catch (error) {
      // Handle MongoDB unique constraint errors
      if (error instanceof Error && (error as any).code === 11000) {
        const keyPattern = (error as any).keyPattern;
        if (keyPattern?.email) {
          logAuthError('REGISTER_FAILED', 'Email already registered', undefined, { email });
          return res.status(409).json({
            error: 'Email already registered',
            code: 'EMAIL_EXISTS'
          });
        }
      }
      
      logAuthError('REGISTER_FAILED', 'Unexpected error during registration', undefined, {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      console.error('Auth register error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// ============================================================================
// POST /api/auth/verify-email - PHASE 2: Verify Email OTP (NEW)
// ============================================================================
router.post(
  '/verify-email',
  [
    body('email').isEmail().customSanitizer((v: string) => v.toLowerCase().trim()).withMessage('Valid email is required'),
    body('otp').isString().isLength({ min: 4, max: 6 }).isNumeric().withMessage('OTP must be 4-6 digits'),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      logAuthEvent({
        eventType: 'EMAIL_OTP_VERIFY_START',
        status: 'error',
        message: 'Validation failed',
        details: { errors: errors.array() },
      });
      return res.status(400).json({ errors: errors.array() });
    }

    const { email, otp } = req.body;

    try {
      const collections = await getCollections();

      // Récupérer l'utilisateur par email
      const user = await collections.users.findOne({ email });
      if (!user) {
        logAuthError('USER_NOT_FOUND', 'User not found', undefined, { email });
        return res.status(404).json({ error: 'User not found' });
      }

      // Vérifier OTP email
      const otpVerifyResult = await verifyEmailOTP(email, otp);
      if (!otpVerifyResult.success) {
        logAuthError('EMAIL_OTP_VERIFY_FAILED', otpVerifyResult.error || 'Invalid OTP', user._id, {
          email,
        });
        return res.status(400).json({ error: otpVerifyResult.error });
      }

      // Marquer l'utilisateur comme email vérifié
      const now = new Date();
      await collections.users.updateOne(
        { email },
        {
          $set: {
            isEmailVerified: true,
            emailVerifiedAt: now,
            isVerified: true, // Also set phone verification for backward compatibility
            phoneVerifiedAt: now,
            updatedAt: now,
          },
        }
      );

      // Générer JWT token
      const token = generateJWT(user._id);

      logAuthSuccess('EMAIL_OTP_VERIFY_SUCCESS', 'Email verified successfully', user._id, {
        email,
      });

      // Fetch updated user
      const updatedUser = await collections.users.findOne({ email });

      return res.json({
        success: true,
        message: 'Email verified successfully',
        token,
        user: {
          id: updatedUser?._id,
          phone: updatedUser?.phone,
          firstName: updatedUser?.firstName,
          lastName: updatedUser?.lastName,
          email: updatedUser?.email,
          language: updatedUser?.language,
          isVerified: true,
          isEmailVerified: true,
        },
      });
    } catch (error) {
      logAuthError('EMAIL_OTP_VERIFY_FAILED', 'Unexpected error during email OTP verification', undefined, {
        email,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      console.error('Auth verify-email error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// ============================================================================
// POST /api/auth/verify-phone - PHASE 2: Verify OTP (LEGACY - kept for backward compatibility)
// ============================================================================
router.post(
  '/verify-phone',
  [
    body('userId').isString().notEmpty().withMessage('userId is required'),
    body('otp').isString().isLength({ min: 4, max: 6 }).isNumeric().withMessage('OTP must be 4-6 digits'),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      logAuthEvent({
        eventType: 'OTP_VERIFY_START',
        status: 'error',
        message: 'Validation failed',
        details: { errors: errors.array() },
      });
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId, otp } = req.body;

    try {
      const collections = await getCollections();

      // Récupérer l'utilisateur
      const user = await collections.users.findOne({ _id: userId });
      if (!user) {
        logAuthError('USER_NOT_FOUND', 'User not found', userId);
        return res.status(404).json({ error: 'User not found' });
      }

      // Vérifier OTP
      const otpVerifyResult = await verifyOTP(userId, otp);
      if (!otpVerifyResult.success) {
        logAuthError('OTP_VERIFY_FAILED', otpVerifyResult.error || 'Invalid OTP', userId, {
          phone: user.phone,
        });
        return res.status(400).json({ error: otpVerifyResult.error });
      }

      // Marquer l'utilisateur comme vérifié
      const now = new Date();
      await collections.users.updateOne(
        { _id: userId },
        {
          $set: {
            isVerified: true,
            phoneVerifiedAt: now,
            updatedAt: now,
          },
        }
      );

      // Générer JWT token
      const token = generateJWT(userId);

      logAuthSuccess('OTP_VERIFY_SUCCESS', 'Phone verified successfully', userId, {
        phone: user.phone,
      });

      return res.json({
        message: 'Phone verified successfully',
        token,
        user: {
          id: user._id,
          phone: user.phone,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          language: user.language,
          isVerified: true,
        },
      });
    } catch (error) {
      logAuthError('OTP_VERIFY_FAILED', 'Unexpected error during OTP verification', userId, {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      console.error('Auth verify-phone error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// ============================================================================
// POST /api/auth/login - DEPRECATED: Use /signin instead
// ============================================================================
// Phone field is no longer unique. Use /signin with email instead.
router.post(
  '/login',
  [
    body('phone').isMobilePhone('any').withMessage('Invalid phone number'),
    body('password')
      .isString()
      .isLength({ min: 1 })
      .withMessage('Password is required'),
  ],
  async (req: Request, res: Response) => {
    // Phone-based login is no longer supported
    return res.status(400).json({
      error: 'Phone-based login is deprecated. Please use /auth/signin with email instead.',
      code: 'DEPRECATED_ENDPOINT'
    });
  }
);

// ============================================================================
// POST /api/auth/resend-email-otp - Resend Email OTP Code (NEW)
// ============================================================================
router.post(
  '/resend-email-otp',
  [body('email').isEmail().customSanitizer((v: string) => v.toLowerCase().trim()).withMessage('Valid email is required')],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { email } = req.body;

    try {
      const collections = await getCollections();

      // Récupérer l'utilisateur
      const user = await collections.users.findOne({ email });
      if (!user) {
        logAuthError('USER_NOT_FOUND', 'User not found for email OTP resend', undefined, { email });
        return res.status(404).json({ error: 'User not found' });
      }

      // Vérifier si déjà vérifié
      if (user.isEmailVerified) {
        logAuthSuccess('RESEND_EMAIL_OTP', 'Email already verified', user._id, { email });
        return res.status(400).json({ error: 'Email already verified' });
      }

      // Générer nouvel OTP email
      const otpResult = await createEmailOTP(email);

      console.log('📧 EMAIL OTP RESENT');
      console.log(`   Email: ${email}`);
      console.log(`   OTP: ${otpResult.code}`);

      // Envoyer OTP par email
      const emailResult = await sendOTPEmail({
        email,
        otp: otpResult.code,
        language: user.language,
        expirationMinutes: 10,
      });

      if (!emailResult.success) {
        logAuthError('EMAIL_OTP_SEND_FAILED', 'Failed to send OTP email on resend', user._id, {
          email,
        });
        return res.status(500).json({ error: 'Failed to send verification code' });
      }

      logAuthSuccess('RESEND_EMAIL_OTP', 'New OTP email sent', user._id, { email });

      return res.json({
        success: true,
        message: 'New verification code sent to your email',
        otpExpiresIn: '10 minutes',
      });
    } catch (error) {
      logAuthError('RESEND_EMAIL_OTP', 'Unexpected error during email OTP resend', undefined, {
        email,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      console.error('Auth resend-email-otp error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// ============================================================================
// POST /api/auth/resend-otp - Resend OTP Code (LEGACY - Phone OTP)
// ============================================================================
router.post(
  '/resend-otp',
  [body('userId').isString().notEmpty().withMessage('userId is required')],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { userId } = req.body;

    try {
      const collections = await getCollections();

      // Récupérer l'utilisateur
      const user = await collections.users.findOne({ _id: userId });
      if (!user) {
        logAuthError('USER_NOT_FOUND', 'User not found for OTP resend', userId);
        return res.status(404).json({ error: 'User not found' });
      }

      // Vérifier si déjà vérifié
      if (user.isVerified) {
        logAuthWarning('RESEND_OTP', 'User already verified', userId, { phone: user.phone });
        return res.status(400).json({ error: 'User already verified' });
      }

      // Générer nouvel OTP
      const otpResult = await createOTP(userId);

      // Envoyer SMS
      const smsResult = await sendOTPSMS({
        phoneNumber: user.phone ?? '',
        otp: otpResult.code,
        language: user.language,
        expirationMinutes: 10,
      });

      if (!smsResult.success) {
        logAuthError('OTP_SEND_FAILED', 'Failed to send OTP SMS on resend', userId, {
          phone: user.phone,
        });
        return res.status(500).json({ error: 'Failed to send verification code' });
      }

      logAuthSuccess('RESEND_OTP', 'New OTP sent', userId, { phone: user.phone });

      return res.json({
        message: 'New verification code sent to your phone',
        otpExpiresIn: '10 minutes',
      });
    } catch (error) {
      logAuthError('RESEND_OTP', 'Unexpected error during OTP resend', userId, {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      console.error('Auth resend-otp error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// ============================================================================
// POST /api/auth/logout - Logout User
// ============================================================================
router.post('/logout', (req: AuthRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  logAuthSuccess('LOGOUT', 'User logged out', req.user.id);

  // Note: JWT is stateless, so logout is handled on client-side by removing token
  // In production, you might want to blacklist tokens in Redis
  return res.json({ message: 'Logged out successfully' });
});

// ============================================================================
// POST /api/auth/forgot-password - Initier la réinitialisation de mot de passe
// ============================================================================
router.post(
  '/forgot-password',
  [
    body('email_or_phone').isString().trim().withMessage('Email or phone is required'),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return sendError(res, createError('VALIDATION_ERROR', undefined, { errors: errors.array() }));
    }

    const { email_or_phone } = req.body;
    const normalizedInput = email_or_phone.toLowerCase().trim();

    try {
      const collections = await getCollections();

      // Chercher l'utilisateur par email ou téléphone
      let user = await collections.users.findOne({ email: normalizedInput });
      if (!user && normalizedInput.replace(/\s+/g, '').match(/^\d{1,15}$/)) {
        const normalizedPhone = normalizedInput.replace(/\s+/g, '');
        user = await collections.users.findOne({ phone: normalizedPhone });
      }

      // Ne pas révéler si le compte existe ou non (sécurité)
      if (!user) {
        logAuthWarning('FORGOT_PASSWORD_FAILED', 'User not found', undefined, { email_or_phone });
        return res.json({
          success: true,
          message: 'Si ce compte existe, un email de réinitialisation a été envoyé.',
        });
      }

      // Générer le lien de réinitialisation
      const { token: resetToken, link: resetLink } = generatePasswordResetLink(user._id, user.email);

      // Sauvegarder le token dans la base de données
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 60 * 60 * 1000); // 1 heure

      await collections.users.updateOne(
        { _id: user._id },
        {
          $set: {
            passwordResetToken: resetToken,
            passwordResetExpiresAt: expiresAt,
            updatedAt: now,
          },
        }
      );

      // Envoyer l'email
      const emailResult = await sendPasswordResetEmail({
        email: user.email,
        resetLink,
        firstName: user.firstName,
        language: user.language || 'fr',
      });

      if (!emailResult.success) {
        logAuthError('PASSWORD_RESET_EMAIL_FAILED', 'Failed to send password reset email', user._id, {
          email: user.email,
        });
        return res.status(500).json({
          success: false,
          message: 'Erreur lors de l\'envoi de l\'email. Veuillez réessayer.',
        });
      }

      logAuthSuccess('FORGOT_PASSWORD_INITIATED', 'Password reset email sent', user._id, {
        email: user.email,
      });

      return res.json({
        success: true,
        message: 'Un email de réinitialisation a été envoyé à votre adresse email.',
      });
    } catch (error) {
      logAuthError('FORGOT_PASSWORD_ERROR', 'Unexpected error during forgot password', undefined, {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      console.error('Auth forgot-password error:', error);
      return sendError(res, createError('INTERNAL_ERROR'));
    }
  }
);

// ============================================================================
// GET /api/auth/validate-reset-password - Valider et rediriger vers le formulaire
// ============================================================================
router.get('/validate-reset-password', async (req: Request, res: Response) => {
  const { token } = req.query;

  if (!token || typeof token !== 'string') {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Token is required',
      },
    });
  }

  try {
    const collections = await getCollections();

    // Vérifier et décoder le token
    const validatedToken = verifyPasswordResetToken(token);
    if (!validatedToken) {
      logAuthError('PASSWORD_RESET_TOKEN_INVALID', 'Invalid or expired reset token', undefined, {});
      return res.status(400).json({
        error: {
          code: 'TOKEN_INVALID',
          message: 'Reset link is invalid or has expired',
        },
      });
    }

    // Récupérer l'utilisateur
    const user = await collections.users.findOne({ _id: validatedToken.userId });
    if (!user) {
      return sendError(res, createError('USER_NOT_FOUND'));
    }

    // Vérifier que le token correspond à celui sauvegardé
    if (user.passwordResetToken !== token) {
      logAuthError('PASSWORD_RESET_TOKEN_MISMATCH', 'Reset token mismatch', user._id, {});
      return res.status(400).json({
        error: {
          code: 'TOKEN_INVALID',
          message: 'Reset link is no longer valid',
        },
      });
    }

    // Vérifier l'expiration
    if (!user.passwordResetExpiresAt || user.passwordResetExpiresAt < new Date()) {
      logAuthError('PASSWORD_RESET_TOKEN_EXPIRED', 'Reset token expired', user._id, {});
      return res.status(400).json({
        error: {
          code: 'TOKEN_EXPIRED',
          message: 'Reset link has expired. Please request a new one.',
        },
      });
    }

    // Token est valide, rediriger vers le frontend avec le token
    const resetPageUrl = `${env.FRONTEND_URL || 'http://localhost:5173'}/auth/reset-password?token=${encodeURIComponent(token)}`;
    return res.redirect(resetPageUrl);
  } catch (error) {
    logAuthError('PASSWORD_RESET_VALIDATION_FAILED', 'Unexpected error during reset validation', undefined, {
      token: typeof token === 'string' ? token.substring(0, 10) + '...' : '',
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    console.error('Auth validate-reset-password error:', error);
    return res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
    });
  }
});

// ============================================================================
// POST /api/auth/reset-password - Réinitialiser le mot de passe
// ============================================================================
router.post(
  '/reset-password',
  [
    body('token').isString().trim().withMessage('Token is required'),
    body('new_password').isString().isLength({ min: 8, max: 100 }).withMessage('Password must be 8-100 characters'),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return sendError(res, createError('VALIDATION_ERROR', undefined, { errors: errors.array() }));
    }

    const { token, new_password } = req.body;

    // Valider le mot de passe
    const passwordVal = validatePassword(new_password);
    if (!passwordVal.valid) {
      return sendError(res, createError('WEAK_PASSWORD', passwordVal.error));
    }

    try {
      const collections = await getCollections();

      // Vérifier et décoder le token
      const validatedToken = verifyPasswordResetToken(token);
      if (!validatedToken) {
        logAuthError('PASSWORD_RESET_TOKEN_INVALID', 'Invalid or expired reset token', undefined, {});
        return res.status(400).json({
          error: {
            code: 'TOKEN_INVALID',
            message: 'Reset link is invalid or has expired',
          },
        });
      }

      // Récupérer l'utilisateur
      const user = await collections.users.findOne({ _id: validatedToken.userId });
      if (!user) {
        return sendError(res, createError('USER_NOT_FOUND'));
      }

      // Vérifier que le token correspond à celui sauvegardé
      if (user.passwordResetToken !== token) {
        logAuthError('PASSWORD_RESET_TOKEN_MISMATCH', 'Reset token mismatch', user._id, {});
        return res.status(400).json({
          error: {
            code: 'TOKEN_INVALID',
            message: 'Reset link is no longer valid',
          },
        });
      }

      // Vérifier l'expiration
      if (!user.passwordResetExpiresAt || user.passwordResetExpiresAt < new Date()) {
        logAuthError('PASSWORD_RESET_TOKEN_EXPIRED', 'Reset token expired', user._id, {});
        return res.status(400).json({
          error: {
            code: 'TOKEN_EXPIRED',
            message: 'Reset link has expired. Please request a new one.',
          },
        });
      }

      // Hacher le nouveau mot de passe
      const passwordHash = await bcrypt.hash(new_password, 10);
      const now = new Date();

      // Mettre à jour le mot de passe et nettoyer les tokens
      await collections.users.updateOne(
        { _id: user._id },
        {
          $set: {
            passwordHash,
            passwordResetToken: null,
            passwordResetExpiresAt: null,
            failedLoginAttempts: 0,
            lastFailedLoginAt: null,
            updatedAt: now,
          },
        }
      );

      logAuthSuccess('PASSWORD_RESET_SUCCESS', 'Password reset successfully', user._id, {
        email: user.email,
      });

      return res.json({
        success: true,
        message: 'Mot de passe réinitialisé avec succès. Veuillez vous connecter avec votre nouveau mot de passe.',
      });
    } catch (error) {
      logAuthError('PASSWORD_RESET_FAILED', 'Unexpected error during password reset', undefined, {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      console.error('Auth reset-password error:', error);
      return sendError(res, createError('INTERNAL_ERROR'));
    }
  }
);

// ============================================================================
// Helpers
// ============================================================================

function logAuthWarning(
  eventType: 'REGISTER_START' | 'LOGIN_FAILED' | 'ACCOUNT_SUSPENDED' | 'RESEND_OTP' | 'LOGIN_UNVERIFIED' | 'FORGOT_PASSWORD_FAILED',
  message: string,
  userId: string | undefined,
  details?: Record<string, any>
) {
  logAuthEvent({
    eventType,
    userId,
    status: 'warning',
    message,
    details,
  });
}

export { router as authRoutes };
