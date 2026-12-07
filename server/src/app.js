import cors from "cors";
import express from "express";

export function createApp() {
  const app = express();
  app.use(cors({ origin: process.env.CLIENT_URL || "http://localhost:5173" }));
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/", (req, res) => {
    res.json({ message: "E-Commerce Platform API" });
  });

  app.use((req, res) => {
    res.status(404).json({ message: "Not found" });
  });

  return app;
}
