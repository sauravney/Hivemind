import type { Request, RequestHandler } from "express";
import { errors } from "../lib/errors";
import type { SessionTokens } from "../modules/auth/tokens";
import type { AuthContext } from "../types/express";

/** Rejects requests without a valid `Authorization: Bearer` access token from signing in. */
export function requireAuth(sessionTokens: SessionTokens): RequestHandler {
  return async (req, _res, next) => {
    // Routers mounted on the same path each authenticate; once is enough.
    if (req.auth) return next();
    const match = req.get("authorization")?.match(/^Bearer\s+(\S+)$/i);
    if (!match?.[1]) {
      throw errors.unauthorized();
    }
    const presented = match[1];
    try {
      req.auth = await sessionTokens.verify(presented);
    } catch {
      throw errors.unauthorized("invalid_token", "Invalid or expired access token");
    }
    next();
  };
}

/** Reads the auth context on routes behind requireAuth. */
export function getAuth(req: Request): AuthContext {
  if (!req.auth) {
    throw errors.unauthorized();
  }
  return req.auth;
}
