import type { Express } from "express";
import { toNodeHandler } from "better-auth/node";
import type { AuthConfig } from "../../config/auth.js";
import { verifyToken } from "../../middlewares/auth.js";
import { createAuth } from "./auth.service.js";
import { issueToken } from "./auth.controller.js";
import { districts } from "./auth.validation.js";

export function registerAuth(app: Express, config: AuthConfig, clientUrl: string) {
  const auth = createAuth(config, clientUrl);
  const key = new TextEncoder().encode(config.JWT_SECRET);
  app.get("/api/districts", (_req, res) => res.json(districts));
  app.get("/api/auth/token", issueToken(auth, key));
  app.get("/api/auth/me", verifyToken(key), (req, res) => {
    res.set("Cache-Control", "no-store").json(req.user);
  });
  // Better Auth must receive the original request stream before express.json().
  app.all("/api/auth/*path", toNodeHandler(auth));
}
