import crypto from "node:crypto";
import cors from "cors";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { createRemoteJWKSet, jwtVerify, type CryptoKey, type JWTVerifyGetKey } from "jose";
import { ForbiddenError, UnauthorizedError } from "./errors.js";
import { ROLES, type Role } from "./roles.js";

export interface AuthUser {
  sub: string;
  email: string;
  name: string;
  role: Role;
  idIdeam: number | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export interface TokenVerifierOptions {
  jwksUrl?: string;
  publicKey?: CryptoKey;
  issuer: string;
  audience: string;
}

export type TokenVerifier = (token: string) => Promise<AuthUser>;

export function createTokenVerifier(options: TokenVerifierOptions): TokenVerifier {
  const jwks = options.jwksUrl ? createRemoteJWKSet(new URL(options.jwksUrl)) : null;

  return async (token: string): Promise<AuthUser> => {
    if (!options.publicKey && !jwks) {
      throw new UnauthorizedError("Verificador de tokens no configurado.");
    }

    try {
      const verifyOpts = {
        algorithms: ["EdDSA"],
        issuer: options.issuer,
        audience: options.audience,
      };
      const { payload } = options.publicKey
        ? await jwtVerify(token, options.publicKey, verifyOpts)
        : await jwtVerify(token, jwks as JWTVerifyGetKey, verifyOpts);

      const role = payload.role;
      if (
        typeof payload.sub !== "string" ||
        typeof payload.email !== "string" ||
        typeof payload.name !== "string" ||
        typeof role !== "string" ||
        !(ROLES as readonly string[]).includes(role)
      ) {
        throw new UnauthorizedError("Claims del token inválidos.");
      }

      return {
        sub: payload.sub,
        email: payload.email,
        name: payload.name,
        role: role as Role,
        idIdeam: typeof payload.idIdeam === "number" ? payload.idIdeam : null,
      };
    } catch (err) {
      if (err instanceof UnauthorizedError) throw err;
      throw new UnauthorizedError("Token de acceso inválido o expirado.");
    }
  };
}

export function requireAuth(verifyToken: TokenVerifier) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      next(new UnauthorizedError("Se requiere encabezado Authorization: Bearer <token>."));
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      next(new UnauthorizedError("Token de acceso vacío."));
      return;
    }

    try {
      req.user = await verifyToken(token);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireRole(...allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      // Never leak which roles are required to unauthorized callers
      next(new ForbiddenError("No tienes permisos suficientes para acceder a este recurso."));
      return;
    }
    next();
  };
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function requireInternalServiceKey(expectedKey: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const provided = req.headers["x-internal-service-key"];
    if (typeof provided !== "string" || !expectedKey || !constantTimeEqual(provided, expectedKey)) {
      next(new ForbiddenError("Acceso interno denegado."));
      return;
    }
    next();
  };
}

export interface BaseSecurityOptions {
  corsOrigins?: string[];
  jsonLimit?: string;
}

export function applyBaseSecurity(app: Express, options: BaseSecurityOptions = {}): void {
  app.disable("x-powered-by");
  app.use(helmet());

  app.use((req, res, next) => {
    const existing = req.headers["x-request-id"];
    const reqId = typeof existing === "string" && existing.length > 0 ? existing : crypto.randomUUID();
    req.headers["x-request-id"] = reqId;
    res.setHeader("x-request-id", reqId);
    next();
  });

  if (options.corsOrigins && options.corsOrigins.length > 0) {
    const allowlist = new Set(options.corsOrigins);
    app.use(
      cors({
        origin: (origin, callback) => {
          // Allow server-to-server / curl / same-origin without Origin header
          if (!origin || allowlist.has(origin)) {
            callback(null, true);
          } else {
            callback(new ForbiddenError("Origen CORS no permitido."));
          }
        },
        credentials: true,
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization", "x-request-id"],
      })
    );
  }

  app.use(express.json({ limit: options.jsonLimit ?? "1mb" }));
  app.use(express.urlencoded({ extended: false, limit: options.jsonLimit ?? "1mb" }));
}
