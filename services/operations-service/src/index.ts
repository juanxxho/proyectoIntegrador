import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import {
  createTokenVerifier,
  logger,
  runSqlMigrations,
  type FieldRole,
} from "@ifn/shared";
import {
  createOperationsApp,
  type BrigadaMember,
  type BrigadaRecord,
  type ExpertDTO,
  type IdeamClient,
  type InvestigacionRecord,
  type NovedadRecord,
  type OperationsRepository,
  type TareaPlantilla,
  type TareaRecord,
} from "./app.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

class HttpIdeamClient implements IdeamClient {
  constructor(private readonly baseUrl: string, private readonly internalKey: string) {}

  async listExperts(rol?: string): Promise<ExpertDTO[]> {
    const qs = rol ? `?rol=${encodeURIComponent(rol)}` : "";
    const res = await fetch(`${this.baseUrl}/internal/experts${qs}`, {
      headers: { "x-internal-service-key": this.internalKey },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`IDEAM listExperts failed (${res.status})`);
    const body = (await res.json()) as { data: ExpertDTO[] };
    return body.data;
  }

  async getExpertsByIds(ids: number[]): Promise<ExpertDTO[]> {
    const res = await fetch(`${this.baseUrl}/internal/experts/by-ids`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-service-key": this.internalKey,
      },
      body: JSON.stringify({ ids }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`IDEAM getExpertsByIds failed (${res.status})`);
    const body = (await res.json()) as { data: ExpertDTO[] };
    return body.data;
  }
}

class PgOperationsRepository implements OperationsRepository {
  constructor(private readonly pool: Pool) {}

  private async attachMembers(brigadas: Omit<BrigadaRecord, "miembros">[]): Promise<BrigadaRecord[]> {
    if (brigadas.length === 0) return [];
    const ids = brigadas.map((b) => b.id);
    const mRes = await this.pool.query<{
      brigada_id: string;
      experto_id: number;
      nombre: string;
      email: string;
      rol_en_brigada: FieldRole;
    }>(
      `SELECT brigada_id, experto_id, nombre, email, rol_en_brigada
       FROM ops.brigada_miembros WHERE brigada_id = ANY($1::uuid[])`,
      [ids]
    );
    const map = new Map<string, BrigadaMember[]>();
    for (const row of mRes.rows) {
      const list = map.get(row.brigada_id) ?? [];
      list.push({
        expertoId: row.experto_id,
        nombre: row.nombre,
        email: row.email,
        rolEnBrigada: row.rol_en_brigada,
      });
      map.set(row.brigada_id, list);
    }
    return brigadas.map((b) => ({ ...b, miembros: map.get(b.id) ?? [] }));
  }

  async listBrigadas(): Promise<BrigadaRecord[]> {
    const r = await this.pool.query<Omit<BrigadaRecord, "miembros">>(
      `SELECT id, nombre, estado, created_at AS "createdAt" FROM ops.brigadas ORDER BY created_at DESC`
    );
    return this.attachMembers(r.rows);
  }

  async findBrigadaById(id: string): Promise<BrigadaRecord | null> {
    const r = await this.pool.query<Omit<BrigadaRecord, "miembros">>(
      `SELECT id, nombre, estado, created_at AS "createdAt" FROM ops.brigadas WHERE id = $1`,
      [id]
    );
    if (!r.rows[0]) return null;
    const withMembers = await this.attachMembers(r.rows);
    return withMembers[0] ?? null;
  }

  async findActiveBrigadaByExpertoId(expertoId: number): Promise<BrigadaRecord | null> {
    const r = await this.pool.query<Omit<BrigadaRecord, "miembros">>(
      `SELECT b.id, b.nombre, b.estado, b.created_at AS "createdAt"
       FROM ops.brigadas b
       INNER JOIN ops.brigada_miembros m ON m.brigada_id = b.id
       WHERE m.experto_id = $1 AND b.estado <> 'FINALIZADA'
       ORDER BY b.created_at DESC LIMIT 1`,
      [expertoId]
    );
    if (!r.rows[0]) return null;
    const withMembers = await this.attachMembers(r.rows);
    return withMembers[0] ?? null;
  }

  async findBusyExpertoIds(expertoIds: number[]): Promise<number[]> {
    const r = await this.pool.query<{ experto_id: number }>(
      `SELECT DISTINCT m.experto_id
       FROM ops.brigada_miembros m
       INNER JOIN ops.brigadas b ON b.id = m.brigada_id
       WHERE m.experto_id = ANY($1::int[]) AND b.estado <> 'FINALIZADA'`,
      [expertoIds]
    );
    return r.rows.map((x) => x.experto_id);
  }

  async createBrigada(nombre: string, miembros: BrigadaMember[]): Promise<BrigadaRecord> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const bRes = await client.query<Omit<BrigadaRecord, "miembros">>(
        `INSERT INTO ops.brigadas (nombre) VALUES ($1)
         RETURNING id, nombre, estado, created_at AS "createdAt"`,
        [nombre]
      );
      const brigada = bRes.rows[0]!;
      for (const m of miembros) {
        await client.query(
          `INSERT INTO ops.brigada_miembros (brigada_id, experto_id, nombre, email, rol_en_brigada)
           VALUES ($1, $2, $3, $4, $5)`,
          [brigada.id, m.expertoId, m.nombre, m.email, m.rolEnBrigada]
        );
      }
      await client.query("COMMIT");
      return { ...brigada, miembros };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async updateBrigadaEstado(
    id: string,
    estado: BrigadaRecord["estado"]
  ): Promise<BrigadaRecord | null> {
    const r = await this.pool.query(
      `UPDATE ops.brigadas SET estado = $1, updated_at = NOW() WHERE id = $2 RETURNING id`,
      [estado, id]
    );
    if (!r.rows[0]) return null;
    return this.findBrigadaById(id);
  }

  async listInvestigaciones(filterByExpertoId?: number): Promise<InvestigacionRecord[]> {
    const r = filterByExpertoId
      ? await this.pool.query<InvestigacionRecord>(
          `SELECT i.id, i.nombre, i.departamento, i.municipio,
                  TO_CHAR(i.fecha_inicio, 'YYYY-MM-DD') AS "fechaInicio",
                  TO_CHAR(i.fecha_fin, 'YYYY-MM-DD') AS "fechaFin",
                  i.estado, i.brigada_id AS "brigadaId", i.created_by_user_id AS "createdByUserId",
                  i.created_at AS "createdAt"
           FROM ops.investigaciones i
           INNER JOIN ops.brigada_miembros m ON m.brigada_id = i.brigada_id
           WHERE m.experto_id = $1
           ORDER BY i.created_at DESC`,
          [filterByExpertoId]
        )
      : await this.pool.query<InvestigacionRecord>(
          `SELECT id, nombre, departamento, municipio,
                  TO_CHAR(fecha_inicio, 'YYYY-MM-DD') AS "fechaInicio",
                  TO_CHAR(fecha_fin, 'YYYY-MM-DD') AS "fechaFin",
                  estado, brigada_id AS "brigadaId", created_by_user_id AS "createdByUserId",
                  created_at AS "createdAt"
           FROM ops.investigaciones ORDER BY created_at DESC`
        );

    const out: InvestigacionRecord[] = [];
    for (const inv of r.rows) {
      const brigada = inv.brigadaId ? await this.findBrigadaById(inv.brigadaId) : null;
      out.push({ ...inv, brigada });
    }
    return out;
  }

  async findInvestigacionById(id: string): Promise<InvestigacionRecord | null> {
    const r = await this.pool.query<InvestigacionRecord>(
      `SELECT id, nombre, departamento, municipio,
              TO_CHAR(fecha_inicio, 'YYYY-MM-DD') AS "fechaInicio",
              TO_CHAR(fecha_fin, 'YYYY-MM-DD') AS "fechaFin",
              estado, brigada_id AS "brigadaId", created_by_user_id AS "createdByUserId",
              created_at AS "createdAt"
       FROM ops.investigaciones WHERE id = $1`,
      [id]
    );
    const inv = r.rows[0];
    if (!inv) return null;
    const brigada = inv.brigadaId ? await this.findBrigadaById(inv.brigadaId) : null;
    return { ...inv, brigada };
  }

  async findActiveInvestigacionByExpertoId(expertoId: number): Promise<InvestigacionRecord | null> {
    const all = await this.listInvestigaciones(expertoId);
    return all.find((i) => i.estado === "EN_CURSO" || i.estado === "PLANIFICADA") ?? all[0] ?? null;
  }

  async createInvestigacion(input: {
    nombre: string;
    departamento: string;
    municipio: string;
    fechaInicio: string;
    fechaFin: string;
    createdByUserId: string;
  }): Promise<InvestigacionRecord> {
    const r = await this.pool.query<InvestigacionRecord>(
      `INSERT INTO ops.investigaciones (nombre, departamento, municipio, fecha_inicio, fecha_fin, created_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, nombre, departamento, municipio,
                 TO_CHAR(fecha_inicio, 'YYYY-MM-DD') AS "fechaInicio",
                 TO_CHAR(fecha_fin, 'YYYY-MM-DD') AS "fechaFin",
                 estado, brigada_id AS "brigadaId", created_by_user_id AS "createdByUserId",
                 created_at AS "createdAt"`,
      [
        input.nombre,
        input.departamento,
        input.municipio,
        input.fechaInicio,
        input.fechaFin,
        input.createdByUserId,
      ]
    );
    return { ...r.rows[0]!, brigada: null };
  }

  async assignBrigadaToInvestigacion(
    investigacionId: string,
    brigadaId: string
  ): Promise<InvestigacionRecord> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE ops.brigadas SET estado = 'ASIGNADA', updated_at = NOW() WHERE id = $1`,
        [brigadaId]
      );
      await client.query(
        `UPDATE ops.investigaciones SET brigada_id = $1, estado = 'EN_CURSO', updated_at = NOW() WHERE id = $2`,
        [brigadaId, investigacionId]
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
    return (await this.findInvestigacionById(investigacionId))!;
  }

  async updateInvestigacionEstado(
    id: string,
    estado: InvestigacionRecord["estado"]
  ): Promise<InvestigacionRecord | null> {
    const r = await this.pool.query(
      `UPDATE ops.investigaciones SET estado = $1, updated_at = NOW() WHERE id = $2 RETURNING id, brigada_id`,
      [estado, id]
    );
    if (!r.rows[0]) return null;
    if (estado === "FINALIZADA" && r.rows[0].brigada_id) {
      await this.pool.query(
        `UPDATE ops.brigadas SET estado = 'FINALIZADA', updated_at = NOW() WHERE id = $1`,
        [r.rows[0].brigada_id]
      );
    }
    return this.findInvestigacionById(id);
  }

  async listTareaPlantillas(): Promise<TareaPlantilla[]> {
    const r = await this.pool.query<TareaPlantilla>(
      `SELECT id, titulo, descripcion, rol_sugerido AS "rolSugerido" FROM ops.tarea_plantillas ORDER BY titulo ASC`
    );
    return r.rows;
  }

  async listTareas(filters: {
    investigacionId?: string;
    estado?: string;
    asignadoExpertoId?: number;
    allowedInvestigacionIds?: string[];
  }): Promise<TareaRecord[]> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    let i = 1;

    if (filters.investigacionId) {
      clauses.push(`t.investigacion_id = $${i++}`);
      params.push(filters.investigacionId);
    }
    if (filters.estado) {
      clauses.push(`t.estado = $${i++}`);
      params.push(filters.estado);
    }
    if (filters.asignadoExpertoId !== undefined) {
      clauses.push(`t.asignado_experto_id = $${i++}`);
      params.push(filters.asignadoExpertoId);
    }
    if (filters.allowedInvestigacionIds) {
      clauses.push(`t.investigacion_id = ANY($${i++}::uuid[])`);
      params.push(filters.allowedInvestigacionIds);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const r = await this.pool.query<TareaRecord>(
      `SELECT t.id, t.investigacion_id AS "investigacionId", t.plantilla_id AS "plantillaId",
              t.titulo, t.descripcion, t.asignado_experto_id AS "asignadoExpertoId",
              m.nombre AS "asignadoNombre", t.creado_por_user_id AS "creadoPorUserId",
              TO_CHAR(t.fecha_limite, 'YYYY-MM-DD') AS "fechaLimite",
              t.estado, t.created_at AS "createdAt"
       FROM ops.tareas t
       LEFT JOIN ops.investigaciones inv ON inv.id = t.investigacion_id
       LEFT JOIN ops.brigada_miembros m ON m.brigada_id = inv.brigada_id AND m.experto_id = t.asignado_experto_id
       ${where}
       ORDER BY t.fecha_limite ASC, t.created_at DESC`,
      params
    );
    return r.rows;
  }

  async findTareaById(id: string): Promise<TareaRecord | null> {
    const r = await this.pool.query<TareaRecord>(
      `SELECT id, investigacion_id AS "investigacionId", plantilla_id AS "plantillaId",
              titulo, descripcion, asignado_experto_id AS "asignadoExpertoId",
              creado_por_user_id AS "creadoPorUserId",
              TO_CHAR(fecha_limite, 'YYYY-MM-DD') AS "fechaLimite",
              estado, created_at AS "createdAt"
       FROM ops.tareas WHERE id = $1`,
      [id]
    );
    return r.rows[0] ?? null;
  }

  async createTarea(input: {
    investigacionId: string;
    plantillaId: string | null;
    titulo: string;
    descripcion: string;
    asignadoExpertoId: number;
    creadoPorUserId: string;
    fechaLimite: string;
  }): Promise<TareaRecord> {
    const r = await this.pool.query<TareaRecord>(
      `INSERT INTO ops.tareas (investigacion_id, plantilla_id, titulo, descripcion, asignado_experto_id, creado_por_user_id, fecha_limite)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, investigacion_id AS "investigacionId", plantilla_id AS "plantillaId",
                 titulo, descripcion, asignado_experto_id AS "asignadoExpertoId",
                 creado_por_user_id AS "creadoPorUserId",
                 TO_CHAR(fecha_limite, 'YYYY-MM-DD') AS "fechaLimite",
                 estado, created_at AS "createdAt"`,
      [
        input.investigacionId,
        input.plantillaId,
        input.titulo,
        input.descripcion,
        input.asignadoExpertoId,
        input.creadoPorUserId,
        input.fechaLimite,
      ]
    );
    return r.rows[0]!;
  }

  async updateTareaEstado(
    id: string,
    estado: TareaRecord["estado"]
  ): Promise<TareaRecord | null> {
    const r = await this.pool.query<TareaRecord>(
      `UPDATE ops.tareas SET estado = $1, updated_at = NOW() WHERE id = $2
       RETURNING id, investigacion_id AS "investigacionId", plantilla_id AS "plantillaId",
                 titulo, descripcion, asignado_experto_id AS "asignadoExpertoId",
                 creado_por_user_id AS "creadoPorUserId",
                 TO_CHAR(fecha_limite, 'YYYY-MM-DD') AS "fechaLimite",
                 estado, created_at AS "createdAt"`,
      [estado, id]
    );
    return r.rows[0] ?? null;
  }

  async listNovedades(filters: {
    investigacionId?: string;
    categoria?: string;
    fechaDesde?: string;
    fechaHasta?: string;
    expertoId?: number;
    allowedInvestigacionIds?: string[];
  }): Promise<NovedadRecord[]> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    let i = 1;

    if (filters.investigacionId) {
      clauses.push(`n.investigacion_id = $${i++}`);
      params.push(filters.investigacionId);
    }
    if (filters.categoria) {
      clauses.push(`n.categoria = $${i++}`);
      params.push(filters.categoria);
    }
    if (filters.fechaDesde) {
      clauses.push(`n.fecha_incidente >= $${i++}`);
      params.push(filters.fechaDesde);
    }
    if (filters.fechaHasta) {
      clauses.push(`n.fecha_incidente <= $${i++}`);
      params.push(filters.fechaHasta);
    }
    if (filters.expertoId !== undefined) {
      clauses.push(
        `EXISTS (SELECT 1 FROM ops.novedad_personal np WHERE np.novedad_id = n.id AND np.experto_id = $${i++})`
      );
      params.push(filters.expertoId);
    }
    if (filters.allowedInvestigacionIds) {
      clauses.push(`n.investigacion_id = ANY($${i++}::uuid[])`);
      params.push(filters.allowedInvestigacionIds);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const r = await this.pool.query<NovedadRecord>(
      `SELECT n.id, n.investigacion_id AS "investigacionId", n.nombre,
              TO_CHAR(n.fecha_incidente, 'YYYY-MM-DD') AS "fechaIncidente",
              n.categoria, n.gravedad, n.descripcion, n.solucion_aplicada AS "solucionAplicada",
              n.registrado_por_user_id AS "registradoPorUserId", n.created_at AS "createdAt",
              COALESCE(ARRAY_AGG(np.experto_id) FILTER (WHERE np.experto_id IS NOT NULL), '{}') AS "personalInvolucradoIds"
       FROM ops.novedades n
       LEFT JOIN ops.novedad_personal np ON np.novedad_id = n.id
       ${where}
       GROUP BY n.id
       ORDER BY n.fecha_incidente DESC, n.created_at DESC`,
      params
    );
    return r.rows;
  }

  async createNovedad(input: {
    investigacionId: string;
    nombre: string;
    fechaIncidente: string;
    categoria: string;
    gravedad: string;
    descripcion: string;
    solucionAplicada: string;
    registradoPorUserId: string;
    personalInvolucradoIds: number[];
  }): Promise<NovedadRecord> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const r = await client.query<Omit<NovedadRecord, "personalInvolucradoIds">>(
        `INSERT INTO ops.novedades (investigacion_id, nombre, fecha_incidente, categoria, gravedad, descripcion, solucion_aplicada, registrado_por_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, investigacion_id AS "investigacionId", nombre,
                   TO_CHAR(fecha_incidente, 'YYYY-MM-DD') AS "fechaIncidente",
                   categoria, gravedad, descripcion, solucion_aplicada AS "solucionAplicada",
                   registrado_por_user_id AS "registradoPorUserId", created_at AS "createdAt"`,
        [
          input.investigacionId,
          input.nombre,
          input.fechaIncidente,
          input.categoria,
          input.gravedad,
          input.descripcion,
          input.solucionAplicada,
          input.registradoPorUserId,
        ]
      );
      const created = r.rows[0]!;
      for (const expId of input.personalInvolucradoIds) {
        await client.query(
          `INSERT INTO ops.novedad_personal (novedad_id, experto_id) VALUES ($1, $2)`,
          [created.id, expId]
        );
      }
      await client.query("COMMIT");
      return { ...created, personalInvolucradoIds: input.personalInvolucradoIds };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
}

async function main() {
  const port = Number(process.env.PORT || 4002);
  const databaseUrl = process.env.DATABASE_URL;
  const jwksUrl = process.env.IDENTITY_JWKS_URL || "http://identity-service:4001/.well-known/jwks.json";
  const ideamUrl = process.env.IDEAM_SERVICE_URL || "http://ideam-experts-mock:4004";
  const internalKey = process.env.INTERNAL_SERVICE_KEY;

  if (!databaseUrl || !internalKey || internalKey.length < 32) {
    throw new Error("DATABASE_URL and INTERNAL_SERVICE_KEY (>=32 chars) are required.");
  }

  const pool = new Pool({ connectionString: databaseUrl });
  await runSqlMigrations(pool, "ops", path.resolve(__dirname, "../migrations"));

  const verifyToken = createTokenVerifier({
    jwksUrl,
    issuer: process.env.JWT_ISSUER || "ifn-identity",
    audience: process.env.JWT_AUDIENCE || "ifn-api",
  });

  const app = createOperationsApp({
    repo: new PgOperationsRepository(pool),
    ideamClient: new HttpIdeamClient(ideamUrl, internalKey),
    verifyToken,
    internalServiceKey: internalKey,
  });

  const server = app.listen(port, () => {
    logger.info({ port }, "operations-service listening");
  });

  const shutdown = async () => {
    logger.info("Shutting down operations-service");
    server.close();
    await pool.end();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err) => {
  logger.fatal({ err }, "operations-service failed to start");
  process.exit(1);
});
