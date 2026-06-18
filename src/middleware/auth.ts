import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { getCollections } from "../db";
import env from "../config";
import { logAuthError } from "../services/logger";
import { sendError, createError } from "../services/error-handler";

export interface AuthRequest extends Request {
  user?: {
    id: string;
    phone?: string;
    firstName: string;
    lastName: string;
    email?: string;
    location: string;
    country: string;
    language: "fr" | "en";
    role: "user" | "admin_super" | "admin_b" | "collaborator_c";
    isVerified: boolean;
    phoneVerifiedAt?: Date;
    status: "active" | "suspended" | "inactive";
    balance: number;
    pendingBalance: number;
    // Admin fields — populated from JWT or DB fallback
    adminProfileId?: string;
    adminRole?: "super_admin" | "admin_b" | "collaborator_c";
    permissions?: "editor" | "reader" | null;
    parentAdminId?: string | null;
  };
  file?: any;
  userId?: string;
}

export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const token = req.headers.authorization?.replace("Bearer ", "");
    if (!token) {
      return sendError(res, createError('UNAUTHORIZED', 'No token provided'));
    }

    if (!env.JWT_SECRET) {
      console.error("JWT_SECRET not configured");
      return sendError(res, createError('INTERNAL_ERROR', 'Server configuration error'));
    }

    const decoded = jwt.verify(token, env.JWT_SECRET) as any;
    const collections = await getCollections();
    const user = await collections.users.findOne({ _id: decoded.id });

    if (!user) {
      logAuthError("USER_NOT_FOUND", "User not found during authentication", decoded.id);
      return sendError(res, createError('USER_NOT_FOUND'));
    }

    if (user.status !== "active") {
      logAuthError("ACCOUNT_SUSPENDED", `Account is ${user.status}`, user._id);
      return sendError(res, createError('ACCOUNT_SUSPENDED', `Your account is ${user.status}`));
    }

    req.user = {
      id: user._id,
      phone: user.phone,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      location: user.location,
      country: user.country,
      language: user.language,
      role: (user as any).role,
      isVerified: user.isVerified,
      status: user.status,
      balance: user.balance,
      pendingBalance: user.pendingBalance,
    };

    // Alias for req.userId (backward compatibility)
    req.userId = user._id;

    // Populate admin fields
    const userRole = (user as any).role as string;
    if (decoded.adminRole) {
      // New token — admin fields embedded, no extra DB query
      req.user.adminProfileId = decoded.adminProfileId ?? undefined;
      req.user.adminRole = decoded.adminRole;
      req.user.permissions = decoded.permissions ?? null;
      req.user.parentAdminId = decoded.parentAdminId ?? null;
    } else if (['admin_super', 'admin_b', 'collaborator_c'].includes(userRole)) {
      // Old token without admin fields — fallback DB lookup
      const adminProfile = await (collections.adminProfiles as any).findOne({ userId: user._id }).lean();
      if (adminProfile) {
        req.user.adminProfileId = String(adminProfile._id);
        req.user.adminRole = adminProfile.role;
        req.user.permissions = adminProfile.permissions ?? null;
        req.user.parentAdminId = adminProfile.parentAdminId ?? null;
      }
    }

    // Mettre à jour lastActivityAt
    collections.users.updateOne(
      { _id: user._id },
      { $set: { lastActivityAt: new Date() } }
    ).catch(err => console.error('Failed to update lastActivityAt:', err));

    next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      logAuthError("TOKEN_INVALID", "Invalid token", undefined);
      return sendError(res, createError('TOKEN_INVALID', 'Invalid or malformed token'));
    }
    if (error instanceof jwt.TokenExpiredError) {
      logAuthError("TOKEN_EXPIRED", "Token has expired", undefined);
      return sendError(res, createError('TOKEN_EXPIRED'));
    }
    logAuthError("TOKEN_INVALID", "Authentication failed", undefined, {
      error: error instanceof Error ? error.message : "Unknown error",
    });
    return sendError(res, createError('UNAUTHORIZED', 'Authentication failed'));
  }
};
