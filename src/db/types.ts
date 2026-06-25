export interface UserDoc {
  _id: string;
  phone?: string;
  email: string;
  firstName: string;
  lastName: string;
  location: string;
  country: string;
  language: 'fr' | 'en';
  passwordHash: string;
  role: 'user' | 'admin_super' | 'admin_b' | 'collaborator_c';
  adminProfile?: string | null;
  interests: string[];
  xp: number;
  level: number;
  streak_days: number;
  scores: {
    employability: number;
    leadership: number;
    digital: number;
    communication: number;
    entrepreneurship: number;
    community: number;
  };
  identity_labels: string[];
  skills: string[];
  goals: string[];
  onboarded: boolean;
  badges: string[];
  notifications: Array<{
    id: string;
    title: string;
    body?: string | null;
    kind: string;
    data?: Record<string, any>;
    read_at?: Date | null;
    created_at: Date;
  }>;
  payoutMethods: Array<{
    id: string;
    method_type: string;
    details: Record<string, any>;
    is_default: boolean;
    created_at: Date;
  }>;
  
  // Profile
  avatarUrl?: string | null;
  cvUrl?: string | null;
  bio?: string;
  industries?: string[];
  causes?: string[];
  social_links?: {
    linkedin?: string | null;
    github?: string | null;
    behance?: string | null;
    website?: string | null;
  };
  video_intro_url?: string | null;
  visibility?: 'public' | 'recruiters' | 'private';
  profileCompletion?: number;
  aiSummary?: string;
  aiSummaryUpdatedAt?: Date | null;
  
  // Personal Information
  preferred_name?: string | null;
  gender?: 'male' | 'female' | null;
  date_of_birth?: Date | null;
  nationality?: string | null;
  residence_country?: string | null;
  city?: string | null;
  languages_spoken?: string[];
  preferred_language?: string | null;
  willing_to_relocate?: boolean;
  remote_available?: boolean;
  dream_career?: string | null;
  future_vision?: string | null;
  personality_insights?: any;
  readiness?: any;
  cvStoragePath?: string | null;
  cvGeneratedAt?: Date | null;
  cvDailyCount?: number;
  cvDailyResetDate?: string | null;
  lastProfileImportAt?: Date | null;
  lastAiInsightsAt?: Date | null;
  
  // Phone verification (legacy)
  isVerified: boolean;
  phoneVerifiedAt?: Date | null;
  otpCode?: string | null;
  otpExpiresAt?: Date | null;
  otpAttempts: number;
  otpLastAttemptAt?: Date | null;
  
  // Email verification
  isEmailVerified: boolean;
  emailVerifiedAt?: Date | null;
  emailOtpCode?: string | null;
  emailOtpExpiresAt?: Date | null;
  emailOtpAttempts: number;
  emailOtpLastAttemptAt?: Date | null;
  
  // Password Reset
  passwordResetToken?: string | null;
  passwordResetExpiresAt?: Date | null;

  profileSlug?: string | null;

  // First-login flags (admin accounts created via script or admin-team route)
  mustChangePassword?: boolean;
  mustCompleteProfile?: boolean;
  mustAcceptTerms?: boolean;
  hasUserProfile?: boolean;
  verificationToken?: string | null;
  verificationTokenExpiry?: Date | null;
  
  // Wallet/Finance
  balance: number;
  pendingBalance: number;
  status: 'active' | 'suspended' | 'inactive';
  
  // Security & Tracking
  lastLoginAt?: Date | null;
  lastActivityAt?: Date | null;
  failedLoginAttempts: number;
  lastFailedLoginAt?: Date | null;
  
  createdAt: Date;
  updatedAt: Date;
}

export interface SurveyQuestion {
  id?: string;
  text?: string;
  text_fr?: string;
  text_en?: string;
  options: string[];
}

export interface SurveyDoc {
  _id: string;
  title?: string;
  description?: string;
  reward?: number;
  questions: SurveyQuestion[];
  isActive?: boolean;
  // Multilingual admin fields
  title_fr?: string | null;
  title_en?: string | null;
  description_fr?: string | null;
  description_en?: string | null;
  reward_xp?: number | null;
  active?: boolean;
  // Access & collection rules
  is_public?: boolean;
  is_anonymous?: boolean;
  age_min?: number | null;
  age_max?: number | null;
  gender_restriction?: 'male' | 'female' | null;
  createdBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface SurveyResponseDoc {
  _id: string;
  surveyId: string;
  surveyTitle?: string;
  userId: string;
  answers: Record<string, any>;
  reward: number;
  ip_hash?: string | null;
  respondent_name?: string | null;
  respondent_firstname?: string | null;
  respondent_email?: string | null;
  respondent_phone?: string | null;
  // Pulse batch fields
  pulse_id?: string | null;
  question_id?: string | null;
  option_id?: string | null;
  // Version tracking: survey's updatedAt at the time of response
  survey_updated_at?: Date | null;
  updatedAt?: Date | null;
  createdAt: Date;
}

export interface TransactionDoc {
  _id: string;
  userId: string;
  type: 'reward' | 'withdraw';
  label: string;
  amount: number;
  createdAt: Date;
}

export interface ReportDoc {
  _id: string;
  title: string;
  userId?: string;
  reportedBy: string;
  category: 'security' | 'conflict' | 'community';
  description: string;
  location?: string;
  targetId?: string | null;
  status: 'open' | 'investigating' | 'resolved' | 'dismissed' | 'Under review' | 'In progress' | 'Resolved';
  createdAt: Date;
  updatedAt?: Date;
}

export interface OpportunityDoc {
  _id: string;
  title?: string;
  title_fr?: string;
  title_en?: string;
  organization?: string;
  type?: string;
  location?: string;
  remote?: boolean;
  deadline?: string;
  description?: string;
  description_fr?: string;
  description_en?: string;
  link?: string;
  emoji?: string;
  skills?: string[];
  country?: string;
  languages?: string[];
  requirements?: string[];
  benefits?: string[];
  tags?: string[];
  status?: 'pending' | 'approved' | 'rejected';
  views_count?: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface OpportunityInteractionDoc {
  _id: string;
  userId: string;
  opportunityId: string;
  status: 'viewed' | 'saved' | 'applied';
  updatedAt: Date;
}

export interface EducationDoc {
  _id: string;
  userId: string;
  school: string;
  field: string;
  degree: string;
  startDate: Date;
  endDate?: Date | null;
  currentlyStudying: boolean;
  description: string;
  country?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CertificationDoc {
  _id: string;
  userId: string;
  title: string;
  issuer: string;
  issueDate: Date;
  expirationDate?: Date | null;
  url: string;
  credentialId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ExperienceDoc {
  _id: string;
  userId: string;
  company: string;
  title: string;
  startDate: Date;
  endDate?: Date | null;
  currentlyWorking: boolean;
  description: string;
  location: string;
  kind?: string;
  impact?: string | null;
  teamSize?: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SkillDoc {
  _id: string;
  userId: string;
  name: string;
  category: string;
  level: number;
  endorsements: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface PortfolioDoc {
  _id: string;
  userId: string;
  title: string;
  description: string;
  url: string;
  imageUrl: string;
  tags: string[];
  kind?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface BadgeDoc {
  _id: string;
  userId: string;
  badgeId: string;
  name_fr: string;
  name_en: string;
  icon: string;
  awardedAt: Date;
  createdAt: Date;
}

export interface XpEventDoc {
  _id: string;
  userId: string;
  type: string;
  amount: number;
  label: string;
  metadata: Record<string, any>;
  createdAt: Date;
}

export interface InstitutionDoc {
  _id: string;
  name: string;
  description?: string;
  website?: string | null;
  country?: string | null;
  type?: string;
  verified: boolean;
  createdAt: Date;
  updatedAt?: Date;
}
