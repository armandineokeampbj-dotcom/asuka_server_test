import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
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

const generateJWT = (userId: string, expiresIn: string = '7d'): string => {
  if (!env.JWT_SECRET) {
    throw new Error('JWT_SECRET not configured');
  }
  const secret: string = env.JWT_SECRET;
  return jwt.sign({ id: userId }, secret, { expiresIn } as any);
};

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
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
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

      // Vérifier et décoder le token
      const validatedToken = verifyEmailValidationToken(token);
      if (!validatedToken) {
        logAuthError('EMAIL_VALIDATION_TOKEN_INVALID', 'Invalid or expired validation token', undefined, {});
        return res.status(400).json({
          error: {
            code: 'TOKEN_INVALID',
            message: 'Validation link is invalid or has expired',
          },
        });
      }

      // Récupérer l'utilisateur
      const user = await collections.users.findOne({ _id: validatedToken.userId });
      if (!user) {
        return sendError(res, createError('USER_NOT_FOUND'));
      }

      // Si l'email est déjà vérifié, retourner un token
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
        });
      }

      // Marquer l'email comme vérifié
      const now = new Date();
      await collections.users.updateOne(
        { _id: user._id },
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
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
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
// POST /api/auth/resend-otp - Envoyer un nouveau code OTP par email
// ============================================================================
router.post(
  '/resend-otp',
  [body('email').isEmail().normalizeEmail().withMessage('Valid email is required')],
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
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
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

      const token = generateJWT(user._id);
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
      .normalizeEmail()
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
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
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
  [body('email').isEmail().normalizeEmail().withMessage('Valid email is required')],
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

    try {
      const collections = await getCollections();

      // Chercher l'utilisateur par email ou téléphone
      let user = await collections.users.findOne({ email: email_or_phone });
      if (!user && email_or_phone.replace(/\s+/g, '').match(/^\d{1,15}$/)) {
        const normalizedPhone = email_or_phone.replace(/\s+/g, '').trim();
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
