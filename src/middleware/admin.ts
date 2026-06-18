import { Response, NextFunction } from "express";
import { AuthRequest } from "./auth";

const ADMIN_ROLES = ['admin_super', 'admin_b', 'collaborator_c'];

export const requireAdmin = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.user?.id) {
    return res.status(401).json({ error: "Authentication required" });
  }

  if (!ADMIN_ROLES.includes(req.user.role)) {
    return res.status(403).json({ error: "Admin access required" });
  }

  next();
};
