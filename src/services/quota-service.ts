/**
 * User Quota Service for ASUKA COACH
 * Manages rate limiting per user (by email)
 * Resets quotas daily at midnight UTC
 */

import mongoose from 'mongoose';
import * as cron from 'node-cron';

// Define the quota schema
const quotaSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
      unique: true,
    },
    messageCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastResetDate: {
      type: Date,
      default: () => {
        const today = new Date();
        today.setUTCHours(0, 0, 0, 0);
        return today;
      },
    },
  },
  {
    timestamps: true,
  }
);

// Create the model
const UserQuota = mongoose.model('UserQuota', quotaSchema, 'user_quotas');

// Configuration
const DAILY_MESSAGE_LIMIT = 15;
const RESET_TIME = '0 0 * * *'; // Every day at midnight UTC (cron format)

/**
 * Initialize the quota service
 * Sets up the daily reset job
 */
export function initializeQuotaService(): void {
  console.log('🚀 Initializing User Quota Service', {
    dailyLimit: DAILY_MESSAGE_LIMIT,
    resetTime: RESET_TIME,
  });

  // Schedule daily reset
  cron.schedule(RESET_TIME, async () => {
    try {
      const result = await UserQuota.updateMany(
        {},
        {
          messageCount: 0,
          lastResetDate: new Date(),
        }
      );

      console.log('✅ Daily quota reset completed', {
        modifiedCount: result.modifiedCount,
      });
    } catch (error) {
      console.error('❌ Error during daily quota reset', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });
}

/**
 * Check if a user has exceeded their daily quota
 * @param email - User's email address
 * @returns { allowed: boolean, remaining: number, limit: number }
 */
export async function checkUserQuota(
  email: string
): Promise<{
  allowed: boolean;
  remaining: number;
  limit: number;
  messageCount: number;
}> {
  try {
    const normalizedEmail = email.toLowerCase().trim();

    // Get or create user quota
    let quota = await UserQuota.findOne({ email: normalizedEmail });

    if (!quota) {
      quota = new UserQuota({
        email: normalizedEmail,
        messageCount: 0,
        lastResetDate: new Date(),
      });
      await quota.save();

      console.log('📝 Created new quota record for user', { email: normalizedEmail });
    }

    // Check if we need to reset the quota (new day)
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    if (quota.lastResetDate < today) {
      quota.messageCount = 0;
      quota.lastResetDate = today;
      await quota.save();

      console.log('🔄 Quota reset for new day', { email: normalizedEmail });
    }

    // Check if allowed
    const messageCount = quota.messageCount;
    const remaining = Math.max(0, DAILY_MESSAGE_LIMIT - messageCount);
    const allowed = messageCount < DAILY_MESSAGE_LIMIT;

    return {
      allowed,
      remaining,
      limit: DAILY_MESSAGE_LIMIT,
      messageCount,
    };
  } catch (error) {
    console.error('❌ Error checking user quota', {
      email,
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    // On error, deny access (fail-closed for safety)
    return {
      allowed: false,
      remaining: 0,
      limit: DAILY_MESSAGE_LIMIT,
      messageCount: -1,
    };
  }
}

/**
 * Increment a user's message count
 * @param email - User's email address
 * @returns Updated quota information
 */
export async function incrementUserQuota(
  email: string
): Promise<{
  success: boolean;
  messageCount: number;
  remaining: number;
  limit: number;
}> {
  try {
    const normalizedEmail = email.toLowerCase().trim();

    const quota = await UserQuota.findOneAndUpdate(
      { email: normalizedEmail },
      { $inc: { messageCount: 1 } },
      { new: true, upsert: true }
    );

    if (!quota) {
      throw new Error('Failed to update quota');
    }

    const remaining = Math.max(0, DAILY_MESSAGE_LIMIT - quota.messageCount);

    console.log('📊 User quota incremented', {
      email: normalizedEmail,
      messageCount: quota.messageCount,
      remaining,
    });

    return {
      success: true,
      messageCount: quota.messageCount,
      remaining,
      limit: DAILY_MESSAGE_LIMIT,
    };
  } catch (error) {
    console.error('❌ Error incrementing user quota', {
      email,
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    return {
      success: false,
      messageCount: -1,
      remaining: 0,
      limit: DAILY_MESSAGE_LIMIT,
    };
  }
}

/**
 * Get user's current quota status
 * @param email - User's email address
 * @returns Current quota status
 */
export async function getUserQuotaStatus(email: string): Promise<{
  messageCount: number;
  remaining: number;
  limit: number;
  resetsAt: Date;
  allowed: boolean;
}> {
  try {
    const quota = await checkUserQuota(email);

    // Calculate next reset time (tomorrow at midnight UTC)
    const nextReset = new Date();
    nextReset.setUTCDate(nextReset.getUTCDate() + 1);
    nextReset.setUTCHours(0, 0, 0, 0);

    return {
      messageCount: quota.messageCount,
      remaining: quota.remaining,
      limit: quota.limit,
      resetsAt: nextReset,
      allowed: quota.allowed,
    };
  } catch (error) {
    console.error('❌ Error getting user quota status', {
      email,
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    const nextReset = new Date();
    nextReset.setUTCDate(nextReset.getUTCDate() + 1);
    nextReset.setUTCHours(0, 0, 0, 0);

    return {
      messageCount: -1,
      remaining: 0,
      limit: DAILY_MESSAGE_LIMIT,
      resetsAt: nextReset,
      allowed: false,
    };
  }
}

export default {
  initializeQuotaService,
  checkUserQuota,
  incrementUserQuota,
  getUserQuotaStatus,
};
