import { Router } from "express";
import { authenticate, currentAuth } from "../../middlewares/authenticate.js";
import { listNotices } from "./notifications.service.js";

/** For everyone who is signed in: each notice has its own rule about who gets it. */
export const notificationsRoutes = Router();

notificationsRoutes.use(authenticate);

notificationsRoutes.get("/", async (req, res) => {
  res.json({ data: await listNotices(currentAuth(req)) });
});
