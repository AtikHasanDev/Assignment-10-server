import type { RequestHandler } from "express";
import * as service from "./crop.service.js";
import { createCrop, updateCrop, cropId } from "./crop.validation.js";

export const list: RequestHandler = async (_req, res) => {
  res.json(await service.listCrops());
};

export const listAll: RequestHandler = async (_req, res) => {
  res.json(await service.listCrops(true));
};

export const detail: RequestHandler = async (req, res) => {
  res.json(await service.findActiveCrop(cropId.parse(req.params.id)));
};

export const create: RequestHandler = async (req, res) => {
  const crop = await service.addCrop(createCrop.parse(req.body));
  res.status(201).json(crop);
};

export const update: RequestHandler = async (req, res) => {
  const id = cropId.parse(req.params.id);
  res.json(await service.editCrop(id, updateCrop.parse(req.body)));
};

export const remove: RequestHandler = async (req, res) => {
  await service.deleteCrop(cropId.parse(req.params.id));
  res.status(204).end();
};
