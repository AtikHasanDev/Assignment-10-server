import express from "express";
import cors from "cors";
import helmet from "helmet";

export function createApp(clientUrl: string) {
  const app = express();
  app.use(helmet());
  app.use(cors({ origin: clientUrl, credentials: true }));
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json({ service: "krishihaat-server", status: "ok" });
  });

  app.use((_req, res) => {
    res.status(404).json({ message: "Route not found" });
  });

  return app;
}
