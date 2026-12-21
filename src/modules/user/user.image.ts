import multer from "multer";
import sharp from "sharp";
import { z } from "zod";
import type { RequestHandler } from "express";
import { AppError } from "../../middlewares/error-handler.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 6, fieldSize: 4096 },
}).single("image");

export const parsePhoto: RequestHandler = (req, res, next) => {
  upload(req, res, error => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") return next(new AppError(413, "Photo exceeds 5 MB"));
    next(new AppError(400, "Invalid image upload"));
  });
};

const result = z.object({
  success: z.literal(true),
  data: z.object({ url: z.url({ protocol: /^https$/ }) }),
});

export async function uploadPhoto(bytes: Buffer, key?: string, size = 512) {
  if (!key) throw new AppError(503, "Image uploads are unavailable");
  let image: Buffer;
  try {
    const photo = sharp(bytes, { limitInputPixels: 25_000_000 });
    const { format } = await photo.metadata();
    if (!["jpeg", "png", "webp"].includes(format)) throw new Error();
    // Decode the actual file and remove embedded metadata before uploading.
    image = await photo.rotate().resize(size, size, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85 }).toBuffer();
  } catch {
    throw new AppError(400, "Choose a valid JPEG, PNG or WebP photo");
  }

  const form = new FormData();
  form.set("key", key);
  form.set("image", image.toString("base64"));
  try {
    const response = await fetch("https://api.imgbb.com/1/upload", {
      method: "POST", body: form, signal: AbortSignal.timeout(15000), redirect: "error",
    });
    if (!response.ok) throw new Error();
    return result.parse(await response.json()).data.url;
  } catch {
    throw new AppError(502, "Photo upload failed. Please try again.");
  }
}
