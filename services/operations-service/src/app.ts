import express, { type Express } from "express";
import {
  applyBaseSecurity,
  assignBrigadaSchema,
  BadRequestError,
  ConflictError,
  createBrigadaSchema,
  createInvestigacionSchema,
  createNovedadSchema,
  createTareaSchema,
  errorHandler,
  ForbiddenError,
  NotFoundError,
  requireAuth,
  requireInternalServiceKey,
  requireRole,
  SUBORDINATE_FIELD_ROLES,
  updateBrigadaEstadoSchema,
  updateInvestigacionEstadoSchema,
  updateTareaEstadoSchema,
  type FieldRole,
  type TokenVerifier,
} from "@ifn/shared";

export interface ExpertDTO {
  id: number;
  nombre: string;
  email: string;
  rol: FieldRole;
  especialidad: string;
}

export interface BrigadaMember {
  expertoId: number;
  nombre: string;
  email: string;
  rolEnBrigada: FieldRole;
}

export interface BrigadaRecord {
  id: string;
  nombre: string;
  estado: "DISPONIBLE" | "ASIGNADA" | "EN_CURSO" | "FINALIZADA";
  miembros: BrigadaMember[];
  createdAt: string;
}

export interface InvestigacionRecord {
  id: string;
  nombre: string;
  departamento: string;
  municipio: string;
  fechaInicio: string;
  fechaFin: string;
  estado: "PLANIFICADA" | "EN_CURSO" | "FINALIZADA" | "CANCELADA";
  brigadaId: string | null;
  brigada?: BrigadaRecord | null;
  createdByUserId: string;
  createdAt: string;
}

export interface TareaPlantilla {
  id: string;
  titulo: string;
  descripcion: string;
  rolSugerido: string | null;
}

export interface TareaRecord {
  id: string;
  investigacionId: string;
  plantillaId: string | null;
  titulo: string;
  descripcion: string;
  asignadoExpertoId: number;
  asignadoNombre?: string;
  creadoPorUserId: string;
  fechaLimite: string;
  estado: "PENDIENTE" | "EN_CURSO" | "COMPLETADA";
  createdAt: string;
}

export interface NovedadRecord {
  id: string;
  investigacionId: string;
  nombre: string;
  fechaIncidente: string;
  categoria: string;
  gravedad: string;
  descripcion: string;
  solucionAplicada: string;
  registradoPorUserId: string;
  personalInvolucradoIds: number[];
  createdAt: string;
}

export interface IdeamClient {
  listExperts(rol?: string): Promise<ExpertDTO[]>;
  getExpertsByIds(ids: number[]): Promise<ExpertDTO[]>;
}

export interface OperationsRepository {
  listBrigadas(): Promise<BrigadaRecord[]>;
  findBrigadaById(id: string): Promise<BrigadaRecord | null>;
  findActiveBrigadaByExpertoId(expertoId: number): Promise<BrigadaRecord | null>;
  findBusyExpertoIds(expertoIds: number[]): Promise<number[]>;
  createBrigada(nombre: string, miembros: BrigadaMember[]): Promise<BrigadaRecord>;
  updateBrigadaEstado(id: string, estado: BrigadaRecord["estado"]): Promise<BrigadaRecord | null>;

  listInvestigaciones(filterByExpertoId?: number): Promise<InvestigacionRecord[]>;
  findInvestigacionById(id: string): Promise<InvestigacionRecord | null>;
  findActiveInvestigacionByExpertoId(expertoId: number): Promise<InvestigacionRecord | null>;
  createInvestigacion(input: {
    nombre: string;
    departamento: string;
    municipio: string;
    fechaInicio: string;
    fechaFin: string;
    createdByUserId: string;
  }): Promise<InvestigacionRecord>;
  assignBrigadaToInvestigacion(investigacionId: string, brigadaId: string): Promise<InvestigacionRecord>;
  updateInvestigacionEstado(
    id: string,
    estado: InvestigacionRecord["estado"]
  ): Promise<InvestigacionRecord | null>;

  listTareaPlantillas(): Promise<TareaPlantilla[]>;
  listTareas(filters: {
    investigacionId?: string;
    estado?: string;
    asignadoExpertoId?: number;
    allowedInvestigacionIds?: string[];
  }): Promise<TareaRecord[]>;
  findTareaById(id: string): Promise<TareaRecord | null>;
  createTarea(input: {
    investigacionId: string;
    plantillaId: string | null;
    titulo: string;
    descripcion: string;
    asignadoExpertoId: number;
    creadoPorUserId: string;
    fechaLimite: string;
  }): Promise<TareaRecord>;
  updateTareaEstado(id: string, estado: TareaRecord["estado"]): Promise<TareaRecord | null>;

  listNovedades(filters: {
    investigacionId?: string;
    categoria?: string;
    fechaDesde?: string;
    fechaHasta?: string;
    expertoId?: number;
    allowedInvestigacionIds?: string[];
  }): Promise<NovedadRecord[]>;
  createNovedad(input: {
    investigacionId: string;
    nombre: string;
    fechaIncidente: string;
    categoria: string;
    gravedad: string;
    descripcion: string;
    solucionAplicada: string;
    registradoPorUserId: string;
    personalInvolucradoIds: number[];
  }): Promise<NovedadRecord>;
}

export interface OperationsAppDeps {
  repo: OperationsRepository;
  ideamClient: IdeamClient;
  verifyToken: TokenVerifier;
  internalServiceKey: string;
}

export function validateBrigadaComposition(experts: ExpertDTO[]): void {
  const counts: Record<FieldRole, number> = {
    JEFE_BRIGADA: 0,
    BOTANICO: 0,
    AUXILIAR: 0,
    COINVESTIGADOR: 0,
  };
  for (const e of experts) {
    counts[e.rol] += 1;
  }

  if (counts.JEFE_BRIGADA !== 1) {
    throw new BadRequestError("Cada brigada debe tener exactamente un (1) Jefe de Brigada (RF-006).");
  }
  if (counts.BOTANICO < 1) {
    throw new BadRequestError("Cada brigada debe incluir al menos un Botánico (RF-006).");
  }
  if (counts.AUXILIAR < 1) {
    throw new BadRequestError("Cada brigada debe incluir al menos un Auxiliar Técnico (RF-006).");
  }
  if (counts.COINVESTIGADOR < 1) {
    throw new BadRequestError("Cada brigada debe incluir al menos un Co-investigador (RF-006).");
  }
}

export function createOperationsApp(deps: OperationsAppDeps): Express {
  const app = express();
  applyBaseSecurity(app);

  app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok", service: "operations-service" });
  });

  // ============================================================================
  // INTERNAL ENDPOINTS (used by field-data-service for ownership checks & reports)
  // ============================================================================
  const internalRouter = express.Router();
  internalRouter.use(requireInternalServiceKey(deps.internalServiceKey));

  internalRouter.get("/investigaciones/:id/summary", async (req, res, next) => {
    try {
      const inv = await deps.repo.findInvestigacionById(req.params.id);
      if (!inv) throw new NotFoundError("Investigación no encontrada.");
      const [tareas, novedades] = await Promise.all([
        deps.repo.listTareas({ investigacionId: inv.id }),
        deps.repo.listNovedades({ investigacionId: inv.id }),
      ]);
      res.status(200).json({ data: { investigacion: inv, tareas, novedades } });
    } catch (err) {
      next(err);
    }
  });

  app.use("/internal", internalRouter);

  // All public routes require verified Ed25519 JWT
  const auth = requireAuth(deps.verifyToken);

  // ============================================================================
  // EXPERTOS (Admin proxy to isolated IDEAM DB adapter)
  // ============================================================================
  app.get("/expertos", auth, requireRole("ADMIN"), async (req, res, next) => {
    try {
      const rol = typeof req.query.rol === "string" ? req.query.rol : undefined;
      const experts = await deps.ideamClient.listExperts(rol);
      res.status(200).json({ data: experts });
    } catch (err) {
      next(err);
    }
  });

  // ============================================================================
  // BRIGADAS (RF-006)
  // ============================================================================
  app.get("/brigadas", auth, async (req, res, next) => {
    try {
      if (req.user!.role === "ADMIN") {
        const brigadas = await deps.repo.listBrigadas();
        res.status(200).json({ data: brigadas });
        return;
      }
      if (!req.user!.idIdeam) {
        res.status(200).json({ data: [] });
        return;
      }
      const own = await deps.repo.findActiveBrigadaByExpertoId(req.user!.idIdeam);
      res.status(200).json({ data: own ? [own] : [] });
    } catch (err) {
      next(err);
    }
  });

  app.post("/brigadas", auth, requireRole("ADMIN"), async (req, res, next) => {
    try {
      const parsed = createBrigadaSchema.parse(req.body);
      const experts = await deps.ideamClient.getExpertsByIds(parsed.expertoIds);
      if (experts.length !== parsed.expertoIds.length) {
        throw new BadRequestError("Uno o más expertos seleccionados no existen en la base de datos del IDEAM.");
      }

      validateBrigadaComposition(experts);

      const busy = await deps.repo.findBusyExpertoIds(parsed.expertoIds);
      if (busy.length > 0) {
        throw new ConflictError(
          `Los expertos con ID [${busy.join(", ")}] ya pertenecen a una brigada activa.`
        );
      }

      const miembros: BrigadaMember[] = experts.map((e) => ({
        expertoId: e.id,
        nombre: e.nombre,
        email: e.email,
        rolEnBrigada: e.rol,
      }));

      const created = await deps.repo.createBrigada(parsed.nombre, miembros);
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  app.patch("/brigadas/:id/estado", auth, requireRole("ADMIN", "JEFE_BRIGADA"), async (req, res, next) => {
    try {
      const id = typeof req.params.id === "string" ? req.params.id : "";
      if (!id) throw new BadRequestError("ID de brigada inválido.");
      const parsed = updateBrigadaEstadoSchema.parse(req.body);
      const brigada = await deps.repo.findBrigadaById(id);
      if (!brigada) throw new NotFoundError("Brigada no encontrada.");

      if (req.user!.role === "JEFE_BRIGADA") {
        const isChief = brigada.miembros.some(
          (m) => m.expertoId === req.user!.idIdeam && m.rolEnBrigada === "JEFE_BRIGADA"
        );
        if (!isChief) {
          throw new ForbiddenError("Solo puedes modificar el estado de tu propia brigada.");
        }
      }

      const updated = await deps.repo.updateBrigadaEstado(brigada.id, parsed.estado);
      res.status(200).json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  // ============================================================================
  // INVESTIGACIONES (RF-003 & RF-011)
  // ============================================================================
  app.get("/investigaciones", auth, async (req, res, next) => {
    try {
      if (req.user!.role === "ADMIN") {
        const items = await deps.repo.listInvestigaciones();
        res.status(200).json({ data: items });
        return;
      }
      if (!req.user!.idIdeam) {
        res.status(200).json({ data: [] });
        return;
      }
      const items = await deps.repo.listInvestigaciones(req.user!.idIdeam);
      res.status(200).json({ data: items });
    } catch (err) {
      next(err);
    }
  });

  app.get("/investigaciones/activa", auth, async (req, res, next) => {
    try {
      if (!req.user!.idIdeam) {
        res.status(200).json({ data: null });
        return;
      }
      const active = await deps.repo.findActiveInvestigacionByExpertoId(req.user!.idIdeam);
      res.status(200).json({ data: active });
    } catch (err) {
      next(err);
    }
  });

  app.get("/investigaciones/:id", auth, async (req, res, next) => {
    try {
      const id = typeof req.params.id === "string" ? req.params.id : "";
      if (!id) throw new BadRequestError("ID de investigación inválido.");
      const inv = await deps.repo.findInvestigacionById(id);
      if (!inv) throw new NotFoundError("Investigación no encontrada.");
      if (req.user!.role !== "ADMIN") {
        const isMember = inv.brigada?.miembros.some((m) => m.expertoId === req.user!.idIdeam);
        if (!isMember) throw new ForbiddenError("No perteneces a la brigada de esta investigación.");
      }
      res.status(200).json({ data: inv });
    } catch (err) {
      next(err);
    }
  });

  app.post("/investigaciones", auth, requireRole("ADMIN"), async (req, res, next) => {
    try {
      const parsed = createInvestigacionSchema.parse(req.body);
      const created = await deps.repo.createInvestigacion({
        ...parsed,
        createdByUserId: req.user!.sub,
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  app.post("/investigaciones/:id/asignar-brigada", auth, requireRole("ADMIN"), async (req, res, next) => {
    try {
      const id = typeof req.params.id === "string" ? req.params.id : "";
      if (!id) throw new BadRequestError("ID de investigación inválido.");
      const { brigadaId } = assignBrigadaSchema.parse(req.body);
      const inv = await deps.repo.findInvestigacionById(id);
      if (!inv) throw new NotFoundError("Investigación no encontrada.");
      if (inv.brigadaId) {
        throw new ConflictError("Esta investigación ya tiene una brigada asignada.");
      }

      const brigada = await deps.repo.findBrigadaById(brigadaId);
      if (!brigada) throw new NotFoundError("Brigada no encontrada.");
      if (brigada.estado !== "DISPONIBLE") {
        throw new ConflictError("Solo se pueden asignar brigadas en estado DISPONIBLE (RF-011).");
      }

      validateBrigadaComposition(
        brigada.miembros.map((m) => ({
          id: m.expertoId,
          nombre: m.nombre,
          email: m.email,
          rol: m.rolEnBrigada,
          especialidad: "",
        }))
      );

      const updated = await deps.repo.assignBrigadaToInvestigacion(inv.id, brigada.id);
      res.status(200).json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  app.patch("/investigaciones/:id/estado", auth, requireRole("ADMIN"), async (req, res, next) => {
    try {
      const id = typeof req.params.id === "string" ? req.params.id : "";
      if (!id) throw new BadRequestError("ID de investigación inválido.");
      const { estado } = updateInvestigacionEstadoSchema.parse(req.body);
      const updated = await deps.repo.updateInvestigacionEstado(id, estado);
      if (!updated) throw new NotFoundError("Investigación no encontrada.");
      res.status(200).json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  // ============================================================================
  // TAREAS (RF-008 & RF-009 — Predefined catalog + strict member isolation)
  // ============================================================================
  app.get("/tareas/plantillas", auth, async (_req, res, next) => {
    try {
      const plantillas = await deps.repo.listTareaPlantillas();
      res.status(200).json({ data: plantillas });
    } catch (err) {
      next(err);
    }
  });

  app.get("/tareas", auth, async (req, res, next) => {
    try {
      const investigacionId =
        typeof req.query.investigacionId === "string" ? req.query.investigacionId : undefined;
      const estado = typeof req.query.estado === "string" ? req.query.estado : undefined;
      const asignadoQuery =
        typeof req.query.asignadoExpertoId === "string"
          ? Number(req.query.asignadoExpertoId)
          : undefined;

      if (req.user!.role === "ADMIN") {
        const tareas = await deps.repo.listTareas({
          investigacionId,
          estado,
          asignadoExpertoId: Number.isInteger(asignadoQuery) ? asignadoQuery : undefined,
        });
        res.status(200).json({ data: tareas });
        return;
      }

      if (!req.user!.idIdeam) {
        res.status(200).json({ data: [] });
        return;
      }

      const myInvs = await deps.repo.listInvestigaciones(req.user!.idIdeam);
      const allowedInvestigacionIds = myInvs.map((i) => i.id);
      if (allowedInvestigacionIds.length === 0) {
        res.status(200).json({ data: [] });
        return;
      }

      if (req.user!.role === "JEFE_BRIGADA") {
        const tareas = await deps.repo.listTareas({
          investigacionId,
          estado,
          asignadoExpertoId: Number.isInteger(asignadoQuery) ? asignadoQuery : undefined,
          allowedInvestigacionIds,
        });
        res.status(200).json({ data: tareas });
        return;
      }

      // RF-009: Subordinate members ONLY see their own assigned tasks (Anti-IDOR)
      const tareas = await deps.repo.listTareas({
        investigacionId,
        estado,
        asignadoExpertoId: req.user!.idIdeam,
        allowedInvestigacionIds,
      });
      res.status(200).json({ data: tareas });
    } catch (err) {
      next(err);
    }
  });

  app.post("/tareas", auth, requireRole("JEFE_BRIGADA"), async (req, res, next) => {
    try {
      const parsed = createTareaSchema.parse(req.body);
      const inv = await deps.repo.findInvestigacionById(parsed.investigacionId);
      if (!inv || !inv.brigada) {
        throw new NotFoundError("Investigación o brigada asignada no encontrada.");
      }

      const isChief = inv.brigada.miembros.some(
        (m) => m.expertoId === req.user!.idIdeam && m.rolEnBrigada === "JEFE_BRIGADA"
      );
      if (!isChief) {
        throw new ForbiddenError("Solo el Jefe de Brigada asignado puede crear tareas en esta investigación.");
      }

      const targetMember = inv.brigada.miembros.find((m) => m.expertoId === parsed.asignadoExpertoId);
      if (
        !targetMember ||
        !(SUBORDINATE_FIELD_ROLES as readonly string[]).includes(targetMember.rolEnBrigada)
      ) {
        throw new BadRequestError(
          "Las tareas solo pueden asignarse a miembros subordinados de la misma brigada (RF-008)."
        );
      }

      const created = await deps.repo.createTarea({
        investigacionId: inv.id,
        plantillaId: parsed.plantillaId ?? null,
        titulo: parsed.titulo,
        descripcion: parsed.descripcion,
        asignadoExpertoId: parsed.asignadoExpertoId,
        creadoPorUserId: req.user!.sub,
        fechaLimite: parsed.fechaLimite,
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  app.patch("/tareas/:id/estado", auth, async (req, res, next) => {
    try {
      const id = typeof req.params.id === "string" ? req.params.id : "";
      if (!id) throw new BadRequestError("ID de tarea inválido.");
      const { estado } = updateTareaEstadoSchema.parse(req.body);
      const tarea = await deps.repo.findTareaById(id);
      if (!tarea) throw new NotFoundError("Tarea no encontrada.");

      const inv = await deps.repo.findInvestigacionById(tarea.investigacionId);
      const isChief = inv?.brigada?.miembros.some(
        (m) => m.expertoId === req.user!.idIdeam && m.rolEnBrigada === "JEFE_BRIGADA"
      );
      const isAssignee = req.user!.idIdeam !== null && tarea.asignadoExpertoId === req.user!.idIdeam;

      if (req.user!.role !== "ADMIN" && !isChief && !isAssignee) {
        throw new ForbiddenError("No tienes permisos para actualizar el estado de esta tarea.");
      }

      const updated = await deps.repo.updateTareaEstado(tarea.id, estado);
      if (!updated) throw new NotFoundError("Tarea no encontrada.");
      res.status(200).json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  // ============================================================================
  // NOVEDADES (RF-001 — Only Jefe de Brigada creates; Admin & brigade members read + filter)
  // ============================================================================
  app.get("/novedades", auth, async (req, res, next) => {
    try {
      const investigacionId =
        typeof req.query.investigacionId === "string" ? req.query.investigacionId : undefined;
      const categoria = typeof req.query.categoria === "string" ? req.query.categoria : undefined;
      const fechaDesde = typeof req.query.fechaDesde === "string" ? req.query.fechaDesde : undefined;
      const fechaHasta = typeof req.query.fechaHasta === "string" ? req.query.fechaHasta : undefined;
      const expertoId =
        typeof req.query.expertoId === "string" && Number.isInteger(Number(req.query.expertoId))
          ? Number(req.query.expertoId)
          : undefined;

      if (req.user!.role === "ADMIN") {
        const items = await deps.repo.listNovedades({
          investigacionId,
          categoria,
          fechaDesde,
          fechaHasta,
          expertoId,
        });
        res.status(200).json({ data: items });
        return;
      }

      if (!req.user!.idIdeam) {
        res.status(200).json({ data: [] });
        return;
      }

      const myInvs = await deps.repo.listInvestigaciones(req.user!.idIdeam);
      const allowedInvestigacionIds = myInvs.map((i) => i.id);
      if (allowedInvestigacionIds.length === 0) {
        res.status(200).json({ data: [] });
        return;
      }

      const items = await deps.repo.listNovedades({
        investigacionId,
        categoria,
        fechaDesde,
        fechaHasta,
        expertoId,
        allowedInvestigacionIds,
      });
      res.status(200).json({ data: items });
    } catch (err) {
      next(err);
    }
  });

  app.post("/novedades", auth, requireRole("JEFE_BRIGADA"), async (req, res, next) => {
    try {
      const parsed = createNovedadSchema.parse(req.body);
      const inv = await deps.repo.findInvestigacionById(parsed.investigacionId);
      if (!inv || !inv.brigada) {
        throw new NotFoundError("Investigación activa no encontrada.");
      }

      const isChief = inv.brigada.miembros.some(
        (m) => m.expertoId === req.user!.idIdeam && m.rolEnBrigada === "JEFE_BRIGADA"
      );
      if (!isChief) {
        throw new ForbiddenError("Solo el Jefe de Brigada asignado puede registrar novedades (RF-001).");
      }

      const brigadeMemberIds = new Set(inv.brigada.miembros.map((m) => m.expertoId));
      const invalidIds = parsed.personalInvolucradoIds.filter((id) => !brigadeMemberIds.has(id));
      if (invalidIds.length > 0) {
        throw new BadRequestError(
          `El personal involucrado [${invalidIds.join(", ")}] no pertenece a la brigada asignada.`
        );
      }

      const created = await deps.repo.createNovedad({
        ...parsed,
        registradoPorUserId: req.user!.sub,
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  app.use(errorHandler);
  return app;
}
