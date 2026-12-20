import type { RequestHandler } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { SignJWT } from "jose";
import { AppError } from "../../middlewares/error-handler.js";
import type { Auth } from "./auth.service.js";

export function issueToken(auth: Auth, key: Uint8Array): RequestHandler {
  return async (req, res) => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) throw new AppError(401, "Authentication required");
    const token = await new SignJWT({ email: session.user.email, sid: session.session.id })
      .setSubject(session.user.id)
      .setIssuer("krishihaat")
      .setAudience("krishihaat-api")
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(key);
    res.set("Cache-Control", "no-store").json({ token });
  };
}
