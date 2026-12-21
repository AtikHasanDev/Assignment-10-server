import type { RequestHandler } from "express";
import type { AuthConfig } from "../../config/auth.js";
import { batchId } from "../batch/batch.validation.js";
import { createOrder, orderQuery, transactionId } from "./order.validation.js";
import * as service from "./order.service.js";

export function create(config: AuthConfig): RequestHandler {
  return async (req, res) => {
    res.status(201).json(await service.checkout(req.user!.id, createOrder.parse(req.body), config));
  };
}

export const mine: RequestHandler = async (req, res) => {
  res.json(await service.list({ buyerEmail: req.user!.email }, orderQuery.parse(req.query)));
};

export const detail: RequestHandler = async (req, res) => {
  res.json(await service.buyerOrder(req.user!.email, transactionId.parse(req.params.tranId)));
};

export const operator: RequestHandler = async (req, res) => {
  res.json(await service.list({ operatorEmail: req.user!.email }, orderQuery.parse(req.query)));
};

export const forBatch: RequestHandler = async (req, res) => {
  res.json(await service.batchOrders(req.user!.email, batchId.parse(req.params.id)));
};

export const all: RequestHandler = async (req, res) => {
  res.json(await service.list({ admin: true }, orderQuery.parse(req.query)));
};
