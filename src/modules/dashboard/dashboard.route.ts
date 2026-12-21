import { Router } from "express";
import { verifyAdmin, verifyOperator, verifyToken, verifyUser } from "../../middlewares/auth.js";
import { adminStats, buyerStats, operatorStats } from "./dashboard.service.js";

export function dashboardRouter(key: Uint8Array) {
  const router = Router();
  const auth = verifyToken(key);
  router.get("/user/stats", auth, verifyUser, async (req, res) => {
    res.json(await buyerStats(req.user!.email));
  });
  router.get("/operator/stats", auth, verifyOperator, async (req, res) => {
    res.json(await operatorStats(req.user!.email));
  });
  router.get("/admin/stats", auth, verifyAdmin, async (_req, res) => {
    res.json(await adminStats());
  });
  return router;
}
