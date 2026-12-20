import type { RequestHandler } from "express";
import { jwtVerify, errors } from "jose";
import mongoose, { Types } from "mongoose";
import { User, type Role } from "../modules/user/user.model.js";
import { AppError } from "./error-handler.js";

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; email: string; role: Role; isVerified: boolean };
    }
  }
}

export function verifyToken(key: Uint8Array): RequestHandler {
  return async (req, _res, next) => {
    const token = /^Bearer ([^\s]+)$/i.exec(req.get("authorization") ?? "")?.[1];
    const unauthorized = new AppError(401, "Authentication required");
    if (!token) throw unauthorized;
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: ["HS256"], issuer: "krishihaat", audience: "krishihaat-api",
        requiredClaims: ["exp", "sub", "sid", "email"],
      });
      const { sub, sid, email } = payload;
      if (!sub || typeof sid !== "string" || typeof email !== "string" ||
          !Types.ObjectId.isValid(sub) || !Types.ObjectId.isValid(sid)) throw unauthorized;

      // Reject revoked sessions immediately, even before the JWT expires.
      const [session, user] = await Promise.all([
        mongoose.connection.collection("session").findOne({
          _id: new Types.ObjectId(sid), userId: new Types.ObjectId(sub), expiresAt: { $gt: new Date() },
        }, { projection: { _id: 1 } }),
        User.findOne({ _id: sub, email }).select("email role isVerified").lean(),
      ]);
      if (!session || !user) throw unauthorized;
      req.user = { id: sub, email: user.email, role: user.role, isVerified: !!user.isVerified };
      next();
    } catch (error) {
      if (error instanceof errors.JOSEError) throw unauthorized;
      throw error;
    }
  };
}

export function allowRole(role: Role, verified = false): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) throw new AppError(401, "Authentication required");
    if (req.user.role !== role || (verified && !req.user.isVerified)) {
      throw new AppError(403, "Access denied");
    }
    next();
  };
}

export const verifyUser = allowRole("user");
export const verifyAdmin = allowRole("admin");
export const verifyOperator = allowRole("operator");
export const verifyVerifiedOperator = allowRole("operator", true);
