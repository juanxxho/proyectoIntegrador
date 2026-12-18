import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Pool } from "pg";
import { logger } from "./logger.js";

const SAFE_SCHEMA_RE = /^[a-z][a-z0-9_]*$/;

export async function runSqlMigrations(
  pool: Pool,
  schemaName: string,
  migrationsDir: string
): Promise<void> {
  if (!SAFE_SCHEMA_RE.test(schemaName)) {
    throw new Error(`Invalid schema name: ${schemaName}`);
  }

  const client = await pool.connect();
  try {
    await client.query(`CREATE SCHEMA IF NOT EXISTS "${schemaName}"`);
    await client.query(`
      CREATE TABLE IF NOT EXISTS "${schemaName}"._migrations (
        id SERIAL PRIMARY KEY,
        filename TEXT UNIQUE NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const files = (await fs.readdir(migrationsDir))
      .filter((f) => f.endsWith(".sql"))
      .sort();

    for (const filename of files) {
      const fullPath = path.join(migrationsDir, filename);
      const sql = await fs.readFile(fullPath, "utf8");
      const checksum = crypto.createHash("sha256").update(sql).digest("hex");

      const existing = await client.query<{ checksum: string }>(
        `SELECT checksum FROM "${schemaName}"._migrations WHERE filename = $1`,
        [filename]
      );

      if (existing.rows[0]) {
        if (existing.rows[0].checksum !== checksum) {
          throw new Error(
            `Migration checksum mismatch for ${schemaName}/${filename}. Never modify an applied migration.`
          );
        }
        continue;
      }

      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          `INSERT INTO "${schemaName}"._migrations (filename, checksum) VALUES ($1, $2)`,
          [filename, checksum]
        );
        await client.query("COMMIT");
        logger.info({ schemaName, filename }, "Applied SQL migration");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }
  } finally {
    client.release();
  }
}
