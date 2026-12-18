import express, { type Express } from "express";
import {
  adminCreateUserSchema,
  applyBaseSecurity,
  BadRequestError,
  ConflictError,
  createTokenVerifier,
  errorHandler,
  ForbiddenError,
  loginSchema,
  NotFoundError,
  paginationQuerySchema,
  publicRegisterSchema,
  requireAuth,
  requireRole,
  UnauthorizedError,
  updateUserSchema,
  type FieldRole,
  type Role,
} from "@ifn/shared";
import {
  DUMMY_PASSWORD_HASH,
  generateOpaqueRefreshToken,
  hashPassword,
  hashToken,
  signAccessToken,
  verifyPassword,
  type SigningKeyMaterial,
} from "./crypto.js";

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: Role;
  idIdeam: number | null;
  isActive: boolean;
  createdAt: string;
}

export type PublicUser = Omit<UserRecord, "passwordHash">;

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByHash: string | null;
}

export interface IdeamVerifierClient {
  findExpertByEmail(email: string): Promise<{ id: number; nombre: string; email: string; rol: FieldRole } | null>;
}

export interface IdentityRepository {
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  listUsers(page: number, limit: number): Promise<{ items: PublicUser[]; total: number }>;
  createUser(input: {
    email: string;
    name: string;
    passwordHash: string;
    role: Role;
    idIdeam: number | null;
  }): Promise<PublicUser>;
  updateUser(id: string, input: { name?: string; role?: Role; isActive?: boolean }): Promise<PublicUser | null>;
  deleteUser(id: string): Promise<boolean>;
  saveRefreshToken(userId: string, tokenHash: string, expiresAt: Date): Promise<void>;
  findRefreshToken(tokenHash: string): Promise<RefreshTokenRecord | null>;
  revokeRefreshToken(tokenHash: string, replacedByHash?: string): Promise<void>;
  revokeAllUserRefreshTokens(userId: string): Promise<void>;
}

export interface IdentityAppDeps {
  repo: IdentityRepository;
  ideamClient: IdeamVerifierClient;
  keys: SigningKeyMaterial;
  issuer: string;
  audience: string;
  accessTokenTtl: string;
  refreshTokenTtlDays: number;
}

function toPublicUser(u: UserRecord): PublicUser {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    idIdeam: u.idIdeam,
    isActive: u.isActive,
    createdAt: u.createdAt,
  };
}

export function createIdentityApp(deps: IdentityAppDeps): Express {
  const app = express();
  applyBaseSecurity(app);

  const verifyToken = createTokenVerifier({
    publicKey: deps.keys.publicKey,
    issuer: deps.issuer,
    audience: deps.audience,
  });

  app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok", service: "identity-service" });
  });

  // Public JWKS endpoint so other microservices verify Ed25519 JWTs without sharing secrets
  app.get("/.well-known/jwks.json", (_req, res) => {
    res.status(200).json({ keys: [deps.keys.publicJwk] });
  });

  // POST /auth/register — Public self-registration ONLY for verified IDEAM field specialists (NEVER ADMIN)
  app.post("/auth/register", async (req, res, next) => {
    try {
      const parsed = publicRegisterSchema.parse(req.body);

      const existing = await deps.repo.findUserByEmail(parsed.email);
      if (existing) {
        throw new ConflictError("Ya existe una cuenta registrada con ese correo electrónico.");
      }

      const expert = await deps.ideamClient.findExpertByEmail(parsed.email);
      if (!expert || expert.rol !== parsed.role) {
        throw new ForbiddenError(
          "El correo electrónico no corresponde a un experto activo del IDEAM con el rol indicado."
        );
      }

      const passwordHash = await hashPassword(parsed.password);
      const user = await deps.repo.createUser({
        email: parsed.email,
        name: expert.nombre,
        passwordHash,
        role: expert.rol,
        idIdeam: expert.id,
      });

      res.status(201).json({
        message: "Usuario registrado exitosamente.",
        user,
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/login — Timing-safe, zero user enumeration, rotating refresh token
  app.post("/auth/login", async (req, res, next) => {
    try {
      const parsed = loginSchema.parse(req.body);
      const user = await deps.repo.findUserByEmail(parsed.email);

      const valid = user
        ? await verifyPassword(parsed.password, user.passwordHash)
        : await verifyPassword(parsed.password, DUMMY_PASSWORD_HASH).then(() => false);

      if (!user || !valid || !user.isActive) {
        throw new UnauthorizedError("Credenciales inválidas.");
      }

      const accessToken = await signAccessToken(
        {
          sub: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          idIdeam: user.idIdeam,
        },
        deps.keys,
        deps.issuer,
        deps.audience,
        deps.accessTokenTtl
      );

      const refresh = generateOpaqueRefreshToken();
      const expiresAt = new Date(Date.now() + deps.refreshTokenTtlDays * 24 * 60 * 60 * 1000);
      await deps.repo.saveRefreshToken(user.id, refresh.hash, expiresAt);

      res.status(200).json({
        accessToken,
        refreshToken: refresh.raw,
        user: toPublicUser(user),
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/refresh — Rotates refresh token and detects token reuse
  app.post("/auth/refresh", async (req, res, next) => {
    try {
      const rawRefresh = req.body?.refreshToken;
      if (typeof rawRefresh !== "string" || rawRefresh.length < 32) {
        throw new UnauthorizedError("Refresh token inválido.");
      }

      const tokenHash = hashToken(rawRefresh);
      const stored = await deps.repo.findRefreshToken(tokenHash);
      if (!stored) {
        throw new UnauthorizedError("Refresh token inválido o expirado.");
      }

      // Reuse detection: if an already-revoked refresh token is presented, revoke the whole family
      if (stored.revokedAt) {
        await deps.repo.revokeAllUserRefreshTokens(stored.userId);
        throw new UnauthorizedError("Sesión comprometida; inicia sesión nuevamente.");
      }

      if (stored.expiresAt.getTime() < Date.now()) {
        await deps.repo.revokeRefreshToken(tokenHash);
        throw new UnauthorizedError("Refresh token expirado.");
      }

      const user = await deps.repo.findUserById(stored.userId);
      if (!user || !user.isActive) {
        throw new UnauthorizedError("Cuenta inactiva.");
      }

      const nextRefresh = generateOpaqueRefreshToken();
      const nextExpiresAt = new Date(Date.now() + deps.refreshTokenTtlDays * 24 * 60 * 60 * 1000);
      await deps.repo.revokeRefreshToken(tokenHash, nextRefresh.hash);
      await deps.repo.saveRefreshToken(user.id, nextRefresh.hash, nextExpiresAt);

      const accessToken = await signAccessToken(
        {
          sub: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          idIdeam: user.idIdeam,
        },
        deps.keys,
        deps.issuer,
        deps.audience,
        deps.accessTokenTtl
      );

      res.status(200).json({
        accessToken,
        refreshToken: nextRefresh.raw,
        user: toPublicUser(user),
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/logout — Revokes refresh token
  app.post("/auth/logout", async (req, res, next) => {
    try {
      const rawRefresh = req.body?.refreshToken;
      if (typeof rawRefresh === "string" && rawRefresh.length >= 32) {
        await deps.repo.revokeRefreshToken(hashToken(rawRefresh));
      }
      res.status(200).json({ message: "Sesión cerrada correctamente." });
    } catch (err) {
      next(err);
    }
  });

  // GET /auth/me — Authenticated profile (never exposes password hash)
  app.get("/auth/me", requireAuth(verifyToken), async (req, res, next) => {
    try {
      const user = await deps.repo.findUserById(req.user!.sub);
      if (!user) throw new NotFoundError("Usuario no encontrado.");
      res.status(200).json({ user: toPublicUser(user) });
    } catch (err) {
      next(err);
    }
  });

  // Admin-only User Management (/users/*) — fixes v1 unauthenticated dump & hash leak
  const usersRouter = express.Router();
  usersRouter.use(requireAuth(verifyToken), requireRole("ADMIN"));

  usersRouter.get("/", async (req, res, next) => {
    try {
      const { page, limit } = paginationQuerySchema.parse(req.query);
      const result = await deps.repo.listUsers(page, limit);
      res.status(200).json({
        data: result.items,
        pagination: { page, limit, total: result.total },
      });
    } catch (err) {
      next(err);
    }
  });

  usersRouter.get("/:id", async (req, res, next) => {
    try {
      const user = await deps.repo.findUserById(req.params.id);
      if (!user) throw new NotFoundError("Usuario no encontrado.");
      res.status(200).json({ data: toPublicUser(user) });
    } catch (err) {
      next(err);
    }
  });

  usersRouter.post("/", async (req, res, next) => {
    try {
      const parsed = adminCreateUserSchema.parse(req.body);
      const existing = await deps.repo.findUserByEmail(parsed.email);
      if (existing) throw new ConflictError("El correo ya está registrado.");

      const passwordHash = await hashPassword(parsed.password);
      const created = await deps.repo.createUser({
        email: parsed.email,
        name: parsed.name,
        passwordHash,
        role: parsed.role,
        idIdeam: parsed.idIdeam ?? null,
      });

      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  usersRouter.patch("/:id", async (req, res, next) => {
    try {
      const parsed = updateUserSchema.parse(req.body);
      if (Object.keys(parsed).length === 0) {
        throw new BadRequestError("No se proporcionaron campos para actualizar.");
      }
      const updated = await deps.repo.updateUser(req.params.id, parsed);
      if (!updated) throw new NotFoundError("Usuario no encontrado.");
      res.status(200).json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  usersRouter.delete("/:id", async (req, res, next) => {
    try {
      if (req.params.id === req.user!.sub) {
        throw new BadRequestError("No puedes eliminar tu propia cuenta de administrador.");
      }
      const deleted = await deps.repo.deleteUser(req.params.id);
      if (!deleted) throw new NotFoundError("Usuario no encontrado.");
      res.status(200).json({ message: "Usuario eliminado correctamente." });
    } catch (err) {
      next(err);
    }
  });

  app.use("/users", usersRouter);
  app.use(errorHandler);
  return app;
}
