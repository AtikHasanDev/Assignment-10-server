import type { RequestHandler } from "express";
import * as service from "./dashboard.service.js";

export const buyer: RequestHandler = async (req, res) => {
  res.json(await service.buyerStats(req.user!.email));
};

export const operator: RequestHandler = async (req, res) => {
  res.json(await service.operatorStats(req.user!.email));
};

export const admin: RequestHandler = async (_req, res) => {
  res.json(await service.adminStats());
};
