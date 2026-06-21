import { setServers, setDefaultResultOrder } from 'dns';
setServers(['8.8.8.8', '1.1.1.1']);
setDefaultResultOrder('ipv4first');

import 'dotenv/config';

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import { connectDB } from './db/index';
import { initializeQuotaService } from './services/quota-service';
import { initializeRedisCache } from './services/coach-ai/redis-cache';
import { authRoutes } from './routes/auth';
import { userRoutes } from './routes/user';
import { usersRoutes } from './routes/users';
import { profileRoutes } from './routes/profile';
import { storageRoutes } from './routes/storage';
import { coachRoutes } from './routes/coach';
import { xpEventsRoutes } from './routes/xp-events';
import { notificationsRoutes } from './routes/notifications';
import { userBadgesRoutes } from './routes/user-badges';
import { surveyRoutes } from './routes/surveys';
import { pulsesRoutes } from './routes/pulses';
import { walletRoutes } from './routes/wallet';
import { rewardsRoutes } from './routes/rewards';
import { payoutMethodsRoutes } from './routes/payout-methods';
import { reportRoutes } from './routes/reports';
import { opportunityRoutes } from './routes/opportunities';
import { adminRoutes } from './routes/admin';
import { adminBadgesRouter } from './routes/admin-badges';
import { adminMetricsRoutes } from './routes/admin-llm-metrics';
import { adminTeamRoutes } from './routes/admin-team';
import { institutionsRoutes } from './routes/institutions';
import { rewardsLedgerRoutes } from './routes/rewards-ledger';
import { userRolesRoutes } from './routes/user-roles';
import { moderationRoutes } from './routes/moderation';
import { profileAiRoutes } from './routes/profile-ai';
import { profileImportRoutes } from './routes/profile-import';
import { platformSettingsRoutes } from './routes/platform-settings';
import { publicProfileRoutes } from './routes/public-profile';
import env from './config';

const app = express();
const PORT = env.PORT;
const NODE_ENV = env.NODE_ENV;

// Validate required env vars
if (!env.JWT_SECRET) {
  console.error('❌ FATAL: JWT_SECRET is not defined. Set it in your .env file');
  process.exit(1);
}

// Connect to MongoDB
connectDB().catch(err => {
  console.error('❌ Failed to connect to MongoDB:', err.message);
  process.exit(1);
});

// Initialize ASUKA COACH Quota Service
initializeQuotaService();

// Initialize Redis Cache Service
initializeRedisCache();

// Security Middleware
app.use(helmet());

// CORS Configuration
const corsOrigin = NODE_ENV === 'production'
  ? [env.FRONTEND_URL, 'https://asukaone.netlify.app'].filter(Boolean)
  : ['http://localhost:3000', 'https://asukaone.netlify.app', 'http://127.0.0.1:5173'];
  
app.use(cors({
  origin: corsOrigin,
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Body Parser Middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  message: 'Too many requests from this IP, please try again later',
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(limiter);

// Stricter rate limiting for auth routes
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // limit each IP to 5 requests per windowMs for auth
  skipSuccessfulRequests: true,
});

// Serve uploaded files (avatars, CVs, etc.)
app.use('/uploads', express.static('uploads'));

// Routes
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/me', userRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/storage', storageRoutes);
app.use('/api/profiles', usersRoutes);
app.use('/api/coach', coachRoutes);
app.use('/api/xp-events', xpEventsRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/user-badges', userBadgesRoutes);
app.use('/api/surveys', surveyRoutes);
app.use('/api/pulses', pulsesRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/rewards', rewardsRoutes);
app.use('/api/payout-methods', payoutMethodsRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/opportunities', opportunityRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/admin', adminBadgesRouter);
app.use('/api/admin', adminMetricsRoutes);
app.use('/api/admin/team', adminTeamRoutes);
app.use('/api/institutions', institutionsRoutes);
app.use('/api/rewards-ledger', rewardsLedgerRoutes);
app.use('/api/user-roles', userRolesRoutes);
app.use('/api/moderation', moderationRoutes);
app.use('/api/profile-ai', profileAiRoutes);
app.use('/api/profile-import', profileImportRoutes);
app.use('/api/platform-settings', platformSettingsRoutes);
app.use('/api/p', publicProfileRoutes);

// Health check
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    environment: NODE_ENV,
  });
});

// 404 Handler
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Error handling middleware
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  // Log error in development
  if (NODE_ENV === 'development') {
    console.error('❌ Error:', err);
  } else {
    console.error('❌ Error:', {
      message: err.message,
      path: req.path,
      method: req.method,
      timestamp: new Date().toISOString(),
    });
  }

  // Send response
  const statusCode = err.statusCode || 500;
  const message = NODE_ENV === 'production' 
    ? 'Internal server error' 
    : err.message;

  res.status(statusCode).json({ error: message });
});

app.listen(PORT, () => {
  console.log(`✅ Server running on port ${PORT}`);
  console.log(`📍 Environment: ${NODE_ENV}`);
  console.log(`🔗 CORS origin: ${Array.isArray(corsOrigin) ? corsOrigin.join(', ') : corsOrigin}`);
  console.log(`🗄️  MongoDB Database: ${mongoose.connection.db?.databaseName || 'NOT CONNECTED'}`);
});