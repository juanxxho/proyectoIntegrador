import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { logger, runSqlMigrations, type FieldRole, type Role } from "@ifn/shared";
import {
  createIdentityApp,
  type IdeamVerifierClient,
  type IdentityRepository,
  type PublicUser,
  type RefreshTokenRecord,
  type UserRecord,
} from "./app.js";
import { hashPassword, loadOrCreateEd25519Keys } from "./crypto.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

class PgIdentityRepository implements IdentityRepository {
  constructor(private readonly pool: Pool) {}

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const r = await this.pool.query(
      `SELECT id, email, name, password_hash AS "passwordHash", role, id_ideam AS "idIdeam",
              is_active AS "isActive", created_at AS "createdAt"
       FROM identity.users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [email]
    );
    return (r.rows[0] as UserRecord | undefined) ?? null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const r = await this.pool.query(
      `SELECT id, email, name, password_hash AS "passwordHash", role, id_ideam AS "idIdeam",
              is_active AS "isActive", created_at AS "createdAt"
       FROM identity.users WHERE id = $1 LIMIT 1`,
      [id]
    );
    return (r.rows[0] as UserRecord | undefined) ?? null;
  }

  async listUsers(page: number, limit: number): Promise<{ items: PublicUser[]; total: number }> {
    const offset = (page - 1) * limit;
    const [itemsRes, countRes] = await Promise.all([
      this.pool.query<PublicUser>(
        `SELECT id, email, name, role, id_ideam AS "idIdeam", is_active AS "isActive", created_at AS "createdAt"
         FROM identity.users ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
        [limit, offset]
      ),
      this.pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM identity.users`),
    ]);
    return { items: itemsRes.rows, total: Number(countRes.rows[0]?.count ?? 0) };
  }

  async createUser(input: {
    email: string;
    name: string;
    passwordHash: string;
    role: Role;
    idIdeam: number | null;
  }): Promise<PublicUser> {
    const r = await this.pool.query<PublicUser>(
      `INSERT INTO identity.users (email, name, password_hash, role, id_ideam)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, email, name, role, id_ideam AS "idIdeam", is_active AS "isActive", created_at AS "createdAt"`,
      [input.email.toLowerCase(), input.name, input.passwordHash, input.role, input.idIdeam]
    );
    return r.rows[0]!;
  }

  async updateUser(
    id: string,
    input: { name?: string; role?: Role; isActive?: boolean }
  ): Promise<PublicUser | null> {
    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (input.name !== undefined) {
      fields.push(`name = $${idx++}`);
      values.push(input.name);
    }
    if (input.role !== undefined) {
      fields.push(`role = $${idx++}`);
      values.push(input.role);
    }
    if (input.isActive !== undefined) {
      fields.push(`is_active = $${idx++}`);
      values.push(input.isActive);
    }
    fields.push(`updated_at = NOW()`);
    values.push(id);

    const r = await this.pool.query<PublicUser>(
      `UPDATE identity.users SET ${fields.join(", ")} WHERE id = $${idx}
       RETURNING id, email, name, role, id_ideam AS "idIdeam", is_active AS "isActive", created_at AS "createdAt"`,
      values
    );
    return r.rows[0] ?? null;
  }

  async deleteUser(id: string): Promise<boolean> {
    const r = await this.pool.query(`DELETE FROM identity.users WHERE id = $1`, [id]);
    return (r.rowCount ?? 0) > 0;
  }

  async saveRefreshToken(userId: string, tokenHash: string, expiresAt: Date): Promise<void> {
    await this.pool.query(
      `INSERT INTO identity.refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
      [userId, tokenHash, expiresAt]
    );
  }

  async findRefreshToken(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const r = await this.pool.query<RefreshTokenRecord>(
      `SELECT id, user_id AS "userId", token_hash AS "tokenHash", expires_at AS "expiresAt",
              revoked_at AS "revokedAt", replaced_by_hash AS "replacedByHash"
       FROM identity.refresh_tokens WHERE token_hash = $1 LIMIT 1`,
      [tokenHash]
    );
    return r.rows[0] ?? null;
  }

  async revokeRefreshToken(tokenHash: string, replacedByHash?: string): Promise<void> {
    await this.pool.query(
      `UPDATE identity.refresh_tokens SET revoked_at = NOW(), replaced_by_hash = COALESCE($2, replaced_by_hash)
       WHERE token_hash = $1 AND revoked_at IS NULL`,
      [tokenHash, replacedByHash ?? null]
    );
  }

  async revokeAllUserRefreshTokens(userId: string): Promise<void> {
    await this.pool.query(
      `UPDATE identity.refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId]
    );
  }
}

class HttpIdeamVerifierClient implements IdeamVerifierClient {
  constructor(private readonly baseUrl: string, private readonly internalKey: string) {}

  async findExpertByEmail(
    email: string
  ): Promise<{ id: number; nombre: string; email: string; rol: FieldRole } | null> {
    const res = await fetch(
      `${this.baseUrl}/internal/experts/by-email/${encodeURIComponent(email)}`,
      {
        headers: { "x-internal-service-key": this.internalKey },
        signal: AbortSignal.timeout(5000),
      }
    );
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`IDEAM service returned status ${res.status}`);
    const body = (await res.json()) as {
      data: { id: number; nombre: string; email: string; rol: FieldRole };
    };
    return body.data;
  }
}

async function seedBootstrapAdmin(repo: IdentityRepository): Promise<void> {
  const email = process.env.SEED_ADMIN_EMAIL || "admin@ideam.gov.co";
  const name = process.env.SEED_ADMIN_NAME || "Administrador IFN";
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) return;

  const existing = await repo.findUserByEmail(email);
  if (!existing) {
    const passwordHash = await hashPassword(password);
    await repo.createUser({ email, name, passwordHash, role: "ADMIN", idIdeam: null });
    logger.info({ email }, "Bootstrapped initial ADMIN user via seed");
  }
}

async function main() {
  const port = Number(process.env.PORT || 4001);
  const databaseUrl = process.env.DATABASE_URL;
  const ideamUrl = process.env.IDEAM_SERVICE_URL || "http://ideam-experts-mock:4004";
  const internalKey = process.env.INTERNAL_SERVICE_KEY;

  if (!databaseUrl || !internalKey || internalKey.length < 32) {
    throw new Error("DATABASE_URL and INTERNAL_SERVICE_KEY (>=32 chars) are required.");
  }

  const pool = new Pool({ connectionString: databaseUrl });
  await runSqlMigrations(pool, "identity", path.resolve(__dirname, "../migrations"));

  const repo = new PgIdentityRepository(pool);
  await seedBootstrapAdmin(repo);

  const keys = await loadOrCreateEd25519Keys(
    process.env.JWT_PRIVATE_KEY_B64,
    process.env.JWT_PUBLIC_KEY_B64
  );

  const app = createIdentityApp({
    repo,
    ideamClient: new HttpIdeamVerifierClient(ideamUrl, internalKey),
    keys,
    issuer: process.env.JWT_ISSUER || "ifn-identity",
    audience: process.env.JWT_AUDIENCE || "ifn-api",
    accessTokenTtl: process.env.ACCESS_TOKEN_TTL || "15m",
    refreshTokenTtlDays: Number(process.env.REFRESH_TOKEN_TTL_DAYS || 7),
  });

  const server = app.listen(port, () => {
    logger.info({ port, kid: keys.kid }, "identity-service listening");
  });

  const shutdown = async () => {
    logger.info("Shutting down identity-service");
    server.close();
    await pool.end();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err) => {
  logger.fatal({ err }, "identity-service failed to start");
  process.exit(1);
});
