# Proyecto Integrador — Engineering, Architecture & Security Audit (v1 → v2)

**Repository:** `https://github.com/juanxxho/proyectoIntegrador` (`main` = original v1, `v2` = hardened v2 re-engineering)  
**Standards Referenced (Dec 2026):** OWASP Top 10:2025, OWASP API Security Top 10:2023, Node.js 24/26 LTS, Next.js 16.5.3 security guidance (post–CVE-2025-29927 authorization boundaries), Docker hardening practices.

---

## 1. Executive Summary (v1 vs. v2)

| Dimension | Original v1 (`main`) | Hardened v2 (`v2`) |
|---|---|---|
| **IT Security** | Public `administrador` self-registration, hardcoded weak `JWT_SECRET` & root DB passwords in committed `.env` files, unauthenticated endpoints dumping bcrypt hashes, Stored XSS via unrestricted Multer uploads, plaintext JWT logging in browser & backend. | Admin bootstrap via env seed only, asymmetric **Ed25519 (EdDSA)** JWTs via JWKS, `scrypt` timing-safe auth, rotating refresh tokens with reuse detection, `HttpOnly; SameSite=Lax` BFF cookies, CSRF & path-traversal checks, magic-byte + `sharp` image sanitization in private MinIO, anti-IDOR ownership checks. |
| **Data Integrity** | 6 of 9 DB services ran `db.sync({ force: true })` (wiping all tables on restart), zero migrations, zero cross-service validation, ephemeral uploads lost on container rebuild. | Idempotent SQL migrations with SHA-256 checksums, normalized schemas (`identity`, `ops`, `field`) + isolated `expertos_ideam_db`, transactional batch writes, persistent MinIO object storage. |
| **Architecture & DevOps** | 21 containers (~5–6 GB RAM idle), 38,117 committed `node_modules` files, EOL `node:23-slim` as `root`, broken `DB_DATABASE` vs `DB_NAME` env contract, CRLF `wait-for-it.sh`, all 10 DB & 10 service ports exposed to host. | Consolidated microservices (`gateway`, `identity-service`, `operations-service`, `field-data-service`, `ideam-experts-mock`, `web`) + Postgres/Redis/MinIO/Mailpit, strict `.gitignore`/`.dockerignore`, multi-stage `node:24-slim` non-root `USER node`, private internal Docker network, native healthchecks. |
| **Frontend Engineering** | SSR disabled (`if (!mounted) return null`), broken duplicate toast stores, `ignoreBuildErrors: true` masking runtime crashes, 4 conflicting role naming conventions, ~50% mocked views, missing `auxiliar` & `coinvestigador` dashboards. | Next.js `16.5.3` + React 19 with strict TypeScript & ESLint gates (`0` errors), server-side session verification, unified canonical role enum, live workspaces for all 5 roles, real PDF/Excel downloads, GPS-enforced photo upload. |

---

## 2. Key v1 Findings Remediated in v2

### A. Critical Security Vulnerabilities (OWASP)
1. **Privilege Escalation (`OWASP API5:2023` / `A01:2025`):**
   - *v1:* Both `auth-service` (`POST /register`) and `usuarios-service` (`POST /api/usuarios/register`) allowed unauthenticated visitors to self-register as `administrador`, exposed directly in `app/register/page.tsx`.
   - *v2:* `publicRegisterSchema` restricts self-registration strictly to IDEAM-verified field roles (`JEFE_BRIGADA`, `BOTANICO`, `AUXILIAR`, `COINVESTIGADOR`); `ADMIN` accounts can only be seeded via env vars or created by an existing admin.
2. **Unauthenticated Endpoints & Password Hash Exposure (`OWASP API1 / API2 / API3`):**
   - *v1:* `inventario-service` had zero auth on all CRUD routes; `usuarios-service` exposed `GET /` and `GET /:userId` without auth and returned bcrypt password hashes; `brigadas-service` exposed `/experto/correo/:email` publicly; `fotos-service` served `/uploads` without auth.
   - *v2:* Default-deny Ed25519 JWT auth on all routes; `/users` is `ADMIN`-only and strips `passwordHash` in `toPublicUser()`; `ideam-experts-mock` requires constant-time `x-internal-service-key` (stripped at gateway edge); photos stream only via authenticated `GET /fotos/:id/archivo` with `X-Content-Type-Options: nosniff`.
3. **Unrestricted File Upload → Stored XSS & DoS (`OWASP API4 / A04`):**
   - *v1:* `fotos-service` used vulnerable `multer@1.4.5`, had no file size limits or MIME validation, preserved client extensions (`.svg`/`.html`), and left orphaned files on disk.
   - *v2:* Multer 2.x memory storage (5 MB cap, 1 file) → binary magic-byte inspection (`JPEG`/`PNG`/`WebP` only) → `sharp` re-encoding & EXIF stripping → UUID key in private MinIO bucket.
4. **Hardcoded Secrets & Network Exposure (`OWASP API8 / A02`):**
   - *v1:* 11 committed `.env` files + hardcoded `JWT_SECRET=miclaveultrasecreta`, `MYSQL_ROOT_PASSWORD=1234`, and all DB/service ports published to host.
   - *v2:* `.env` gitignored (`.env.example` template only), private `ifn-internal` Docker bridge network exposing only `web` (`127.0.0.1:3000`), `gateway` (`127.0.0.1:8080`), and dev `mailpit` (`127.0.0.1:8025`).
5. **Broken Auth, Token Leakage & Client-Only RBAC (`OWASP API2 / A07`):**
   - *v1:* Live JWTs stored in `localStorage` and logged to `console.log` in both `lib/axios.ts` and `novedades-service`; `AuthContext` trusted unverified `localStorage.getItem("user")`; `botanico` and `jefe` dashboards had no `AuthGuard`.
   - *v2:* Zero JWTs in browser storage or logs; `HttpOnly; SameSite=Lax` cookies managed by Next.js BFF Route Handlers with same-origin CSRF and path-traversal protection; server-side `requireServerRole()` verification on every dashboard page.
6. **Horizontal IDOR & Identity Spoofing (`OWASP API1:2023`):**
   - *v1:* `fotos-service` and `muestras-service` trusted `auxiliar_id`/`botanico_id` from `req.body`; `tareas`/`novedades`/`brigadas` lacked brigade/member ownership checks; frontend hardcoded IDs (`1`).
   - *v2:* Acting user identity is always derived from verified JWT claims (`req.user.sub` / `req.user.idIdeam`); subordinate members only view and update their own assigned tasks; brigade membership and role are validated on every operation.

### B. Architecture, Data & Frontend Fixes
- Removed all `db.sync({ force: true })` data-wiping calls and replaced with versioned SQL migrations.
- Eliminated 38,117 tracked `node_modules` files via strict `.gitignore` and `.dockerignore`.
- Consolidated 11 fragmented services into 5 focused, well-bounded services + shared `@ifn/shared` TypeScript package.
- Replaced stubbed `reportes-service` with real `PDFKit` + `ExcelJS` report generation following the `RF-004` naming convention and automated SMTP dispatch (`RF-007`).
- Upgraded frontend to Next.js `16.5.3` + React 19 with `ignoreBuildErrors: false`, strict CSP/security headers, working notifications, and all 5 role dashboards wired to live APIs.

---

## 3. Production Hardening Checklist (Before VPS / Cloud Deployment)
1. Copy `.env.example` to `.env` and replace every placeholder password/key with cryptographically random values (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
2. Generate persistent Ed25519 keys (`JWT_PRIVATE_KEY_B64` / `JWT_PUBLIC_KEY_B64`) so active JWTs survive `identity-service` restarts.
3. Place a TLS-terminating reverse proxy (Caddy or Nginx + Let's Encrypt) in front of `web` and set `SESSION_COOKIE_SECURE=true`.
4. Rotate any credentials previously committed in the public `main` (v1) history.
5. If scaling `gateway` beyond 1 replica, attach a Redis store (`rate-limit-redis`) to `express-rate-limit`.
