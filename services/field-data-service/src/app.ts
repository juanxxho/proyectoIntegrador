import crypto from "node:crypto";
import express, { type Express } from "express";
import multer from "multer";
import {
  applyBaseSecurity,
  BadRequestError,
  createFotoMetadataSchema,
  createInventarioBatchSchema,
  createMuestraSchema,
  errorHandler,
  ForbiddenError,
  generateReporteSchema,
  NotFoundError,
  requireAuth,
  requireRole,
  type AuthUser,
  type TokenVerifier,
} from "@ifn/shared";
import { validateAndSanitizeImage, type ObjectStorage, type SafeImageMime } from "./media.js";
import {
  buildReportFilename,
  generateExcelReport,
  generatePdfReport,
  type EmailDispatcher,
  type ReportDataBundle,
} from "./reports.js";

export interface CatalogoMaterial {
  id: string;
  codigo: string;
  nombre: string;
  categoria: "EQUIPOS" | "HERRAMIENTAS" | "MATERIALES" | "EPP";
  unidad: string;
}

export interface InventarioRecord {
  id: string;
  investigacionId: string;
  fase: "INICIAL" | "FINAL";
  catalogoMaterialId: string;
  codigo: string;
  nombre: string;
  categoria: string;
  unidad: string;
  cantidad: number;
  observaciones: string;
  registradoPorUserId: string;
  createdAt: string;
}

export interface MuestraRecord {
  id: string;
  investigacionId: string;
  codigoMuestra: string;
  nombreComun: string;
  especie: string;
  ubicacion: string;
  fisonomiaBosque: string;
  presenciaLianas: boolean;
  caracteristicasSimpleVista: string;
  tamanoIndividuoCm: number;
  determinacionCampo: string;
  observaciones: string;
  fechaRecoleccion: string;
  camposPersonalizados: Record<string, string | number | boolean>;
  botanicoUserId: string;
  botanicoExpertoId: number | null;
  createdAt: string;
}

export interface FotoRecord {
  id: string;
  investigacionId: string;
  objectKey: string;
  mimeType: SafeImageMime;
  sizeBytes: number;
  descripcion: string;
  gpsActivo: boolean;
  latitud: number;
  longitud: number;
  auxiliarUserId: string;
  auxiliarExpertoId: number | null;
  createdAt: string;
}

export interface ReporteRecord {
  id: string;
  investigacionId: string;
  nombreArchivo: string;
  formato: "PDF" | "EXCEL";
  objectKey: string;
  generadoPorUserId: string;
  enviadoCorreo: boolean;
  correoDestino: string | null;
  createdAt: string;
}

export interface OperationsSummaryClient {
  getInvestigacionSummary(investigacionId: string): Promise<{
    investigacion: ReportDataBundle["investigacion"];
    tareas: ReportDataBundle["tareas"];
    novedades: ReportDataBundle["novedades"];
  } | null>;
}

export interface FieldDataRepository {
  listCatalogoMateriales(): Promise<CatalogoMaterial[]>;
  listInventario(investigacionId?: string, fase?: string): Promise<InventarioRecord[]>;
  upsertInventarioBatch(input: {
    investigacionId: string;
    fase: "INICIAL" | "FINAL";
    registradoPorUserId: string;
    items: Array<{ catalogoMaterialId: string; cantidad: number; observaciones: string }>;
  }): Promise<InventarioRecord[]>;

  listMuestras(investigacionId?: string): Promise<MuestraRecord[]>;
  createMuestra(input: Omit<MuestraRecord, "id" | "createdAt">): Promise<MuestraRecord>;

  listFotos(investigacionId?: string): Promise<FotoRecord[]>;
  findFotoById(id: string): Promise<FotoRecord | null>;
  createFoto(input: Omit<FotoRecord, "id" | "createdAt">): Promise<FotoRecord>;

  listReportes(investigacionId?: string): Promise<ReporteRecord[]>;
  findReporteById(id: string): Promise<ReporteRecord | null>;
  createReporte(input: Omit<ReporteRecord, "id" | "createdAt">): Promise<ReporteRecord>;
}

export interface FieldDataAppDeps {
  repo: FieldDataRepository;
  opsClient: OperationsSummaryClient;
  storage: ObjectStorage;
  emailDispatcher: EmailDispatcher;
  defaultAdminEmail: string;
  verifyToken: TokenVerifier;
}

function assertInvestigationAccess(
  user: AuthUser,
  summary: { investigacion: ReportDataBundle["investigacion"] },
  requiredRoleInBrigade?: string
): void {
  if (user.role === "ADMIN") return;
  const member = summary.investigacion.brigada?.miembros.find((m) => m.expertoId === user.idIdeam);
  if (!member) {
    throw new ForbiddenError("No perteneces a la brigada asignada a esta investigación.");
  }
  if (requiredRoleInBrigade && member.rolEnBrigada !== requiredRoleInBrigade) {
    throw new ForbiddenError("Tu rol dentro de la brigada no autoriza esta operación.");
  }
}

export function createFieldDataApp(deps: FieldDataAppDeps): Express {
  const app = express();
  applyBaseSecurity(app);

  // Multer 2.x memory storage — bounded at 5 MB, single file; never writes unvalidated bytes to disk
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 5 * 1024 * 1024,
      files: 1,
    },
  });

  app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok", service: "field-data-service" });
  });

  const auth = requireAuth(deps.verifyToken);

  // ============================================================================
  // INVENTARIO IFN (RF-002 — Official non-editable catalog + INICIAL/FINAL phases)
  // ============================================================================
  app.get("/inventario/catalogo", auth, async (_req, res, next) => {
    try {
      const catalogo = await deps.repo.listCatalogoMateriales();
      res.status(200).json({ data: catalogo });
    } catch (err) {
      next(err);
    }
  });

  app.get("/inventario", auth, async (req, res, next) => {
    try {
      const investigacionId =
        typeof req.query.investigacionId === "string" ? req.query.investigacionId : undefined;
      const fase = typeof req.query.fase === "string" ? req.query.fase : undefined;

      if (req.user!.role !== "ADMIN") {
        if (!investigacionId) {
          throw new BadRequestError("Debe indicar el parámetro investigacionId.");
        }
        const summary = await deps.opsClient.getInvestigacionSummary(investigacionId);
        if (!summary) throw new NotFoundError("Investigación no encontrada.");
        assertInvestigationAccess(req.user!, summary);
      }

      const items = await deps.repo.listInventario(investigacionId, fase);
      res.status(200).json({ data: items });
    } catch (err) {
      next(err);
    }
  });

  app.post("/inventario", auth, requireRole("JEFE_BRIGADA", "ADMIN"), async (req, res, next) => {
    try {
      const parsed = createInventarioBatchSchema.parse(req.body);
      const summary = await deps.opsClient.getInvestigacionSummary(parsed.investigacionId);
      if (!summary) throw new NotFoundError("Investigación no encontrada.");
      assertInvestigationAccess(req.user!, summary, "JEFE_BRIGADA");

      const saved = await deps.repo.upsertInventarioBatch({
        investigacionId: parsed.investigacionId,
        fase: parsed.fase,
        registradoPorUserId: req.user!.sub,
        items: parsed.items,
      });
      res.status(201).json({ data: saved });
    } catch (err) {
      next(err);
    }
  });

  // ============================================================================
  // MUESTRAS BOTÁNICAS (RF-010 — Only BOTANICO creates; identity strictly from token)
  // ============================================================================
  app.get("/muestras", auth, async (req, res, next) => {
    try {
      const investigacionId =
        typeof req.query.investigacionId === "string" ? req.query.investigacionId : undefined;

      if (req.user!.role !== "ADMIN") {
        if (!investigacionId) {
          throw new BadRequestError("Debe indicar el parámetro investigacionId.");
        }
        const summary = await deps.opsClient.getInvestigacionSummary(investigacionId);
        if (!summary) throw new NotFoundError("Investigación no encontrada.");
        assertInvestigationAccess(req.user!, summary);
      }

      const muestras = await deps.repo.listMuestras(investigacionId);
      res.status(200).json({ data: muestras });
    } catch (err) {
      next(err);
    }
  });

  app.post("/muestras", auth, requireRole("BOTANICO"), async (req, res, next) => {
    try {
      const parsed = createMuestraSchema.parse(req.body);
      const summary = await deps.opsClient.getInvestigacionSummary(parsed.investigacionId);
      if (!summary) throw new NotFoundError("Investigación no encontrada.");
      assertInvestigationAccess(req.user!, summary, "BOTANICO");

      // Botanist identity ALWAYS derived from verified token, never req.body (Anti-IDOR)
      const created = await deps.repo.createMuestra({
        investigacionId: parsed.investigacionId,
        codigoMuestra: parsed.codigoMuestra,
        nombreComun: parsed.nombreComun,
        especie: parsed.especie,
        ubicacion: parsed.ubicacion,
        fisonomiaBosque: parsed.fisonomiaBosque,
        presenciaLianas: parsed.presenciaLianas,
        caracteristicasSimpleVista: parsed.caracteristicasSimpleVista,
        tamanoIndividuoCm: parsed.tamanoIndividuoCm,
        determinacionCampo: parsed.determinacionCampo,
        observaciones: parsed.observaciones,
        fechaRecoleccion: parsed.fechaRecoleccion ?? new Date().toISOString().slice(0, 10),
        camposPersonalizados: parsed.camposPersonalizados,
        botanicoUserId: req.user!.sub,
        botanicoExpertoId: req.user!.idIdeam,
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  // ============================================================================
  // FOTOS GPS (RF-005 — Only AUXILIAR uploads; GPS mandatory; magic bytes + sharp + MinIO)
  // ============================================================================
  app.get("/fotos", auth, async (req, res, next) => {
    try {
      const investigacionId =
        typeof req.query.investigacionId === "string" ? req.query.investigacionId : undefined;

      if (req.user!.role !== "ADMIN") {
        if (!investigacionId) {
          throw new BadRequestError("Debe indicar el parámetro investigacionId.");
        }
        const summary = await deps.opsClient.getInvestigacionSummary(investigacionId);
        if (!summary) throw new NotFoundError("Investigación no encontrada.");
        assertInvestigationAccess(req.user!, summary);
      }

      const fotos = await deps.repo.listFotos(investigacionId);
      res.status(200).json({ data: fotos });
    } catch (err) {
      next(err);
    }
  });

  app.post("/fotos", auth, requireRole("AUXILIAR"), upload.single("foto"), async (req, res, next) => {
    try {
      if (!req.file) {
        throw new BadRequestError("Debe adjuntar una imagen en el campo 'foto'.");
      }

      const meta = createFotoMetadataSchema.parse(req.body);
      const summary = await deps.opsClient.getInvestigacionSummary(meta.investigacionId);
      if (!summary) throw new NotFoundError("Investigación no encontrada.");
      assertInvestigationAccess(req.user!, summary, "AUXILIAR");

      const sanitized = await validateAndSanitizeImage(req.file.buffer);
      const objectKey = `fotos/${meta.investigacionId}/${crypto.randomUUID()}.${sanitized.ext}`;

      await deps.storage.putObject(objectKey, sanitized.buffer, sanitized.mimeType);

      const created = await deps.repo.createFoto({
        investigacionId: meta.investigacionId,
        objectKey,
        mimeType: sanitized.mimeType,
        sizeBytes: sanitized.sizeBytes,
        descripcion: meta.descripcion,
        gpsActivo: true,
        latitud: meta.latitud,
        longitud: meta.longitud,
        auxiliarUserId: req.user!.sub,
        auxiliarExpertoId: req.user!.idIdeam,
      });

      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  // Authenticated private photo stream (replaces unauthenticated static /uploads)
  app.get("/fotos/:id/archivo", auth, async (req, res, next) => {
    try {
      const id = typeof req.params.id === "string" ? req.params.id : "";
      if (!id) throw new BadRequestError("ID de fotografía inválido.");
      const foto = await deps.repo.findFotoById(id);
      if (!foto) throw new NotFoundError("Fotografía no encontrada.");

      const summary = await deps.opsClient.getInvestigacionSummary(foto.investigacionId);
      if (!summary) throw new NotFoundError("Investigación no encontrada.");
      assertInvestigationAccess(req.user!, summary);

      const fileBuffer = await deps.storage.getObject(foto.objectKey);
      res.setHeader("Content-Type", foto.mimeType);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Disposition", `inline; filename="${foto.id}.${foto.mimeType.split("/")[1]}"`);
      res.setHeader("Cache-Control", "private, max-age=300");
      res.status(200).send(fileBuffer);
    } catch (err) {
      next(err);
    }
  });

  // ============================================================================
  // REPORTES PDF / EXCEL (RF-004 & RF-007 — Real generation, persisted + email)
  // ============================================================================
  app.get("/reportes", auth, requireRole("ADMIN", "JEFE_BRIGADA"), async (req, res, next) => {
    try {
      const investigacionId =
        typeof req.query.investigacionId === "string" ? req.query.investigacionId : undefined;

      if (req.user!.role !== "ADMIN") {
        if (!investigacionId) {
          throw new BadRequestError("Debe indicar el parámetro investigacionId.");
        }
        const summary = await deps.opsClient.getInvestigacionSummary(investigacionId);
        if (!summary) throw new NotFoundError("Investigación no encontrada.");
        assertInvestigationAccess(req.user!, summary, "JEFE_BRIGADA");
      }

      const reportes = await deps.repo.listReportes(investigacionId);
      res.status(200).json({ data: reportes });
    } catch (err) {
      next(err);
    }
  });

  app.post("/reportes/generar", auth, requireRole("ADMIN", "JEFE_BRIGADA"), async (req, res, next) => {
    try {
      const parsed = generateReporteSchema.parse(req.body);
      const summary = await deps.opsClient.getInvestigacionSummary(parsed.investigacionId);
      if (!summary) throw new NotFoundError("Investigación no encontrada.");
      assertInvestigationAccess(req.user!, summary, "JEFE_BRIGADA");

      const [inventario, muestras, fotos] = await Promise.all([
        deps.repo.listInventario(parsed.investigacionId),
        deps.repo.listMuestras(parsed.investigacionId),
        deps.repo.listFotos(parsed.investigacionId),
      ]);

      const bundle: ReportDataBundle = {
        investigacion: summary.investigacion,
        tareas: summary.tareas,
        novedades: summary.novedades,
        inventario,
        muestras,
        fotos,
      };

      const nombreArchivo = buildReportFilename(
        summary.investigacion.nombre,
        summary.investigacion.fechaInicio,
        summary.investigacion.fechaFin,
        parsed.formato
      );

      const content =
        parsed.formato === "PDF"
          ? await generatePdfReport(bundle)
          : await generateExcelReport(bundle);

      const contentType =
        parsed.formato === "PDF"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

      const objectKey = `reportes/${parsed.investigacionId}/${crypto.randomUUID()}_${nombreArchivo}`;
      await deps.storage.putObject(objectKey, content, contentType);

      let enviadoCorreo = false;
      const correoDestino = parsed.correoDestino ?? deps.defaultAdminEmail;
      if (parsed.enviarCorreo && correoDestino) {
        enviadoCorreo = await deps.emailDispatcher.sendReportEmail({
          to: correoDestino,
          subject: `[IFN IDEAM] Informe de Investigación: ${summary.investigacion.nombre}`,
          text: `Adjunto se encuentra el informe oficial (${parsed.formato}) de la investigación "${summary.investigacion.nombre}" (${summary.investigacion.municipio}, ${summary.investigacion.departamento}).`,
          filename: nombreArchivo,
          content,
          contentType,
        });
      }

      const saved = await deps.repo.createReporte({
        investigacionId: parsed.investigacionId,
        nombreArchivo,
        formato: parsed.formato,
        objectKey,
        generadoPorUserId: req.user!.sub,
        enviadoCorreo,
        correoDestino: enviadoCorreo ? correoDestino : null,
      });

      res.status(201).json({ data: saved });
    } catch (err) {
      next(err);
    }
  });

  app.get("/reportes/:id/descargar", auth, requireRole("ADMIN", "JEFE_BRIGADA"), async (req, res, next) => {
    try {
      const id = typeof req.params.id === "string" ? req.params.id : "";
      if (!id) throw new BadRequestError("ID de reporte inválido.");
      const reporte = await deps.repo.findReporteById(id);
      if (!reporte) throw new NotFoundError("Reporte no encontrado.");

      const summary = await deps.opsClient.getInvestigacionSummary(reporte.investigacionId);
      if (!summary) throw new NotFoundError("Investigación no encontrada.");
      assertInvestigationAccess(req.user!, summary, "JEFE_BRIGADA");

      const content = await deps.storage.getObject(reporte.objectKey);
      const contentType =
        reporte.formato === "PDF"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

      res.setHeader("Content-Type", contentType);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Disposition", `attachment; filename="${reporte.nombreArchivo}"`);
      res.status(200).send(content);
    } catch (err) {
      next(err);
    }
  });

  app.use(errorHandler);
  return app;
}
