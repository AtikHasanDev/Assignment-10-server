import mongoose from "mongoose";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import type { AuthConfig } from "../../config/auth.js";
import { password, registration } from "./auth.validation.js";

export function createAuth(config: AuthConfig, clientUrl: string) {
  const db = mongoose.connection.db;
  if (!db) throw new Error("Connect MongoDB before creating auth");
  const profile = { type: "string", input: false, required: false } as const;

  return betterAuth({
    appName: "KrishiHaat",
    baseURL: config.BETTER_AUTH_URL,
    secret: config.BETTER_AUTH_SECRET,
    trustedOrigins: [clientUrl],
    database: mongodbAdapter(db, { transaction: false }),
    emailAndPassword: { enabled: true, minPasswordLength: 6 },
    socialProviders: {
      google: { clientId: config.GOOGLE_CLIENT_ID, clientSecret: config.GOOGLE_CLIENT_SECRET },
    },
    user: {
      additionalFields: {
        role: { ...profile, defaultValue: "user" },
        isVerified: { type: "boolean", input: false, required: false, defaultValue: false },
        phone: profile, district: profile, address: profile, farmName: profile,
      },
    },
    hooks: {
      before: createAuthMiddleware(async ctx => {
        if (ctx.path === "/sign-up/email") {
          const result = registration.safeParse(ctx.body);
          if (!result.success) {
            throw new APIError("BAD_REQUEST", { message: "Invalid " + result.error.issues[0].path.join(".") });
          }
          // Pass validated profile data only to the creation hook. Better Auth
          // rejects direct writes to server-managed additional fields.
          const { name, email, password, image, rememberMe, callbackURL, ...profileData } = result.data;
          for (const field of Object.keys(ctx.body)) {
            delete ctx.body[field];
          }
          return { context: { body: { name, email, password, image, rememberMe, callbackURL, profileData } } };
        }
        if (["/change-password", "/reset-password", "/set-password"].includes(ctx.path)
            && !password.safeParse(ctx.body?.newPassword).success) {
          throw new APIError("BAD_REQUEST", { message: "Invalid password" });
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const data = ctx?.path === "/sign-up/email" ? registration.parse({ ...ctx.body, ...ctx.body.profileData }) : null;
            const role = data?.role ?? "user";
            return { data: {
              ...user, role, isVerified: false,
              phone: data?.phone ?? "", district: data?.district ?? "",
              address: data?.address ?? "",
              farmName: role === "operator" ? data?.farmName : "",
            } };
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
