import mongoose from 'mongoose';
import { randomUUID } from 'crypto';
import { UserDoc, SurveyDoc, SurveyResponseDoc, TransactionDoc, ReportDoc, OpportunityDoc, OpportunityInteractionDoc } from './types';

// User Schema
export const userSchema = new mongoose.Schema<UserDoc>({
  _id: { type: String, default: () => randomUUID() },
  phone: { type: String, trim: true, default: null },
  email: { type: String, unique: true, required: true, lowercase: true, trim: true, index: true }, // Only email is unique
  firstName: { type: String, required: true },
  lastName: { type: String, required: true },
  location: { type: String, required: true },
  country: { type: String, default: '' },
  language: { type: String, enum: ['fr', 'en'], required: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['user', 'admin_super', 'admin_b', 'collaborator_c'], default: 'user' },
  adminProfile: { type: String, ref: 'AdminProfile', default: null }, // ref vers AdminProfile si admin/collaborateur
  interests: { type: [String], default: [] },
  xp: { type: Number, default: 0 },
  level: { type: Number, default: 1 },
  streak_days: { type: Number, default: 0 },
  scores: {
    employability: { type: Number, default: 60 },
    leadership: { type: Number, default: 55 },
    digital: { type: Number, default: 65 },
    communication: { type: Number, default: 60 },
    entrepreneurship: { type: Number, default: 50 },
    community: { type: Number, default: 55 },
  },
  identity_labels: { type: [String], default: [] },
  skills: { type: [String], default: [] },
  goals: { type: [String], default: [] },
  onboarded: { type: Boolean, default: false },
  badges: { type: [String], default: [] },
  notifications: {
    type: [
      {
        id: String,
        title: String,
        body: { type: String, default: null },
        kind: String,
        data: mongoose.Schema.Types.Mixed,
        read_at: { type: Date, default: null },
        created_at: { type: Date, default: Date.now },
      },
    ],
    default: [],
  },
  payoutMethods: {
    type: [
      {
        id: String,
        method_type: String,
        details: mongoose.Schema.Types.Mixed,
        is_default: Boolean,
        created_at: { type: Date, default: Date.now },
      },
    ],
    default: [],
  },
  
  // Phone verification (legacy - kept for backward compatibility)
  isVerified: { type: Boolean, default: false, index: true },
  phoneVerifiedAt: { type: Date, default: null },
  otpCode: { type: String, default: null },
  otpExpiresAt: { type: Date, default: null },
  otpAttempts: { type: Number, default: 0 },
  otpLastAttemptAt: { type: Date, default: null },
  
  // Email verification (NEW - primary OTP method)
  isEmailVerified: { type: Boolean, default: false, index: true },
  emailVerifiedAt: { type: Date, default: null },
  emailOtpCode: { type: String, default: null }, // Hashed OTP
  emailOtpExpiresAt: { type: Date, default: null },
  emailOtpAttempts: { type: Number, default: 0 },
  emailOtpLastAttemptAt: { type: Date, default: null },
  
  // Password Reset
  passwordResetToken: { type: String, default: null },
  passwordResetExpiresAt: { type: Date, default: null },
  
  // Wallet/Finance
  balance: { type: Number, default: 0, min: 0 },
  pendingBalance: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ['active', 'suspended', 'inactive'], default: 'active' },
  
  // Profile Data
  avatarUrl: { type: String, default: null },
  cvUrl: { type: String, default: null },
  bio: { type: String, default: '' },
  industries: { type: [String], default: [] },
  causes: { type: [String], default: [] },
  social_links: {
    linkedin: { type: String, default: null },
    github: { type: String, default: null },
    behance: { type: String, default: null },
    website: { type: String, default: null },
  },
  video_intro_url: { type: String, default: null },
  visibility: { type: String, enum: ['public', 'recruiters', 'private'], default: 'public' },
  profileCompletion: { type: Number, default: 0, min: 0, max: 100 },
  
  // AI Coach Personalization
  aiSummary: { type: String, default: '' }, // Résumé IA du profil pour personnalisation (max 25 mots)
  aiSummaryUpdatedAt: { type: Date, default: null },
  
  // Personal Information (Enhanced)
  preferred_name: { type: String, default: null },
  gender: { type: String, enum: ['male', 'female', null], default: null },
  date_of_birth: { type: Date, default: null },
  nationality: { type: String, default: null },
  residence_country: { type: String, default: null },
  city: { type: String, default: null },
  languages_spoken: { type: [String], default: [] },
  preferred_language: { type: String, default: null },
  willing_to_relocate: { type: Boolean, default: false },
  remote_available: { type: Boolean, default: true },
  dream_career: { type: String, default: null },
  future_vision: { type: String, default: null },
  personality_insights: { type: mongoose.Schema.Types.Mixed, default: null },
  readiness: { type: mongoose.Schema.Types.Mixed, default: null },
  cvStoragePath: { type: String, default: null },
  cvGeneratedAt: { type: Date, default: null },
  cvDailyCount: { type: Number, default: 0 },
  cvDailyResetDate: { type: String, default: null },
  lastProfileImportAt: { type: Date, default: null },
  lastAiInsightsAt: { type: Date, default: null },

  // Public profile slug (unique URL identifier)
  profileSlug: { type: String, default: null, index: { unique: true, sparse: true } },

  // First-login flags (admin accounts created via script)
  mustChangePassword: { type: Boolean, default: false },
  mustCompleteProfile: { type: Boolean, default: false },
  mustAcceptTerms: { type: Boolean, default: false },
  hasUserProfile: { type: Boolean, default: false },

  // Link-based email verification (used for admin account creation)
  verificationToken: { type: String, default: null },
  verificationTokenExpiry: { type: Date, default: null },

  // Security & Tracking
  lastLoginAt: { type: Date, default: null },
  lastActivityAt: { type: Date, default: null },
  failedLoginAttempts: { type: Number, default: 0 },
  lastFailedLoginAt: { type: Date, default: null },
  
  createdAt: { type: Date, default: Date.now, index: true },
  updatedAt: { type: Date, default: Date.now },
});

// Survey Schema
export const surveySchema = new mongoose.Schema<SurveyDoc>({
  _id: { type: String, default: () => randomUUID() },
  title: { type: String, default: '' },
  description: { type: String, default: '' },
  reward: { type: Number, default: 0, min: 0 },
  questions: [{
    id: String,
    text: String,
    text_fr: String,
    text_en: String,
    options: [String],
  }],
  isActive: { type: Boolean, default: true },
  // Multilingual admin fields
  title_fr: { type: String, default: null },
  title_en: { type: String, default: null },
  description_fr: { type: String, default: null },
  description_en: { type: String, default: null },
  reward_xp: { type: Number, default: null },
  active: { type: Boolean, default: true },
  // Access & collection rules
  is_public: { type: Boolean, default: true },
  is_anonymous: { type: Boolean, default: true },
  age_min: { type: Number, default: null },
  age_max: { type: Number, default: null },
  gender_restriction: { type: String, enum: ['male', 'female', null], default: null },
  createdBy: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Survey Response Schema
export const surveyResponseSchema = new mongoose.Schema<SurveyResponseDoc>({
  _id: { type: String, default: () => randomUUID() },
  surveyId: { type: String, required: true },
  surveyTitle: { type: String },
  userId: { type: String, default: null },
  answers: { type: mongoose.Schema.Types.Mixed, required: true },
  reward: { type: Number, default: 0 },
  ip_hash: { type: String, default: null },
  respondent_name: { type: String, default: null },
  respondent_firstname: { type: String, default: null },
  respondent_email: { type: String, default: null },
  respondent_phone: { type: String, default: null },
  pulse_id: { type: String, default: null },
  question_id: { type: String, default: null },
  option_id: { type: String, default: null },
  survey_updated_at: { type: Date, default: null },
  updatedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
});

// Transaction Schema
export const transactionSchema = new mongoose.Schema<TransactionDoc>({
  _id: { type: String, default: () => randomUUID() },
  userId: { type: String, required: true },
  type: { type: String, enum: ['reward', 'withdraw'], required: true },
  label: { type: String, required: true },
  amount: { type: Number, required: true },
  createdAt: { type: Date, default: Date.now },
});

// Report Schema
export const reportSchema = new mongoose.Schema<ReportDoc>({
  _id: { type: String, default: () => randomUUID() },
  title: { type: String, required: true },
  reportedBy: { type: String, required: true },
  category: { type: String, enum: ['security', 'conflict', 'community'], required: true },
  description: { type: String, required: true },
  location: { type: String, default: null },
  targetId: { type: String, default: null },
  status: { type: String, enum: ['open', 'investigating', 'resolved', 'dismissed'], default: 'open' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Opportunity Schema
export const opportunitySchema = new mongoose.Schema<OpportunityDoc>({
  _id: { type: String, default: () => randomUUID() },
  title: { type: String, default: '' },
  title_fr: { type: String, default: '' },
  title_en: { type: String, default: '' },
  organization: { type: String, default: '' },
  type: { type: String, default: 'other' },
  location: { type: String, default: '' },
  remote: { type: Boolean, default: false },
  deadline: { type: String, default: '' },
  description: { type: String, default: '' },
  description_fr: { type: String, default: '' },
  description_en: { type: String, default: '' },
  link: { type: String, default: '' },
  emoji: { type: String, default: '' },
  skills: { type: [String], default: [] },
  country: { type: String, default: '' },
  languages: { type: [String], default: [] },
  requirements: { type: [String], default: [] },
  benefits: { type: [String], default: [] },
  tags: { type: [String], default: [] },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  views_count: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Opportunity Interaction Schema
export const opportunityInteractionSchema = new mongoose.Schema<OpportunityInteractionDoc>({
  _id: { type: String, default: () => randomUUID() },
  userId: { type: String, required: true },
  opportunityId: { type: String, required: true },
  status: { type: String, enum: ['viewed', 'saved', 'applied'], required: true },
  updatedAt: { type: Date, default: Date.now },
});

// Education Schema
export const educationSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  userId: { type: String, required: true, index: true },
  school: { type: String, required: true },
  field: { type: String, required: true },
  degree: { type: String, required: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, default: null },
  currentlyStudying: { type: Boolean, default: false },
  description: { type: String, default: '' },
  country: { type: String, default: null },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Certification Schema
export const certificationSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  userId: { type: String, required: true, index: true },
  title: { type: String, required: true },
  issuer: { type: String, required: true },
  issueDate: { type: Date, required: true },
  expirationDate: { type: Date, default: null },
  url: { type: String, default: '' },
  credentialId: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Experience Schema
export const experienceSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  userId: { type: String, required: true, index: true },
  company: { type: String, required: true },
  title: { type: String, required: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, default: null },
  currentlyWorking: { type: Boolean, default: false },
  description: { type: String, default: '' },
  location: { type: String, default: '' },
  kind: { type: String, default: 'job' },
  impact: { type: String, default: '' },
  teamSize: { type: Number, default: null },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Skill Schema
export const skillSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  userId: { type: String, required: true, index: true },
  name: { type: String, required: true },
  category: { type: String, default: 'other' },
  level: { type: Number, default: 2 },
  endorsements: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Portfolio Item Schema
export const portfolioSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  userId: { type: String, required: true, index: true },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  url: { type: String, default: '' },
  imageUrl: { type: String, default: '' },
  tags: { type: [String], default: [] },
  kind: { type: String, default: 'project' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Badge Schema
export const badgeSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  userId: { type: String, required: true, index: true },
  badgeId: { type: String, required: true },
  name_fr: { type: String, required: true },
  name_en: { type: String, required: true },
  icon: { type: String, default: '' },
  awardedAt: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now },
});

// XP Event Schema
export const xpEventSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  userId: { type: String, required: true, index: true },
  type: { type: String, required: true },
  amount: { type: Number, required: true },
  label: { type: String, required: true },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  createdAt: { type: Date, default: Date.now },
});

// Institution Schema
export const institutionSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  name: { type: String, required: true, unique: true, index: true },
  description: { type: String, default: '' },
  website: { type: String, default: null },
  country: { type: String, default: null },
  type: { type: String, enum: ['university', 'school', 'ngo', 'company', 'government', 'research', 'other'], default: 'other' },
  verified: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// ─── Admin Profile Schema ────────────────────────────────────────────────────
export const adminProfileSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  userId: { type: String, required: true, unique: true, ref: 'User', index: true },
  email: { type: String, required: true },
  firstName: { type: String, default: '' },
  lastName: { type: String, default: '' },
  role: {
    type: String,
    enum: ['super_admin', 'admin_b', 'collaborator_c'],
    required: true,
  },

  // Hiérarchie (pour collaborator_c uniquement)
  parentAdminId: { type: String, ref: 'AdminProfile', default: null }, // admin B responsable
  createdBy: { type: String, ref: 'AdminProfile', default: null },     // qui a créé ce profil

  // Droits (null = pleins droits pour super_admin et admin_b)
  permissions: {
    type: String,
    enum: ['editor', 'reader', null],
    default: null,
  },

  status: { type: String, enum: ['active', 'blocked', 'pending'], default: 'active' },

  lastLoginAt: { type: Date, default: null },
  lastLoginIp: { type: String, default: null },

  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// ─── Badge Catalog Schema (admin-managed badge types) ───────────────────────
export const badgeCatalogSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  name_fr: { type: String, required: true },
  name_en: { type: String, required: true },
  description_fr: { type: String, default: '' },
  description_en: { type: String, default: '' },
  icon: { type: String, default: null },
  xp_required: { type: Number, default: 0 },
  category: { type: String, enum: ['achievement', 'milestone', 'skill', 'community', 'special'], default: 'achievement' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// ─── Rewards Ledger Schema (monetary rewards, separate from XP transactions) ──
export const rewardsLedgerSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  userId: { type: String, required: true, ref: 'User', index: true },
  amount: { type: Number, required: true },
  currency: { type: String, default: 'XOF' },
  type: { type: String, enum: ['prize', 'bonus', 'grant', 'compensation'], default: 'prize' },
  reason: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'paid', 'cancelled'], default: 'pending' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// ─── Platform Settings Schema (feature flags, runtime toggles) ──────────────
export const platformSettingSchema = new mongoose.Schema({
  _id: { type: String },          // key, e.g. "rewards_enabled"
  value: { type: mongoose.Schema.Types.Mixed, required: true },
  updatedAt: { type: Date, default: Date.now },
}, { _id: false });

// ─── Admin Action Log Schema ─────────────────────────────────────────────────
export const adminActionLogSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  adminId: { type: String, required: true, ref: 'AdminProfile', index: true },
  adminRole: { type: String, required: true },
  action: { type: String, required: true },        // ex: "create_user", "block_admin_b"
  targetType: { type: String, default: null },     // ex: "user", "admin_b", "opportunity"
  targetId: { type: String, default: null },
  details: { type: mongoose.Schema.Types.Mixed, default: {} },
  ip: { type: String, default: null },
  createdAt: { type: Date, default: Date.now, index: true },
});
