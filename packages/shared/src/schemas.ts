import { z } from "zod";
import { FIELD_ROLES, ROLES } from "./roles.js";

export const passwordPolicySchema = z
  .string()
  .min(12, "La contraseña debe tener al menos 12 caracteres.")
  .max(128, "La contraseña excede el límite permitido.")
  .regex(/[A-Z]/, "Debe incluir al menos una letra mayúscula.")
  .regex(/[a-z]/, "Debe incluir al menos una letra minúscula.")
  .regex(/[0-9]/, "Debe incluir al menos un número.")
  .regex(/[^A-Za-z0-9]/, "Debe incluir al menos un carácter especial.");

// Public self-registration ONLY allows verified IDEAM field roles — NEVER ADMIN
export const publicRegisterSchema = z.object({
  email: z.string().trim().toLowerCase().email("Correo electrónico inválido.").max(120),
  password: passwordPolicySchema,
  role: z.enum(FIELD_ROLES, {
    errorMap: () => ({
      message: "El auto-registro solo está permitido para roles de campo validados en IDEAM.",
    }),
  }),
});

export const adminCreateUserSchema = z.object({
  email: z.string().trim().toLowerCase().email("Correo electrónico inválido.").max(120),
  name: z.string().trim().min(2).max(120),
  password: passwordPolicySchema,
  role: z.enum(ROLES),
  idIdeam: z.number().int().positive().nullable().optional(),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  role: z.enum(ROLES).optional(),
  isActive: z.boolean().optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Correo electrónico inválido."),
  password: z.string().min(1, "La contraseña es requerida.").max(128),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// RF-006: Brigadas (supports 1 jefe, >=1 botanico, >=1 auxiliar, >=1 coinvestigador)
export const createBrigadaSchema = z.object({
  nombre: z.string().trim().min(3, "Nombre demasiado corto.").max(120),
  expertoIds: z
    .array(z.number().int().positive())
    .min(4, "Una brigada requiere al menos 4 especialistas (jefe, botánico, auxiliar y co-investigador).")
    .max(20, "Máximo 20 integrantes por brigada.")
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "No se pueden duplicar expertos dentro de la misma brigada.",
    }),
});

export const updateBrigadaEstadoSchema = z.object({
  estado: z.enum(["DISPONIBLE", "ASIGNADA", "EN_CURSO", "FINALIZADA"]),
});

// RF-003 & RF-011: Investigaciones
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createInvestigacionSchema = z
  .object({
    nombre: z.string().trim().min(3).max(150),
    departamento: z.string().trim().min(2).max(100),
    municipio: z.string().trim().min(2).max(100),
    fechaInicio: z.string().regex(isoDateRegex, "Formato de fecha inválido (YYYY-MM-DD)."),
    fechaFin: z.string().regex(isoDateRegex, "Formato de fecha inválido (YYYY-MM-DD)."),
  })
  .refine((data) => data.fechaFin >= data.fechaInicio, {
    message: "La fecha final debe ser mayor o igual a la fecha de inicio.",
    path: ["fechaFin"],
  });

export const assignBrigadaSchema = z.object({
  brigadaId: z.string().uuid("ID de brigada inválido."),
});

export const updateInvestigacionEstadoSchema = z.object({
  estado: z.enum(["PLANIFICADA", "EN_CURSO", "FINALIZADA", "CANCELADA"]),
});

// RF-008 & RF-009: Tareas
export const TAREA_ESTADOS = ["PENDIENTE", "EN_CURSO", "COMPLETADA"] as const;

export const createTareaSchema = z.object({
  investigacionId: z.string().uuid(),
  plantillaId: z.string().uuid().nullable().optional(),
  titulo: z.string().trim().min(3).max(160),
  descripcion: z.string().trim().max(1000).optional().default(""),
  asignadoExpertoId: z.number().int().positive(),
  fechaLimite: z.string().regex(isoDateRegex, "Formato de fecha límite inválido (YYYY-MM-DD)."),
});

export const updateTareaEstadoSchema = z.object({
  estado: z.enum(TAREA_ESTADOS),
});

// RF-001: Novedades
export const NOVEDAD_GRAVEDADES = ["BAJA", "MEDIA", "GRAVE"] as const;
export const NOVEDAD_CATEGORIAS = [
  "CLIMA",
  "EQUIPO_DANADO",
  "CAMBIO_RUTA",
  "AUSENCIA_PERSONAL",
  "SEGURIDAD",
  "LOGISTICA",
  "OTRA",
] as const;

export const createNovedadSchema = z.object({
  investigacionId: z.string().uuid(),
  nombre: z.string().trim().min(3).max(160),
  fechaIncidente: z.string().regex(isoDateRegex, "Formato de fecha inválido (YYYY-MM-DD)."),
  categoria: z.enum(NOVEDAD_CATEGORIAS),
  gravedad: z.enum(NOVEDAD_GRAVEDADES),
  descripcion: z.string().trim().min(5).max(2000),
  solucionAplicada: z.string().trim().max(1500).optional().default(""),
  personalInvolucradoIds: z.array(z.number().int().positive()).min(1, "Seleccione al menos una persona involucrada.").max(20),
});

// RF-002: Inventario IFN (Inicial / Final con catálogo oficial)
export const INVENTARIO_FASES = ["INICIAL", "FINAL"] as const;

export const createInventarioBatchSchema = z.object({
  investigacionId: z.string().uuid(),
  fase: z.enum(INVENTARIO_FASES),
  items: z
    .array(
      z.object({
        catalogoMaterialId: z.string().uuid(),
        cantidad: z.number().int().min(0).max(10000),
        observaciones: z.string().trim().max(500).optional().default(""),
      })
    )
    .min(1, "Debe seleccionar al menos un ítem del catálogo oficial IFN.")
    .max(100),
});

// RF-010: Muestras Botánicas (Manual IFN + campos extensibles)
export const createMuestraSchema = z.object({
  investigacionId: z.string().uuid(),
  codigoMuestra: z.string().trim().min(2).max(60),
  nombreComun: z.string().trim().min(2).max(120),
  especie: z.string().trim().min(2).max(150),
  ubicacion: z.string().trim().min(2).max(255),
  fisonomiaBosque: z.enum([
    "BOSQUE_DENSO_ALTO",
    "BOSQUE_DENSO_BAJO",
    "BOSQUE_ABIERTO",
    "BOSQUE_FRAGMENTADO",
    "BOSQUE_GALERIA",
    "VEGETACION_SECUNDARIA",
  ]),
  presenciaLianas: z.boolean(),
  caracteristicasSimpleVista: z.string().trim().min(3).max(1000),
  tamanoIndividuoCm: z.number().positive().max(15000),
  determinacionCampo: z.string().trim().min(2).max(200),
  observaciones: z.string().trim().max(2000).optional().default(""),
  fechaRecoleccion: z.string().regex(isoDateRegex).optional(),
  camposPersonalizados: z.record(z.string().max(60), z.union([z.string().max(300), z.number(), z.boolean()])).optional().default({}),
});

// RF-005: Fotografías (GPS obligatorio)
export const createFotoMetadataSchema = z.object({
  investigacionId: z.string().uuid(),
  descripcion: z.string().trim().min(3).max(500),
  gpsActivo: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) => v === true || v === "true")
    .refine((v) => v === true, {
      message: "El GPS del dispositivo debe estar activo para registrar fotografías de campo (RF-005).",
    }),
  latitud: z.coerce.number().min(-90).max(90),
  longitud: z.coerce.number().min(-180).max(180),
});

// RF-004 & RF-007: Reportes PDF / Excel
export const generateReporteSchema = z.object({
  investigacionId: z.string().uuid(),
  formato: z.enum(["PDF", "EXCEL"]).default("PDF"),
  enviarCorreo: z.boolean().optional().default(true),
  correoDestino: z.string().trim().toLowerCase().email().optional(),
});
