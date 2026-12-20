import type { RequestHandler } from "express";
import { AppError } from "../../middlewares/error-handler.js";
import { uploadPhoto } from "./user.image.js";
import * as service from "./user.service.js";
import { listQuery, profile, userId, verification } from "./user.validation.js";

export const list: RequestHandler = async (req, res) => {
  const { role } = listQuery.parse(req.query);
  res.json(await service.listUsers(role));
};

export const verify: RequestHandler = async (req, res) => {
  const id = userId.parse(req.params.id);
  const { isVerified } = verification.parse(req.body);
  res.json(await service.setVerification(id, isVerified));
};

export const mine: RequestHandler = async (req, res) => {
  res.json(await service.getProfile(req.user!.id));
};

export function update(imageKey?: string): RequestHandler {
  return async (req, res) => {
    const user = req.user!;
    const changes = profile.parse(req.body);
    if (changes.farmName !== undefined && user.role !== "operator") {
      throw new AppError(403, "Only operators can edit a farm name");
    }
    if (req.file && changes.image) throw new AppError(400, "Provide only one photo");
    if (req.file) changes.image = await uploadPhoto(req.file.buffer, imageKey);
    if (!Object.keys(changes).length) throw new AppError(400, "No profile changes supplied");
    res.json(await service.updateProfile(user.id, changes));
  };
}
