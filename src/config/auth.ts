import { z } from "zod";

const settings = z.object({
  BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }),
  BETTER_AUTH_SECRET: z.string().trim().min(32),
  JWT_SECRET: z.string().trim().min(32),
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
