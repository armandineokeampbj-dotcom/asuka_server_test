import mongoose, { ConnectOptions } from 'mongoose';
import env from '../config';
import {
  userSchema,
  surveySchema,
  surveyResponseSchema,
  transactionSchema,
  reportSchema,
  opportunitySchema,
  opportunityInteractionSchema,
  educationSchema,
  certificationSchema,
  experienceSchema,
  skillSchema,
  portfolioSchema,
  badgeSchema,
  xpEventSchema,
  institutionSchema,
  adminProfileSchema,
  adminActionLogSchema,
  badgeCatalogSchema,
  rewardsLedgerSchema,
  platformSettingSchema,
} from './schema';
import type {
  UserDoc,
  SurveyDoc,
  SurveyResponseDoc,
  TransactionDoc,
  ReportDoc,
  OpportunityDoc,
  OpportunityInteractionDoc,
  EducationDoc,
  CertificationDoc,
  ExperienceDoc,
  SkillDoc,
  PortfolioDoc,
  BadgeDoc,
  XpEventDoc,
  InstitutionDoc,
} from './types';

const PRIMARY_URI = env.MONGODB_URI;

const MONGOOSE_OPTIONS: ConnectOptions = {
  serverSelectionTimeoutMS: 30000,
  socketTimeoutMS: 60000,
  connectTimeoutMS: 30000,

  family: 4,

  maxPoolSize: 10,
  minPoolSize: 1,

  retryWrites: true,
  w: 'majority',
};


// Models
export const UserModel = mongoose.model<UserDoc>('User', userSchema, 'users');
export const SurveyModel = mongoose.model<SurveyDoc>('Survey', surveySchema, 'surveys');
export const SurveyResponseModel = mongoose.model<SurveyResponseDoc>('SurveyResponse', surveyResponseSchema, 'survey_responses');
export const TransactionModel = mongoose.model<TransactionDoc>('Transaction', transactionSchema, 'transactions');
export const ReportModel = mongoose.model<ReportDoc>('Report', reportSchema, 'reports');
export const OpportunityModel = mongoose.model<OpportunityDoc>('Opportunity', opportunitySchema, 'opportunities');
export const OpportunityInteractionModel = mongoose.model<OpportunityInteractionDoc>(
  'OpportunityInteraction',
  opportunityInteractionSchema,
  'opportunity_interactions'
);
export const EducationModel = mongoose.model<EducationDoc>('Education', educationSchema, 'education');
export const CertificationModel = mongoose.model<CertificationDoc>('Certification', certificationSchema, 'certifications');
export const ExperienceModel = mongoose.model<ExperienceDoc>('Experience', experienceSchema, 'experiences');
export const SkillModel = mongoose.model<SkillDoc>('Skill', skillSchema, 'skills');
export const PortfolioModel = mongoose.model<PortfolioDoc>('Portfolio', portfolioSchema, 'portfolio');
export const BadgeModel = mongoose.model<BadgeDoc>('Badge', badgeSchema, 'badges');
export const XpEventModel = mongoose.model<XpEventDoc>('XpEvent', xpEventSchema, 'xp_events');
export const InstitutionModel = mongoose.model<InstitutionDoc>('Institution', institutionSchema, 'institutions');
export const AdminProfileModel = mongoose.model('AdminProfile', adminProfileSchema, 'admin_profiles');
export const AdminActionLogModel = mongoose.model('AdminActionLog', adminActionLogSchema, 'admin_action_logs');
export const BadgeCatalogModel = mongoose.model('BadgeCatalog', badgeCatalogSchema, 'badge_catalog');
export const RewardsLedgerModel = mongoose.model('RewardsLedger', rewardsLedgerSchema, 'rewards_ledger');
export const PlatformSettingModel = mongoose.model('PlatformSetting', platformSettingSchema, 'platform_settings');

// Aliases
export const User = UserModel;
export const Survey = SurveyModel;
export const SurveyResponse = SurveyResponseModel;
export const Transaction = TransactionModel;
export const Report = ReportModel;
export const Opportunity = OpportunityModel;
export const OpportunityInteraction = OpportunityInteractionModel;
export const Education = EducationModel;
export const Certification = CertificationModel;
export const Experience = ExperienceModel;
export const Skill = SkillModel;
export const Portfolio = PortfolioModel;
export const Badge = BadgeModel;
export const XpEvent = XpEventModel;
export const Institution = InstitutionModel;
export const AdminProfile = AdminProfileModel;
export const AdminActionLog = AdminActionLogModel;
export const BadgeCatalog = BadgeCatalogModel;
export const RewardsLedger = RewardsLedgerModel;
export const PlatformSetting = PlatformSettingModel;

let isConnected = false;

/**
 * Validate MongoDB URI
 */
function validateMongoDBURI(uri: string): boolean {
  if (!uri) {
    console.error('❌ MONGODB_URI is missing');
    return false;
  }

  if (!uri.startsWith('mongodb://') && !uri.startsWith('mongodb+srv://')) {
    console.error('❌ Invalid MongoDB URI format');
    return false;
  }

  return true;
}

/**
 * Error classification
 */
function extractErrorDetails(error: unknown): { type: string; message: string } {
  if (error instanceof Error) {
    const msg = error.message;

    if (msg.includes('querySrv') || msg.includes('ENOTFOUND')) {
      return { type: 'DNS_SRV_ERROR', message: msg };
    }
    if (msg.includes('ECONNREFUSED')) {
      return { type: 'CONNECTION_REFUSED', message: msg };
    }
    if (msg.includes('authentication failed')) {
      return { type: 'AUTH_ERROR', message: msg };
    }
    if (msg.includes('timeout')) {
      return { type: 'TIMEOUT_ERROR', message: msg };
    }

    return { type: 'UNKNOWN_ERROR', message: msg };
  }

  return { type: 'UNKNOWN_ERROR', message: String(error) };
}

/**
 * Connect DB
 */
export async function connectDB(): Promise<void> {
  if (isConnected && mongoose.connection.readyState === 1) {
    return; // Déjà connecté — vérifié au démarrage, pas de log répété
  }

  if (!PRIMARY_URI) {
    throw new Error('❌ MONGODB_URI is not defined');
  }

  if (!validateMongoDBURI(PRIMARY_URI)) {
    throw new Error('❌ Invalid MongoDB URI');
  }

  // Validate that URI includes the database name
  const uriHasDatabase = /\/asuka_db(\?|$)/.test(PRIMARY_URI);
  if (!uriHasDatabase) {
    console.error('❌ CRITICAL: MONGODB_URI must include /asuka_db');
    console.error('   Current URI:', PRIMARY_URI.replace(/\/\/.*:.*@/, '//***:***@'));
    throw new Error('MONGODB_URI must specify database: /asuka_db');
  }

  console.log('🔗 Connecting to MongoDB...');

  try {
    console.log('   URI:', PRIMARY_URI.replace(/\/\/.*:.*@/, '//***:***@'));

await mongoose.connect(PRIMARY_URI, MONGOOSE_OPTIONS);

// Attendre que la connexion soit vraiment ouverte avant d'accéder à .db
if (mongoose.connection.readyState !== 1) {
  await new Promise<void>((resolve, reject) => {
    mongoose.connection.once('open', resolve);
    mongoose.connection.once('error', reject);
  });
}

isConnected = true;

const dbName = mongoose.connection.db?.databaseName;
    const host = mongoose.connection.host;

    console.log('✅ MongoDB connected successfully');
    console.log(`   Host: ${host}`);
    console.log(`   Database: ${dbName}`);

    // Critical validation: ensure we're using asuka_db
    if (dbName !== 'asuka_db') {
      console.error(`❌ CRITICAL ERROR: Connected to database "${dbName}", not "asuka_db"`);
      console.error('❌ This will cause data to be written to the wrong database!');
      console.error('❌ Please check MONGODB_URI in .env file');
      throw new Error(`Connected to wrong database: ${dbName}`);
    }

    console.log('✅ Database verification passed: Using asuka_db');

  } catch (error) {
    const { type, message } = extractErrorDetails(error);

    console.error(`❌ [${type}] MongoDB connection failed`);
    console.error(message);

    throw new Error('MongoDB connection failed');
  }
}

/**
 * Disconnect DB
 */
export async function disconnectDB(): Promise<void> {
  await mongoose.disconnect();
  isConnected = false;
  console.log('🔌 MongoDB disconnected');
}

/**
 * Collections
 */
interface Collections {
  users: typeof UserModel;
  surveys: typeof SurveyModel;
  surveyResponses: typeof SurveyResponseModel;
  transactions: typeof TransactionModel;
  reports: typeof ReportModel;
  opportunities: typeof OpportunityModel;
  opportunityInteractions: typeof OpportunityInteractionModel;
  education: typeof EducationModel;
  certifications: typeof CertificationModel;
  experiences: typeof ExperienceModel;
  skills: typeof SkillModel;
  portfolio: typeof PortfolioModel;
  badges: typeof BadgeModel;
  xpEvents: typeof XpEventModel;
  institutions: typeof InstitutionModel;
  adminProfiles: typeof AdminProfileModel;
  adminActionLogs: typeof AdminActionLogModel;
  badgeCatalog: typeof BadgeCatalogModel;
  rewardsLedger: typeof RewardsLedgerModel;
}

export async function getCollections(): Promise<Collections> {
  await connectDB();

  return {
    users: UserModel,
    surveys: SurveyModel,
    surveyResponses: SurveyResponseModel,
    transactions: TransactionModel,
    reports: ReportModel,
    opportunities: OpportunityModel,
    opportunityInteractions: OpportunityInteractionModel,
    education: EducationModel,
    certifications: CertificationModel,
    experiences: ExperienceModel,
    skills: SkillModel,
    portfolio: PortfolioModel,
    badges: BadgeModel,
    xpEvents: XpEventModel,
    institutions: InstitutionModel,
    adminProfiles: AdminProfileModel,
    adminActionLogs: AdminActionLogModel,
    badgeCatalog: BadgeCatalogModel,
    rewardsLedger: RewardsLedgerModel,
  };
}

export default connectDB;