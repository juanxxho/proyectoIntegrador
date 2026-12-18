import express, { type Express } from "express";
import {
  applyBaseSecurity,
  BadRequestError,
  errorHandler,
  FIELD_ROLES,
  normalizeRoleInput,
  NotFoundError,
  requireInternalServiceKey,
  type FieldRole,
} from "@ifn/shared";

export interface IdeamExpert {
  id: number;
  nombre: string;
  email: string;
  rol: FieldRole;
  especialidad: string;
  telefono: string | null;
  activo: boolean;
}

export interface IdeamRepository {
  findAll(rol?: FieldRole): Promise<IdeamExpert[]>;
  findByEmail(email: string): Promise<IdeamExpert | null>;
  findByIds(ids: number[]): Promise<IdeamExpert[]>;
}

export function createIdeamApp(repo: IdeamRepository, internalKey: string): Express {
  const app = express();
  applyBaseSecurity(app);

  app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok", service: "ideam-experts-mock" });
  });

  // Protected strictly by internal service key — prevents public email/PII enumeration
  const internalRouter = express.Router();
  internalRouter.use(requireInternalServiceKey(internalKey));

  internalRouter.get("/experts", async (req, res, next) => {
    try {
      const rawRol = typeof req.query.rol === "string" ? req.query.rol : undefined;
      let normalized: FieldRole | undefined;
      if (rawRol) {
        const mapped = normalizeRoleInput(rawRol);
        if (!mapped || !(FIELD_ROLES as readonly string[]).includes(mapped)) {
          throw new BadRequestError("Rol de experto inválido.");
        }
        normalized = mapped as FieldRole;
      }
      const experts = await repo.findAll(normalized);
      res.status(200).json({ data: experts });
    } catch (err) {
      next(err);
    }
  });

  internalRouter.get("/experts/by-email/:email", async (req, res, next) => {
    try {
      const email = decodeURIComponent(req.params.email).trim().toLowerCase();
      if (!email || !email.includes("@")) {
        throw new BadRequestError("Correo inválido.");
      }
      const expert = await repo.findByEmail(email);
      if (!expert) {
        throw new NotFoundError("Experto no encontrado en el registro IDEAM.");
      }
      res.status(200).json({ data: expert });
    } catch (err) {
      next(err);
    }
  });

  internalRouter.post("/experts/by-ids", async (req, res, next) => {
    try {
      const ids = req.body?.ids;
      if (!Array.isArray(ids) || !ids.every((n) => typeof n === "number" && Number.isInteger(n) && n > 0)) {
        throw new BadRequestError("Se requiere un arreglo de IDs numéricos positivos.");
      }
      if (ids.length > 50) {
        throw new BadRequestError("Máximo 50 IDs por consulta.");
      }
      const experts = await repo.findByIds(ids);
      res.status(200).json({ data: experts });
    } catch (err) {
      next(err);
    }
  });

  app.use("/internal", internalRouter);
  app.use(errorHandler);
  return app;
}
