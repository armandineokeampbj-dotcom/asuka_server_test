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
  role: 'user' | 'admin';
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
  profileCompletion?: number;
  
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
  id: string;
  text: string;
  options: string[];
}

export interface SurveyDoc {
  _id: string;
  title: string;
  description: string;
  reward: number;
  questions: SurveyQuestion[];
  isActive: boolean;
  createdBy: string;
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
  title: string;
  organization: string;
  type: 'Job' | 'Internship' | 'Training' | 'Fellowship';
  location: string;
  remote: boolean;
  deadline: string;
  description: string;
  requirements: string[];
  benefits: string[];
  tags: string[];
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
  createdAt: Date;
  updatedAt: Date;
}

export interface SkillDoc {
  _id: string;
  userId: string;
  name: string;
  category: string;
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
  verified: boolean;
  createdAt: Date;
  updatedAt?: Date;
}
