import type { RequestHandler } from "express";
import { prisma } from "../../lib/prisma.js";

export const getHealth: RequestHandler = async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ data: { status: "ok", database: "ok" } });
  } catch (error) {
    req.log.error({ err: error }, "Database is unreachable");
    res.status(503).json({ data: { status: "degraded", database: "unreachable" } });
  }
};
