import type { RequestHandler } from "express";
import type { AuthConfig } from "../../config/auth.js";
import { callback } from "./payment.validation.js";
import * as service from "./payment.service.js";

export const mine: RequestHandler = async (req, res) => {
  res.json(await service.list({ buyerEmail: req.user!.email }));
};

export const all: RequestHandler = async (_req, res) => {
  res.json(await service.list({ admin: true }));
};

export function receive(config: AuthConfig, client: string): RequestHandler {
  return async (req, res) => {
    const data = callback.parse({
      event: req.params.event, tranId: req.body?.tran_id, valId: req.body?.val_id, key: req.query.key,
    });
    const outcome = await service.settle(config, data);
    if (data.event === "ipn") return res.sendStatus(200);
    // The buyer page reads the authenticated order to distinguish paid from refund pending.
    const page = outcome === "unpaid" ? data.event : "success";
    res.redirect(303, client + "/payment/" + page + "?tranId=" + data.tranId);
  };
}
