import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import nodemailer from "nodemailer";
import { Pool } from "pg";
import { createTokenVerifier, logger, runSqlMigrations } from "@ifn/shared";
import {
  createFieldDataApp,
  type CatalogoMaterial,
  type FieldDataRepository,
  type FotoRecord,
  type InventarioRecord,
  type MuestraRecord,
  type OperationsSummaryClient,
  type ReporteRecord,
} from "./app.js";
import type { ObjectStorage } from "./media.js";
import type { EmailDispatcher, ReportDataBundle } from "./reports.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

class S3ObjectStorage implements ObjectStorage {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: { endpoint: string; region: string; bucket: string; accessKey: string; secretKey: string }) {
    this.bucket = config.bucket;
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.accessKey,
        secretAccessKey: config.secretKey,
      },
    });
  }

  async ensureBucket(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
      logger.info({ bucket: this.bucket }, "Created private S3/MinIO bucket");
    }
  }

  async putObject(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      })
    );
  }

  async getObject(key: string): Promise<Buffer> {
    const response = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key })
    );
    const bytes = await response.Body?.transformToByteArray();
    if (!bytes) throw new Error("Empty object returned from storage");
    return Buffer.from(bytes);
  }
}

class SmtpEmailDispatcher implements EmailDispatcher {
  private readonly transporter: nodemailer.Transporter;
  private readonly from: string;

  constructor(config: { host: string; port: number; secure: boolean; user?: string; pass?: string; from: string }) {
    this.from = config.from;
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      ...(config.user ? { auth: { user: config.user, pass: config.pass } } : {}),
    });
  }

  async sendReportEmail(input: {
    to: string;
    subject: string;
    text: string;
    filename: string;
    content: Buffer;
    contentType: string;
  }): Promise<boolean> {
    try {
      await this.transporter.sendMail({
        from: this.from,
        to: input.to,
        subject: input.subject,
        text: input.text,
        attachments: [
          {
            filename: input.filename,
            content: input.content,
            contentType: input.contentType,
          },
        ],
      });
      return true;
    } catch (err) {
      logger.warn({ err, to: input.to }, "Failed to send automated report email");
      return false;
    }
  }
}

class HttpOperationsSummaryClient implements OperationsSummaryClient {
  constructor(private readonly baseUrl: string, private readonly internalKey: string) {}

  async getInvestigacionSummary(investigacionId: string) {
    const res = await fetch(
      `${this.baseUrl}/internal/investigaciones/${encodeURIComponent(investigacionId)}/summary`,
      {
        headers: { "x-internal-service-key": this.internalKey },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Operations service error (${res.status})`);
    const body = (await res.json()) as {
      data: {
        investigacion: ReportDataBundle["investigacion"];
        tareas: ReportDataBundle["tareas"];
        novedades: ReportDataBundle["novedades"];
      };
    };
    return body.data;
  }
}

class PgFieldDataRepository implements FieldDataRepository {
  constructor(private readonly pool: Pool) {}

  async listCatalogoMateriales(): Promise<CatalogoMaterial[]> {
    const r = await this.pool.query<CatalogoMaterial>(
      `SELECT id, codigo, nombre, categoria, unidad FROM field.catalogo_materiales ORDER BY categoria, codigo`
    );
    return r.rows;
  }

  async listInventario(investigacionId?: string, fase?: string): Promise<InventarioRecord[]> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    let i = 1;
    if (investigacionId) {
      clauses.push(`r.investigacion_id = $${i++}`);
      params.push(investigacionId);
    }
    if (fase) {
      clauses.push(`r.fase = $${i++}`);
      params.push(fase);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const r = await this.pool.query<InventarioRecord>(
      `SELECT r.id, r.investigacion_id AS "investigacionId", r.fase,
              r.catalogo_material_id AS "catalogoMaterialId",
              c.codigo, c.nombre, c.categoria, c.unidad,
              r.cantidad, r.observaciones, r.registrado_por_user_id AS "registradoPorUserId",
              r.created_at AS "createdAt"
       FROM field.inventario_registros r
       INNER JOIN field.catalogo_materiales c ON c.id = r.catalogo_material_id
       ${where}
       ORDER BY r.fase ASC, c.categoria ASC, c.codigo ASC`,
      params
    );
    return r.rows;
  }

  async upsertInventarioBatch(input: {
    investigacionId: string;
    fase: "INICIAL" | "FINAL";
    registradoPorUserId: string;
    items: Array<{ catalogoMaterialId: string; cantidad: number; observaciones: string }>;
  }): Promise<InventarioRecord[]> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      for (const item of input.items) {
        await client.query(
          `INSERT INTO field.inventario_registros
             (investigacion_id, fase, catalogo_material_id, cantidad, observaciones, registrado_por_user_id)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (investigacion_id, fase, catalogo_material_id)
           DO UPDATE SET cantidad = EXCLUDED.cantidad, observaciones = EXCLUDED.observaciones,
                         registrado_por_user_id = EXCLUDED.registrado_por_user_id`,
          [
            input.investigacionId,
            input.fase,
            item.catalogoMaterialId,
            item.cantidad,
            item.observaciones,
            input.registradoPorUserId,
          ]
        );
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
    return this.listInventario(input.investigacionId, input.fase);
  }

  async listMuestras(investigacionId?: string): Promise<MuestraRecord[]> {
    const r = investigacionId
      ? await this.pool.query<MuestraRecord>(
          `SELECT id, investigacion_id AS "investigacionId", codigo_muestra AS "codigoMuestra",
                  nombre_comun AS "nombreComun", especie, ubicacion,
                  fisonomia_bosque AS "fisonomiaBosque", presencia_lianas AS "presenciaLianas",
                  caracteristicas_simple_vista AS "caracteristicasSimpleVista",
                  tamano_individuo_cm::float8 AS "tamanoIndividuoCm",
                  determinacion_campo AS "determinacionCampo", observaciones,
                  TO_CHAR(fecha_recoleccion, 'YYYY-MM-DD') AS "fechaRecoleccion",
                  campos_personalizados AS "camposPersonalizados",
                  botanico_user_id AS "botanicoUserId", botanico_experto_id AS "botanicoExpertoId",
                  created_at AS "createdAt"
           FROM field.muestras WHERE investigacion_id = $1 ORDER BY created_at DESC`,
          [investigacionId]
        )
      : await this.pool.query<MuestraRecord>(
          `SELECT id, investigacion_id AS "investigacionId", codigo_muestra AS "codigoMuestra",
                  nombre_comun AS "nombreComun", especie, ubicacion,
                  fisonomia_bosque AS "fisonomiaBosque", presencia_lianas AS "presenciaLianas",
                  caracteristicas_simple_vista AS "caracteristicasSimpleVista",
                  tamano_individuo_cm::float8 AS "tamanoIndividuoCm",
                  determinacion_campo AS "determinacionCampo", observaciones,
                  TO_CHAR(fecha_recoleccion, 'YYYY-MM-DD') AS "fechaRecoleccion",
                  campos_personalizados AS "camposPersonalizados",
                  botanico_user_id AS "botanicoUserId", botanico_experto_id AS "botanicoExpertoId",
                  created_at AS "createdAt"
           FROM field.muestras ORDER BY created_at DESC LIMIT 200`
        );
    return r.rows;
  }

  async createMuestra(input: Omit<MuestraRecord, "id" | "createdAt">): Promise<MuestraRecord> {
    const r = await this.pool.query<MuestraRecord>(
      `INSERT INTO field.muestras (
         investigacion_id, codigo_muestra, nombre_comun, especie, ubicacion,
         fisonomia_bosque, presencia_lianas, caracteristicas_simple_vista,
         tamano_individuo_cm, determinacion_campo, observaciones, fecha_recoleccion,
         campos_personalizados, botanico_user_id, botanico_experto_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15)
       RETURNING id, investigacion_id AS "investigacionId", codigo_muestra AS "codigoMuestra",
                 nombre_comun AS "nombreComun", especie, ubicacion,
                 fisonomia_bosque AS "fisonomiaBosque", presencia_lianas AS "presenciaLianas",
                 caracteristicas_simple_vista AS "caracteristicasSimpleVista",
                 tamano_individuo_cm::float8 AS "tamanoIndividuoCm",
                 determinacion_campo AS "determinacionCampo", observaciones,
                 TO_CHAR(fecha_recoleccion, 'YYYY-MM-DD') AS "fechaRecoleccion",
                 campos_personalizados AS "camposPersonalizados",
                 botanico_user_id AS "botanicoUserId", botanico_experto_id AS "botanicoExpertoId",
                 created_at AS "createdAt"`,
      [
        input.investigacionId,
        input.codigoMuestra,
        input.nombreComun,
        input.especie,
        input.ubicacion,
        input.fisonomiaBosque,
        input.presenciaLianas,
        input.caracteristicasSimpleVista,
        input.tamanoIndividuoCm,
        input.determinacionCampo,
        input.observaciones,
        input.fechaRecoleccion,
        JSON.stringify(input.camposPersonalizados),
        input.botanicoUserId,
        input.botanicoExpertoId,
      ]
    );
    return r.rows[0]!;
  }

  async listFotos(investigacionId?: string): Promise<FotoRecord[]> {
    const r = investigacionId
      ? await this.pool.query<FotoRecord>(
          `SELECT id, investigacion_id AS "investigacionId", object_key AS "objectKey",
                  mime_type AS "mimeType", size_bytes AS "sizeBytes", descripcion,
                  gps_activo AS "gpsActivo", latitud::float8 AS latitud, longitud::float8 AS longitud,
                  auxiliar_user_id AS "auxiliarUserId", auxiliar_experto_id AS "auxiliarExpertoId",
                  created_at AS "createdAt"
           FROM field.fotos WHERE investigacion_id = $1 ORDER BY created_at DESC`,
          [investigacionId]
        )
      : await this.pool.query<FotoRecord>(
          `SELECT id, investigacion_id AS "investigacionId", object_key AS "objectKey",
                  mime_type AS "mimeType", size_bytes AS "sizeBytes", descripcion,
                  gps_activo AS "gpsActivo", latitud::float8 AS latitud, longitud::float8 AS longitud,
                  auxiliar_user_id AS "auxiliarUserId", auxiliar_experto_id AS "auxiliarExpertoId",
                  created_at AS "createdAt"
           FROM field.fotos ORDER BY created_at DESC LIMIT 200`
        );
    return r.rows;
  }

  async findFotoById(id: string): Promise<FotoRecord | null> {
    const r = await this.pool.query<FotoRecord>(
      `SELECT id, investigacion_id AS "investigacionId", object_key AS "objectKey",
              mime_type AS "mimeType", size_bytes AS "sizeBytes", descripcion,
              gps_activo AS "gpsActivo", latitud::float8 AS latitud, longitud::float8 AS longitud,
              auxiliar_user_id AS "auxiliarUserId", auxiliar_experto_id AS "auxiliarExpertoId",
              created_at AS "createdAt"
       FROM field.fotos WHERE id = $1`,
      [id]
    );
    return r.rows[0] ?? null;
  }

  async createFoto(input: Omit<FotoRecord, "id" | "createdAt">): Promise<FotoRecord> {
    const r = await this.pool.query<FotoRecord>(
      `INSERT INTO field.fotos (
         investigacion_id, object_key, mime_type, size_bytes, descripcion,
         gps_activo, latitud, longitud, auxiliar_user_id, auxiliar_experto_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id, investigacion_id AS "investigacionId", object_key AS "objectKey",
                 mime_type AS "mimeType", size_bytes AS "sizeBytes", descripcion,
                 gps_activo AS "gpsActivo", latitud::float8 AS latitud, longitud::float8 AS longitud,
                 auxiliar_user_id AS "auxiliarUserId", auxiliar_experto_id AS "auxiliarExpertoId",
                 created_at AS "createdAt"`,
      [
        input.investigacionId,
        input.objectKey,
        input.mimeType,
        input.sizeBytes,
        input.descripcion,
        input.gpsActivo,
        input.latitud,
        input.longitud,
        input.auxiliarUserId,
        input.auxiliarExpertoId,
      ]
    );
    return r.rows[0]!;
  }

  async listReportes(investigacionId?: string): Promise<ReporteRecord[]> {
    const r = investigacionId
      ? await this.pool.query<ReporteRecord>(
          `SELECT id, investigacion_id AS "investigacionId", nombre_archivo AS "nombreArchivo",
                  formato, object_key AS "objectKey", generado_por_user_id AS "generadoPorUserId",
                  enviado_correo AS "enviadoCorreo", correo_destino AS "correoDestino",
                  created_at AS "createdAt"
           FROM field.reportes WHERE investigacion_id = $1 ORDER BY created_at DESC`,
          [investigacionId]
        )
      : await this.pool.query<ReporteRecord>(
          `SELECT id, investigacion_id AS "investigacionId", nombre_archivo AS "nombreArchivo",
                  formato, object_key AS "objectKey", generado_por_user_id AS "generadoPorUserId",
                  enviado_correo AS "enviadoCorreo", correo_destino AS "correoDestino",
                  created_at AS "createdAt"
           FROM field.reportes ORDER BY created_at DESC LIMIT 100`
        );
    return r.rows;
  }

  async findReporteById(id: string): Promise<ReporteRecord | null> {
    const r = await this.pool.query<ReporteRecord>(
      `SELECT id, investigacion_id AS "investigacionId", nombre_archivo AS "nombreArchivo",
              formato, object_key AS "objectKey", generado_por_user_id AS "generadoPorUserId",
              enviado_correo AS "enviadoCorreo", correo_destino AS "correoDestino",
              created_at AS "createdAt"
       FROM field.reportes WHERE id = $1`,
      [id]
    );
    return r.rows[0] ?? null;
  }

  async createReporte(input: Omit<ReporteRecord, "id" | "createdAt">): Promise<ReporteRecord> {
    const r = await this.pool.query<ReporteRecord>(
      `INSERT INTO field.reportes (
         investigacion_id, nombre_archivo, formato, object_key,
         generado_por_user_id, enviado_correo, correo_destino
       ) VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, investigacion_id AS "investigacionId", nombre_archivo AS "nombreArchivo",
                 formato, object_key AS "objectKey", generado_por_user_id AS "generadoPorUserId",
                 enviado_correo AS "enviadoCorreo", correo_destino AS "correoDestino",
                 created_at AS "createdAt"`,
      [
        input.investigacionId,
        input.nombreArchivo,
        input.formato,
        input.objectKey,
        input.generadoPorUserId,
        input.enviadoCorreo,
        input.correoDestino,
      ]
    );
    return r.rows[0]!;
  }
}

async function main() {
  const port = Number(process.env.PORT || 4003);
  const databaseUrl = process.env.DATABASE_URL;
  const internalKey = process.env.INTERNAL_SERVICE_KEY;
  if (!databaseUrl || !internalKey || internalKey.length < 32) {
    throw new Error("DATABASE_URL and INTERNAL_SERVICE_KEY (>=32 chars) are required.");
  }

  const pool = new Pool({ connectionString: databaseUrl });
  await runSqlMigrations(pool, "field", path.resolve(__dirname, "../migrations"));

  const storage = new S3ObjectStorage({
    endpoint: process.env.S3_ENDPOINT || "http://minio:9000",
    region: process.env.S3_REGION || "us-east-1",
    bucket: process.env.S3_BUCKET || "ifn-private-assets",
    accessKey: process.env.S3_ACCESS_KEY || "ifn_minio_admin",
    secretKey: process.env.S3_SECRET_KEY || "ifn_minio_dev_secret_2026",
  });
  await storage.ensureBucket();

  const emailDispatcher = new SmtpEmailDispatcher({
    host: process.env.SMTP_HOST || "mailpit",
    port: Number(process.env.SMTP_PORT || 1025),
    secure: process.env.SMTP_SECURE === "true",
    user: process.env.SMTP_USER || undefined,
    pass: process.env.SMTP_PASS || undefined,
    from: process.env.SMTP_FROM || "IFN IDEAM Sistema <no-reply@ifn.ideam.gov.co>",
  });

  const verifyToken = createTokenVerifier({
    jwksUrl: process.env.IDENTITY_JWKS_URL || "http://identity-service:4001/.well-known/jwks.json",
    issuer: process.env.JWT_ISSUER || "ifn-identity",
    audience: process.env.JWT_AUDIENCE || "ifn-api",
  });

  const app = createFieldDataApp({
    repo: new PgFieldDataRepository(pool),
    opsClient: new HttpOperationsSummaryClient(
      process.env.OPERATIONS_SERVICE_URL || "http://operations-service:4002",
      internalKey
    ),
    storage,
    emailDispatcher,
    defaultAdminEmail: process.env.REPORT_ADMIN_EMAIL || "admin@ideam.gov.co",
    verifyToken,
  });

  const server = app.listen(port, () => {
    logger.info({ port }, "field-data-service listening");
  });

  const shutdown = async () => {
    logger.info("Shutting down field-data-service");
    server.close();
    await pool.end();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err) => {
  logger.fatal({ err }, "field-data-service failed to start");
  process.exit(1);
});
