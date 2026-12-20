import type { ErrorRequestHandler } from "express";
import mongoose from "mongoose";
import { ZodError } from "zod";

export class AppError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);

  if (error instanceof AppError) {
    res.status(error.status).json({ message: error.message });
  } else if (error?.type === "entity.parse.failed") {
    res.status(400).json({ message: "Invalid JSON" });
  } else if (error?.type === "entity.too.large") {
    res.status(413).json({ message: "Request body too large" });
  } else if (error instanceof ZodError || error instanceof mongoose.Error.ValidationError ||
             error instanceof mongoose.Error.CastError) {
    res.status(400).json({ message: "Invalid request data" });
  } else if (error?.code === 11000) {
    res.status(409).json({ message: "Record already exists" });
  } else {
    console.error("Unhandled API error", error?.name);
    res.status(500).json({ message: "Internal server error" });
  }
};
