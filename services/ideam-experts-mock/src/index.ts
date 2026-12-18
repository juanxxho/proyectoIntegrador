import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { logger, runSqlMigrations, type FieldRole } from "@ifn/shared";
import { createIdeamApp, type IdeamExpert, type IdeamRepository } from "./app.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

class PgIdeamRepository implements IdeamRepository {
  constructor(private readonly pool: Pool) {}

  async findAll(rol?: FieldRole): Promise<IdeamExpert[]> {
    const result = rol
      ? await this.pool.query<IdeamExpert>(
          `SELECT id, nombre, email, rol, especialidad, telefono, activo
           FROM ideam.expertos WHERE activo = TRUE AND rol = $1 ORDER BY nombre ASC`,
          [rol]
        )
      : await this.pool.query<IdeamExpert>(
          `SELECT id, nombre, email, rol, especialidad, telefono, activo
           FROM ideam.expertos WHERE activo = TRUE ORDER BY rol ASC, nombre ASC`
        );
    return result.rows;
  }

  async findByEmail(email: string): Promise<IdeamExpert | null> {
    const result = await this.pool.query<IdeamExpert>(
      `SELECT id, nombre, email, rol, especialidad, telefono, activo
       FROM ideam.expertos WHERE activo = TRUE AND LOWER(email) = LOWER($1) LIMIT 1`,
      [email]
    );
    return result.rows[0] ?? null;
  }

  async findByIds(ids: number[]): Promise<IdeamExpert[]> {
    if (ids.length === 0) return [];
    const result = await this.pool.query<IdeamExpert>(
      `SELECT id, nombre, email, rol, especialidad, telefono, activo
       FROM ideam.expertos WHERE activo = TRUE AND id = ANY($1::int[])`,
      [ids]
    );
    return result.rows;
  }
}

async function main() {
  const port = Number(process.env.PORT || 4004);
  const databaseUrl = process.env.DATABASE_URL;
  const internalKey = process.env.INTERNAL_SERVICE_KEY;

  if (!databaseUrl || !internalKey || internalKey.length < 32) {
    throw new Error("DATABASE_URL and INTERNAL_SERVICE_KEY (>=32 chars) are required.");
  }

  const pool = new Pool({ connectionString: databaseUrl });
  await runSqlMigrations(pool, "ideam", path.resolve(__dirname, "../migrations"));

  const app = createIdeamApp(new PgIdeamRepository(pool), internalKey);
  const server = app.listen(port, () => {
    logger.info({ port }, "ideam-experts-mock listening");
  });

  const shutdown = async () => {
    logger.info("Shutting down ideam-experts-mock");
    server.close();
    await pool.end();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err) => {
  logger.fatal({ err }, "ideam-experts-mock failed to start");
  process.exit(1);
});
