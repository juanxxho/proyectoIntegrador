import crypto from "node:crypto";
import sharp from "sharp";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTokenVerifier, type FieldRole, type Role } from "./packages/shared/src/index.js";
import { createIdeamApp, type IdeamExpert, type IdeamRepository } from "./services/ideam-experts-mock/src/app.js";
import {
  createIdentityApp,
  type IdentityRepository,
  type PublicUser,
  type RefreshTokenRecord,
  type UserRecord,
} from "./services/identity-service/src/app.js";
import { hashPassword, loadOrCreateEd25519Keys, signAccessToken } from "./services/identity-service/src/crypto.js";
import {
  createOperationsApp,
  type BrigadaMember,
  type BrigadaRecord,
  type InvestigacionRecord,
  type NovedadRecord,
  type OperationsRepository,
  type TareaRecord,
} from "./services/operations-service/src/app.js";
import {
  createFieldDataApp,
  type CatalogoMaterial,
  type FieldDataRepository,
  type FotoRecord,
  type InventarioRecord,
  type MuestraRecord,
  type ReporteRecord,
} from "./services/field-data-service/src/app.js";
import type { ObjectStorage } from "./services/field-data-service/src/media.js";
import type { EmailDispatcher } from "./services/field-data-service/src/reports.js";

const INTERNAL_KEY = "test_internal_service_key_32_characters_minimum_2026";
const ISSUER = "ifn-identity";
const AUDIENCE = "ifn-api";

const SEED_EXPERTS: IdeamExpert[] = [
  { id: 101, nombre: "Carlos Mendoza", email: "carlos.mendoza@ideam.gov.co", rol: "JEFE_BRIGADA", especialidad: "Forestal", telefono: null, activo: true },
  { id: 201, nombre: "María López", email: "maria.lopez@ideam.gov.co", rol: "BOTANICO", especialidad: "Taxonomía", telefono: null, activo: true },
  { id: 301, nombre: "Andrés Vargas", email: "andres.vargas@ideam.gov.co", rol: "AUXILIAR", especialidad: "GPS y Foto", telefono: null, activo: true },
  { id: 401, nombre: "Paula Gómez", email: "paula.gomez@ideam.gov.co", rol: "COINVESTIGADOR", especialidad: "Biomasa", telefono: null, activo: true },
  { id: 402, nombre: "Santiago Morales", email: "santiago.morales@ideam.gov.co", rol: "COINVESTIGADOR", especialidad: "Suelos", telefono: null, activo: true },
];

describe("IFN v2 Security & Functional Regression Suite", () => {
  it("blocks unauthenticated PII enumeration on ideam-experts-mock", async () => {
    const repo: IdeamRepository = {
      async findAll(rol?: FieldRole) {
        return rol ? SEED_EXPERTS.filter((e) => e.rol === rol) : SEED_EXPERTS;
      },
      async findByEmail(email: string) {
        return SEED_EXPERTS.find((e) => e.email === email) ?? null;
      },
      async findByIds(ids: number[]) {
        return SEED_EXPERTS.filter((e) => ids.includes(e.id));
      },
    };
    const app = createIdeamApp(repo, INTERNAL_KEY);

    // Without internal key -> 403 Forbidden
    const unauth = await request(app).get("/internal/experts/by-email/carlos.mendoza@ideam.gov.co");
    expect(unauth.status).toBe(403);

    // With valid internal key -> 200 OK
    const auth = await request(app)
      .get("/internal/experts/by-email/carlos.mendoza@ideam.gov.co")
      .set("x-internal-service-key", INTERNAL_KEY);
    expect(auth.status).toBe(200);
    expect(auth.body.data.rol).toBe("JEFE_BRIGADA");
  });

  it("blocks ADMIN self-registration, enforces scrypt/Ed25519 refresh rotation, and hides password hashes", async () => {
    const users = new Map<string, UserRecord>();
    const tokens = new Map<string, RefreshTokenRecord>();

    const adminId = crypto.randomUUID();
    users.set(adminId, {
      id: adminId,
      email: "admin@ideam.gov.co",
      name: "Admin IFN",
      passwordHash: await hashPassword("AdminIFN2026!Secure"),
      role: "ADMIN",
      idIdeam: null,
      isActive: true,
      createdAt: new Date().toISOString(),
    });

    const repo: IdentityRepository = {
      async findUserByEmail(email) {
        return [...users.values()].find((u) => u.email === email.toLowerCase()) ?? null;
      },
      async findUserById(id) {
        return users.get(id) ?? null;
      },
      async listUsers() {
        const items: PublicUser[] = [...users.values()].map(({ passwordHash: _, ...rest }) => rest);
        return { items, total: items.length };
      },
      async createUser(input) {
        const id = crypto.randomUUID();
        const rec: UserRecord = { id, ...input, isActive: true, createdAt: new Date().toISOString() };
        users.set(id, rec);
        const { passwordHash: _, ...pub } = rec;
        return pub;
      },
      async updateUser() {
        return null;
      },
      async deleteUser() {
        return false;
      },
      async saveRefreshToken(userId, tokenHash, expiresAt) {
        tokens.set(tokenHash, {
          id: crypto.randomUUID(),
          userId,
          tokenHash,
          expiresAt,
          revokedAt: null,
          replacedByHash: null,
        });
      },
      async findRefreshToken(tokenHash) {
        return tokens.get(tokenHash) ?? null;
      },
      async revokeRefreshToken(tokenHash, replacedByHash) {
        const t = tokens.get(tokenHash);
        if (t && !t.revokedAt) {
          t.revokedAt = new Date();
          t.replacedByHash = replacedByHash ?? null;
        }
      },
      async revokeAllUserRefreshTokens(userId) {
        for (const t of tokens.values()) {
          if (t.userId === userId && !t.revokedAt) t.revokedAt = new Date();
        }
      },
    };

    const keys = await loadOrCreateEd25519Keys();
    const app = createIdentityApp({
      repo,
      ideamClient: {
        async findExpertByEmail(email) {
          return SEED_EXPERTS.find((e) => e.email === email) ?? null;
        },
      },
      keys,
      issuer: ISSUER,
      audience: AUDIENCE,
      accessTokenTtl: "15m",
      refreshTokenTtlDays: 7,
    });

    // 1. Self-registering as ADMIN must be blocked (OWASP API5)
    const escalate = await request(app).post("/auth/register").send({
      email: "attacker@evil.com",
      password: "Attacker2026!Strong",
      role: "ADMIN",
    });
    expect(escalate.status).toBe(400);

    // 2. Registering verified IDEAM expert succeeds without leaking passwordHash
    const reg = await request(app).post("/auth/register").send({
      email: "carlos.mendoza@ideam.gov.co",
      password: "Carlos2026!Secure",
      role: "JEFE_BRIGADA",
    });
    expect(reg.status).toBe(201);
    expect(reg.body.user.passwordHash).toBeUndefined();
    expect(reg.body.user.idIdeam).toBe(101);

    // 3. Login uses generic 401 for unknown email & wrong password (no enumeration)
    const badLogin = await request(app).post("/auth/login").send({
      email: "nobody@ideam.gov.co",
      password: "WrongPassword1!",
    });
    expect(badLogin.status).toBe(401);

    // 4. Valid login + refresh rotation + reuse detection
    const login = await request(app).post("/auth/login").send({
      email: "carlos.mendoza@ideam.gov.co",
      password: "Carlos2026!Secure",
    });
    expect(login.status).toBe(200);
    const refresh1 = login.body.refreshToken as string;

    const rotated = await request(app).post("/auth/refresh").send({ refreshToken: refresh1 });
    expect(rotated.status).toBe(200);
    const refresh2 = rotated.body.refreshToken as string;

    // Reusing old refresh1 must trigger reuse detection and revoke refresh2 too
    const reused = await request(app).post("/auth/refresh").send({ refreshToken: refresh1 });
    expect(reused.status).toBe(401);
    const revokedFamily = await request(app).post("/auth/refresh").send({ refreshToken: refresh2 });
    expect(revokedFamily.status).toBe(401);

    // 5. /users requires ADMIN (401 unauth, 403 non-admin, 200 admin without passwordHash)
    expect((await request(app).get("/users")).status).toBe(401);
    expect(
      (await request(app).get("/users").set("Authorization", `Bearer ${login.body.accessToken}`)).status
    ).toBe(403);

    const adminLogin = await request(app).post("/auth/login").send({
      email: "admin@ideam.gov.co",
      password: "AdminIFN2026!Secure",
    });
    const usersList = await request(app)
      .get("/users")
      .set("Authorization", `Bearer ${adminLogin.body.accessToken}`);
    expect(usersList.status).toBe(200);
    expect(usersList.body.data.every((u: Record<string, unknown>) => !("passwordHash" in u))).toBe(true);
  });

  it("enforces RF-003 dates, RF-006 brigade rules, RF-011 assignment, and RF-009 anti-IDOR task isolation", async () => {
    const keys = await loadOrCreateEd25519Keys();
    const verifyToken = createTokenVerifier({ publicKey: keys.publicKey, issuer: ISSUER, audience: AUDIENCE });

    const makeJwt = (role: Role, idIdeam: number | null) =>
      signAccessToken(
        { sub: crypto.randomUUID(), email: `${role.toLowerCase()}@ideam.gov.co`, name: role, role, idIdeam },
        keys,
        ISSUER,
        AUDIENCE,
        "15m"
      );

    const brigadas = new Map<string, BrigadaRecord>();
    const investigaciones = new Map<string, InvestigacionRecord>();
    const tareas = new Map<string, TareaRecord>();
    const novedades: NovedadRecord[] = [];

    const repo: OperationsRepository = {
      async listBrigadas() {
        return [...brigadas.values()];
      },
      async findBrigadaById(id) {
        return brigadas.get(id) ?? null;
      },
      async findActiveBrigadaByExpertoId(expId) {
        return [...brigadas.values()].find((b) => b.miembros.some((m) => m.expertoId === expId)) ?? null;
      },
      async findBusyExpertoIds() {
        return [];
      },
      async createBrigada(nombre, miembros: BrigadaMember[]) {
        const rec: BrigadaRecord = {
          id: crypto.randomUUID(),
          nombre,
          estado: "DISPONIBLE",
          miembros,
          createdAt: new Date().toISOString(),
        };
        brigadas.set(rec.id, rec);
        return rec;
      },
      async updateBrigadaEstado(id, estado) {
        const b = brigadas.get(id);
        if (!b) return null;
        b.estado = estado;
        return b;
      },
      async listInvestigaciones(expId) {
        const all = [...investigaciones.values()];
        return expId ? all.filter((i) => i.brigada?.miembros.some((m) => m.expertoId === expId)) : all;
      },
      async findInvestigacionById(id) {
        return investigaciones.get(id) ?? null;
      },
      async findActiveInvestigacionByExpertoId(expId) {
        return [...investigaciones.values()].find((i) => i.brigada?.miembros.some((m) => m.expertoId === expId)) ?? null;
      },
      async createInvestigacion(input) {
        const rec: InvestigacionRecord = {
          id: crypto.randomUUID(),
          ...input,
          estado: "PLANIFICADA",
          brigadaId: null,
          brigada: null,
          createdAt: new Date().toISOString(),
        };
        investigaciones.set(rec.id, rec);
        return rec;
      },
      async assignBrigadaToInvestigacion(invId, brigadaId) {
        const inv = investigaciones.get(invId)!;
        const b = brigadas.get(brigadaId)!;
        b.estado = "ASIGNADA";
        inv.brigadaId = brigadaId;
        inv.brigada = b;
        inv.estado = "EN_CURSO";
        return inv;
      },
      async updateInvestigacionEstado() {
        return null;
      },
      async listTareaPlantillas() {
        return [];
      },
      async listTareas(filters) {
        return [...tareas.values()].filter((t) => {
          if (filters.investigacionId && t.investigacionId !== filters.investigacionId) return false;
          if (filters.asignadoExpertoId !== undefined && t.asignadoExpertoId !== filters.asignadoExpertoId) return false;
          if (filters.allowedInvestigacionIds && !filters.allowedInvestigacionIds.includes(t.investigacionId)) return false;
          return true;
        });
      },
      async findTareaById(id) {
        return tareas.get(id) ?? null;
      },
      async createTarea(input) {
        const rec: TareaRecord = {
          id: crypto.randomUUID(),
          ...input,
          estado: "PENDIENTE",
          createdAt: new Date().toISOString(),
        };
        tareas.set(rec.id, rec);
        return rec;
      },
      async updateTareaEstado(id, estado) {
        const t = tareas.get(id);
        if (!t) return null;
        t.estado = estado;
        return t;
      },
      async listNovedades() {
        return novedades;
      },
      async createNovedad(input) {
        const rec: NovedadRecord = { id: crypto.randomUUID(), ...input, createdAt: new Date().toISOString() };
        novedades.push(rec);
        return rec;
      },
    };

    const app = createOperationsApp({
      repo,
      ideamClient: {
        async listExperts() {
          return SEED_EXPERTS;
        },
        async getExpertsByIds(ids) {
          return SEED_EXPERTS.filter((e) => ids.includes(e.id));
        },
      },
      verifyToken,
      internalServiceKey: INTERNAL_KEY,
    });

    const adminTok = await makeJwt("ADMIN", null);
    const jefeTok = await makeJwt("JEFE_BRIGADA", 101);
    const botTok = await makeJwt("BOTANICO", 201);

    // RF-003: fechaFin < fechaInicio must fail
    const badDates = await request(app)
      .post("/investigaciones")
      .set("Authorization", `Bearer ${adminTok}`)
      .send({
        nombre: "Inv Santander 2026",
        departamento: "Santander",
        municipio: "Bucaramanga",
        fechaInicio: "2026-06-10",
        fechaFin: "2026-06-01",
      });
    expect(badDates.status).toBe(400);

    // Valid investigation
    const invRes = await request(app)
      .post("/investigaciones")
      .set("Authorization", `Bearer ${adminTok}`)
      .send({
        nombre: "Inv Santander 2026",
        departamento: "Santander",
        municipio: "Bucaramanga",
        fechaInicio: "2026-06-01",
        fechaFin: "2026-06-15",
      });
    expect(invRes.status).toBe(201);

    // RF-006: Valid 5-member brigade (1 Jefe, 1 Botanico, 1 Auxiliar, 2 Co-investigadores)
    const briRes = await request(app)
      .post("/brigadas")
      .set("Authorization", `Bearer ${adminTok}`)
      .send({ nombre: "Brigada Nororiente", expertoIds: [101, 201, 301, 401, 402] });
    expect(briRes.status).toBe(201);

    // RF-011: Assign brigade
    const assignRes = await request(app)
      .post(`/investigaciones/${invRes.body.data.id}/asignar-brigada`)
      .set("Authorization", `Bearer ${adminTok}`)
      .send({ brigadaId: briRes.body.data.id });
    expect(assignRes.status).toBe(200);
    expect(assignRes.body.data.estado).toBe("EN_CURSO");

    // RF-008: Jefe assigns tasks to Botanico (201) and Auxiliar (301)
    const tBot = await request(app)
      .post("/tareas")
      .set("Authorization", `Bearer ${jefeTok}`)
      .send({
        investigacionId: invRes.body.data.id,
        titulo: "Recolectar muestras",
        asignadoExpertoId: 201,
        fechaLimite: "2026-06-10",
      });
    expect(tBot.status).toBe(201);

    const tAux = await request(app)
      .post("/tareas")
      .set("Authorization", `Bearer ${jefeTok}`)
      .send({
        investigacionId: invRes.body.data.id,
        titulo: "Capturar fotos GPS",
        asignadoExpertoId: 301,
        fechaLimite: "2026-06-10",
      });
    expect(tAux.status).toBe(201);

    // RF-009 Anti-IDOR: Botanico sees ONLY their own task, and cannot update Auxiliar's task
    const botList = await request(app).get("/tareas").set("Authorization", `Bearer ${botTok}`);
    expect(botList.status).toBe(200);
    expect(botList.body.data).toHaveLength(1);
    expect(botList.body.data[0].asignadoExpertoId).toBe(201);

    const idorAttempt = await request(app)
      .patch(`/tareas/${tAux.body.data.id}/estado`)
      .set("Authorization", `Bearer ${botTok}`)
      .send({ estado: "COMPLETADA" });
    expect(idorAttempt.status).toBe(403);
  });

  it("blocks Stored XSS (.svg/.html), enforces RF-005 GPS on photos, and generates real PDF & Excel reports (RF-004/007)", async () => {
    const keys = await loadOrCreateEd25519Keys();
    const verifyToken = createTokenVerifier({ publicKey: keys.publicKey, issuer: ISSUER, audience: AUDIENCE });

    const auxTok = await signAccessToken(
      { sub: crypto.randomUUID(), email: "andres.vargas@ideam.gov.co", name: "Andrés", role: "AUXILIAR", idIdeam: 301 },
      keys,
      ISSUER,
      AUDIENCE,
      "15m"
    );
    const jefeTok = await signAccessToken(
      { sub: crypto.randomUUID(), email: "carlos.mendoza@ideam.gov.co", name: "Carlos", role: "JEFE_BRIGADA", idIdeam: 101 },
      keys,
      ISSUER,
      AUDIENCE,
      "15m"
    );

    const invId = crypto.randomUUID();
    const objects = new Map<string, Buffer>();
    const sentEmails: string[] = [];
    const fotos = new Map<string, FotoRecord>();
    const reportes = new Map<string, ReporteRecord>();

    const storage: ObjectStorage = {
      async putObject(key, body) {
        objects.set(key, body);
      },
      async getObject(key) {
        const b = objects.get(key);
        if (!b) throw new Error("Not found");
        return b;
      },
    };

    const emailDispatcher: EmailDispatcher = {
      async sendReportEmail(input) {
        sentEmails.push(`${input.to}:${input.filename}`);
        return true;
      },
    };

    const repo: FieldDataRepository = {
      async listCatalogoMateriales(): Promise<CatalogoMaterial[]> {
        return [];
      },
      async listInventario(): Promise<InventarioRecord[]> {
        return [];
      },
      async upsertInventarioBatch() {
        return [];
      },
      async listMuestras(): Promise<MuestraRecord[]> {
        return [];
      },
      async createMuestra(input) {
        return { id: crypto.randomUUID(), ...input, createdAt: new Date().toISOString() };
      },
      async listFotos() {
        return [...fotos.values()];
      },
      async findFotoById(id) {
        return fotos.get(id) ?? null;
      },
      async createFoto(input) {
        const rec: FotoRecord = { id: crypto.randomUUID(), ...input, createdAt: new Date().toISOString() };
        fotos.set(rec.id, rec);
        return rec;
      },
      async listReportes() {
        return [...reportes.values()];
      },
      async findReporteById(id) {
        return reportes.get(id) ?? null;
      },
      async createReporte(input) {
        const rec: ReporteRecord = { id: crypto.randomUUID(), ...input, createdAt: new Date().toISOString() };
        reportes.set(rec.id, rec);
        return rec;
      },
    };

    const app = createFieldDataApp({
      repo,
      opsClient: {
        async getInvestigacionSummary(id) {
          if (id !== invId) return null;
          return {
            investigacion: {
              id: invId,
              nombre: "Bosque Andino Santander",
              departamento: "Santander",
              municipio: "Piedecuesta",
              fechaInicio: "2026-07-01",
              fechaFin: "2026-07-15",
              estado: "EN_CURSO",
              brigada: {
                id: crypto.randomUUID(),
                nombre: "Brigada 1",
                estado: "ASIGNADA",
                miembros: [
                  { expertoId: 101, nombre: "Carlos Mendoza", email: "carlos.mendoza@ideam.gov.co", rolEnBrigada: "JEFE_BRIGADA" },
                  { expertoId: 301, nombre: "Andrés Vargas", email: "andres.vargas@ideam.gov.co", rolEnBrigada: "AUXILIAR" },
                ],
              },
            },
            tareas: [],
            novedades: [],
          };
        },
      },
      storage,
      emailDispatcher,
      defaultAdminEmail: "admin@ideam.gov.co",
      verifyToken,
    });

    // 1. Spoofed SVG/XSS disguised as image/jpeg MUST be rejected by magic bytes
    const svgPayload = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const xssUpload = await request(app)
      .post("/fotos")
      .set("Authorization", `Bearer ${auxTok}`)
      .field("investigacionId", invId)
      .field("descripcion", "Intento XSS")
      .field("gpsActivo", "true")
      .field("latitud", "7.125")
      .field("longitud", "-73.119")
      .attach("foto", svgPayload, { filename: "evil.jpg", contentType: "image/jpeg" });
    expect(xssUpload.status).toBe(400);

    // 2. Real PNG with gpsActivo = false MUST be rejected (RF-005)
    const validPng = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 20, g: 120, b: 60 } },
    })
      .png()
      .toBuffer();

    const noGps = await request(app)
      .post("/fotos")
      .set("Authorization", `Bearer ${auxTok}`)
      .field("investigacionId", invId)
      .field("descripcion", "Sin GPS")
      .field("gpsActivo", "false")
      .field("latitud", "7.125")
      .field("longitud", "-73.119")
      .attach("foto", validPng, { filename: "parcela.png", contentType: "image/png" });
    expect(noGps.status).toBe(400);

    // 3. Valid PNG with GPS active succeeds and private file download requires auth
    const goodUpload = await request(app)
      .post("/fotos")
      .set("Authorization", `Bearer ${auxTok}`)
      .field("investigacionId", invId)
      .field("descripcion", "Parcela 1 con GPS activo")
      .field("gpsActivo", "true")
      .field("latitud", "7.125")
      .field("longitud", "-73.119")
      .attach("foto", validPng, { filename: "parcela.png", contentType: "image/png" });
    expect(goodUpload.status).toBe(201);
    const fotoId = goodUpload.body.data.id as string;

    expect((await request(app).get(`/fotos/${fotoId}/archivo`)).status).toBe(401);
    const fotoDownload = await request(app)
      .get(`/fotos/${fotoId}/archivo`)
      .set("Authorization", `Bearer ${jefeTok}`);
    expect(fotoDownload.status).toBe(200);
    expect(fotoDownload.headers["x-content-type-options"]).toBe("nosniff");

    // 4. RF-004 & RF-007: Real PDF & Excel reports with exact naming convention + email dispatch
    const pdfRes = await request(app)
      .post("/reportes/generar")
      .set("Authorization", `Bearer ${jefeTok}`)
      .send({ investigacionId: invId, formato: "PDF", enviarCorreo: true });
    expect(pdfRes.status).toBe(201);
    expect(pdfRes.body.data.nombreArchivo).toBe("Bosque_Andino_Santander_2026-07-01_2026-07-15.pdf");
    expect(pdfRes.body.data.enviadoCorreo).toBe(true);

    const binaryParser = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: Buffer) => void) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer | string) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    };

    const pdfBytes = await request(app)
      .get(`/reportes/${pdfRes.body.data.id}/descargar`)
      .set("Authorization", `Bearer ${jefeTok}`)
      .buffer(true)
      .parse(binaryParser);
    expect(pdfBytes.status).toBe(200);
    expect(Buffer.from(pdfBytes.body).subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const xlsxRes = await request(app)
      .post("/reportes/generar")
      .set("Authorization", `Bearer ${jefeTok}`)
      .send({ investigacionId: invId, formato: "EXCEL", enviarCorreo: true });
    expect(xlsxRes.status).toBe(201);
    expect(xlsxRes.body.data.nombreArchivo).toBe("Bosque_Andino_Santander_2026-07-01_2026-07-15.xlsx");

    const xlsxBytes = await request(app)
      .get(`/reportes/${xlsxRes.body.data.id}/descargar`)
      .set("Authorization", `Bearer ${jefeTok}`)
      .buffer(true)
      .parse(binaryParser);
    expect(xlsxBytes.status).toBe(200);
    expect(Buffer.from(xlsxBytes.body).subarray(0, 2).toString("ascii")).toBe("PK");
    expect(sentEmails).toHaveLength(2);
  });
});
