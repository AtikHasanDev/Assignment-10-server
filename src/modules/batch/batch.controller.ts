import { uploadPhoto } from "../user/user.image.js";
import { AppError } from "../../middlewares/error-handler.js";
import type { RequestHandler } from "express";
import * as service from "./batch.service.js";
import { batchId, batchQuery, createBatch, updateBatch, statusChange, statusFilter } from "./batch.validation.js";

export const list: RequestHandler = async (req, res) => {
  res.json(await service.publicBatches(batchQuery.parse(req.query)));
};

export const detail: RequestHandler = async (req, res) => {
  res.json(await service.publicDetail(batchId.parse(req.params.id)));
};

export const mine: RequestHandler = async (req, res) => {
  res.json(await service.managedBatches({ operatorEmail: req.user!.email }));
};

export const all: RequestHandler = async (req, res) => {
  res.json(await service.managedBatches(statusFilter.parse(req.query)));
};

export const create: RequestHandler = async (req, res) => {
  res.status(201).json(await service.create(req.user!.email, createBatch.parse(req.body)));
};

export const edit: RequestHandler = async (req, res) => {
  res.json(await service.edit(batchId.parse(req.params.id), req.user!.email, updateBatch.parse(req.body)));
};

export const remove: RequestHandler = async (req, res) => {
  await service.remove(batchId.parse(req.params.id), req.user!.email);
  res.status(204).end();
};

export const transition: RequestHandler = async (req, res) => {
  const { status } = statusChange.parse(req.body);
  res.json(await service.changeStatus(batchId.parse(req.params.id), req.user!.email, status));
};

export function upload(imageKey?: string): RequestHandler {
  return async (req, res) => {
    if (!req.file) throw new AppError(400, "Choose a batch photo");
    const image = await uploadPhoto(req.file.buffer, imageKey, 1600);
    res.status(201).json({ image });
  };
}
