import crypto from "node:crypto";
import cors from "cors";
import express, { type Express } from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { createProxyMiddleware } from "http-proxy-middleware";
import { errorHandler, ForbiddenError, logger } from "@ifn/shared";

export interface GatewayConfig {
  corsOrigins: string[];
  identityUrl: string;
  operationsUrl: string;
  fieldDataUrl: string;
}

export function createGatewayApp(config: GatewayConfig): Express {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(helmet());

  // Request correlation ID
  app.use((req, res, next) => {
    const existing = req.headers["x-request-id"];
    const reqId = typeof existing === "string" && existing.length > 0 ? existing : crypto.randomUUID();
    req.headers["x-request-id"] = reqId;
    res.setHeader("x-request-id", reqId);
    next();
  });

  // Strict CORS origin allowlist (never wildcard '*')
  const allowlist = new Set(config.corsOrigins);
  app.use(
    cors({
      origin: (origin, callback) => {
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

  // Global rate limiter (OWASP API4:2023)
  const globalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: {
        code: "TOO_MANY_REQUESTS",
        message: "Demasiadas solicitudes desde esta IP. Intenta nuevamente más tarde.",
      },
    },
  });

  // Strict brute-force rate limiter for auth endpoints
  const authBruteForceLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 15,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: {
        code: "AUTH_RATE_LIMITED",
        message: "Demasiados intentos de autenticación. Espera 15 minutos antes de reintentar.",
      },
    },
  });

  app.use(globalLimiter);
  app.use("/api/v1/auth/login", authBruteForceLimiter);
  app.use("/api/v1/auth/register", authBruteForceLimiter);

  app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok", service: "gateway" });
  });

  // Block any attempt to reach internal service routes from the edge
  app.use("/internal", (_req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Ruta no encontrada." } });
  });

  // Note: bodies are NOT parsed in Gateway so multipart photo uploads stream cleanly
  const makeProxy = (target: string, pathRewrite: Record<string, string>) =>
    createProxyMiddleware({
      target,
      changeOrigin: true,
      proxyTimeout: 20_000,
      timeout: 20_000,
      pathRewrite,
      on: {
        proxyReq: (proxyReq, req) => {
          // Strip any externally spoofed internal-service header at the edge
          proxyReq.removeHeader("x-internal-service-key");
          const reqId = req.headers["x-request-id"];
          if (typeof reqId === "string") {
            proxyReq.setHeader("x-request-id", reqId);
          }
        },
        error: (err, _req, res) => {
          logger.error({ err, target }, "Gateway proxy error");
          if ("headersSent" in res && !res.headersSent) {
            (res as express.Response).status(502).json({
              error: { code: "BAD_GATEWAY", message: "El servicio solicitado no está disponible." },
            });
          }
        },
      },
    });

  app.use("/api/v1/auth", makeProxy(config.identityUrl, { "^/": "/auth/" }));
  app.use("/api/v1/users", makeProxy(config.identityUrl, { "^/": "/users/" }));

  app.use("/api/v1/brigadas", makeProxy(config.operationsUrl, { "^/": "/brigadas/" }));
  app.use("/api/v1/investigaciones", makeProxy(config.operationsUrl, { "^/": "/investigaciones/" }));
  app.use("/api/v1/tareas", makeProxy(config.operationsUrl, { "^/": "/tareas/" }));
  app.use("/api/v1/novedades", makeProxy(config.operationsUrl, { "^/": "/novedades/" }));
  app.use("/api/v1/expertos", makeProxy(config.operationsUrl, { "^/": "/expertos/" }));

  app.use("/api/v1/inventario", makeProxy(config.fieldDataUrl, { "^/": "/inventario/" }));
  app.use("/api/v1/muestras", makeProxy(config.fieldDataUrl, { "^/": "/muestras/" }));
  app.use("/api/v1/fotos", makeProxy(config.fieldDataUrl, { "^/": "/fotos/" }));
  app.use("/api/v1/reportes", makeProxy(config.fieldDataUrl, { "^/": "/reportes/" }));

  app.use((_req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Endpoint no encontrado." } });
  });

  app.use(errorHandler);
  return app;
}
