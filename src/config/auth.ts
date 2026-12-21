import { z } from "zod";

const settings = z.object({
  SSLCOMMERZ_STORE_ID: z.string().trim().optional(),
  SSLCOMMERZ_STORE_PASSWORD: z.string().trim().optional(),
  PAYMENT_SERVER_URL: z.union([z.literal(""), z.url({ protocol: /^https$/ }).refine(value => {
    const url = new URL(value);
    return !url.username && !url.password && !url.search && !url.hash && url.pathname === "/" &&
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  }).transform(value => new URL(value).origin)]).optional(),
  BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }),
  BETTER_AUTH_SECRET: z.string().trim().min(32),
  JWT_SECRET: z.string().trim().min(32),
  GEMINI_API_KEY: z.string().trim().optional(),
  GEMINI_MODEL: z.string().trim().regex(/^gemini-[a-z0-9.-]+$/).optional(),
  IMGBB_API_KEY: z.string().trim().optional(),
  GOOGLE_CLIENT_ID: z.string().trim().min(1),
  GOOGLE_CLIENT_SECRET: z.string().trim().min(1),
}).refine(s => s.JWT_SECRET !== s.BETTER_AUTH_SECRET, { path: ["JWT_SECRET"] });

export function readAuthEnv(source: NodeJS.ProcessEnv) {
  const parsed = settings.safeParse(source);
  if (!parsed.success) {
    const fields = parsed.error.issues.map(issue => issue.path.join("."));
    throw new Error("Check environment settings: " + fields.join(", "));
  }
  return parsed.data;
}

export type AuthConfig = ReturnType<typeof readAuthEnv>;
