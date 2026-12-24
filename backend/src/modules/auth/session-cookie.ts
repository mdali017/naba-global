import { parseCookie } from "cookie";
import type { CookieOptions, Request, Response } from "express";
import { env } from "../../config/env.js";
import { sessionLifetime } from "./auth.service.js";

const secure = env.NODE_ENV === "production";

/** The __Host- prefix makes browsers refuse the cookie from another subdomain or over HTTP. */
const cookieName = secure ? "__Host-naba_session" : "naba_session";
const options: CookieOptions = { httpOnly: true, secure, sameSite: "lax", path: "/" };

export const readSessionCookie = (req: Request) =>
  parseCookie(req.headers.cookie ?? "")[cookieName];

export const setSessionCookie = (res: Response, token: string) =>
  res.cookie(cookieName, token, { ...options, maxAge: sessionLifetime });

export const clearSessionCookie = (res: Response) => res.clearCookie(cookieName, options);
