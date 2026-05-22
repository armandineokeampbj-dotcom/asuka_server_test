import { Response, NextFunction } from "express";
import { AuthRequest } from "./auth";
import { getCollections } from "../db";

export const requireAdmin = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const collections = await getCollections();
    const user = await collections.users.findOne({ _id: req.user.id });

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    if (user.role !== 'admin') {
      return res.status(403).json({ error: "Admin access required" });
    }

    next();
  } catch (error) {
    console.error('Admin check error:', error);
    res.status(500).json({ error: "Internal server error" });
  }
};
