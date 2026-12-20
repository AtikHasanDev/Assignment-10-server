import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_URL: z.url({ protocol: /^https?$/ }).pipe(z.string().refine((value) => {
    const url = new URL(value);
    return !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash;
  })).default("http://localhost:3000").transform(value => new URL(value).origin),
  MONGODB_URI: z.string().trim().regex(/^mongodb(?:\+srv)?:\/\/[^\s/]+\/[^\s/?]+(?:\?\S*)?$/),
});

export function readEnv(source: NodeJS.ProcessEnv) {
  const result = schema.safeParse(source);
  if (!result.success) {
    const fields = result.error.issues.map(issue => issue.path.join("."));
    throw new Error("Check environment settings: " + fields.join(", "));
  }
  return result.data;
}
