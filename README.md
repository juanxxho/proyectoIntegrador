# Proyecto Integrador v2 — Sistema de Gestión del Inventario Forestal Nacional (IFN / IDEAM)

Reingeniería profesional del proyecto integrador universitario (UDI — Ingeniería de Sistemas), cumpliendo al **100%** los requisitos funcionales `RF-001` a `RF-011` con arquitectura de microservicios consolidados, seguridad informática alineada a **OWASP Top 10:2025 / OWASP API Security Top 10:2023**, migraciones SQL versionadas y frontend Next.js 16 endurecido.

## Arquitectura de Microservicios Consolidados

| Servicio | Puerto interno | Responsabilidad | Almacenamiento |
|---|---:|---|---|
| `apps/web` (Next.js 16 + BFF) | `3000` *(expuesto)* | UI para los 5 roles + Cookies `HttpOnly` + Proxy autenticado | — |
| `services/gateway` | `8080` *(expuesto)* | Helmet, CORS allowlist, Rate Limiting, Request-ID, Proxy | Redis 7 |
| `services/identity-service` | `4001` *(privado)* | Auth Ed25519 (JWKS), `scrypt`, Refresh rotation, Gestión de usuarios | PostgreSQL (`identity`) |
| `services/operations-service` | `4002` *(privado)* | Brigadas (`RF-006`), Investigaciones (`RF-003/011`), Tareas (`RF-008/009`), Novedades (`RF-001`) | PostgreSQL (`ops`) |
| `services/field-data-service` | `4003` *(privado)* | Inventario IFN (`RF-002`), Muestras (`RF-010`), Fotos GPS (`RF-005`), Reportes PDF/Excel + Email (`RF-004/007`) | PostgreSQL (`field`), MinIO (S3), Mailpit (SMTP) |
| `services/ideam-experts-mock` | `4004` *(privado)* | Adaptador read-only de la BD externa simulada de expertos IDEAM | PostgreSQL (`expertos_ideam_db`) |

## Mejoras Clave frente a la v1

- **Seguridad:**
  - Bloqueado el auto-registro de `ADMIN`; el administrador inicial se siembra únicamente por variables de entorno.
  - Tokens **Ed25519 (EdDSA)** asimétricos verificados por **JWKS** (sin `JWT_SECRET` compartido) + **Refresh Tokens rotativos** con detección de reutilización.
  - Cero JWTs en `localStorage` y cero `console.log` de tokens: sesiones en cookies `HttpOnly; SameSite=Lax` vía Next.js BFF.
  - Autenticación interna (`x-internal-service-key` con comparación en tiempo constante) para `ideam-experts-mock` y endpoints internos.
  - Validación de **magic bytes** + re-codificación con `sharp` + almacenamiento privado en **MinIO** para fotografías (mitiga Stored XSS y DoS).
  - Control estricto **anti-IDOR**: identidades derivadas del token, tareas filtradas por miembro asignado y validación de pertenencia a brigada.
- **Integridad y DevOps:**
  - Eliminado `db.sync({ force: true })` → migraciones SQL idempotentes con checksum SHA-256.
  - Eliminados los 38,000+ archivos de `node_modules` y `.env` del control de versiones.
  - Red Docker privada: ninguna base de datos ni microservicio interno expone puertos al host.
  - Dockerfiles multi-etapa sobre **Node.js 24 LTS (`node:24-slim`)** con usuario no-root `USER node`.

## Cómo levantar el sistema

### 1. Con Docker Compose (Entorno completo)
```bash
cp .env.example .env
# Edita .env con claves aleatorias fuertes antes de desplegar
docker compose up --build -d
```
- **Aplicación Web:** `http://localhost:3000`
- **API Gateway Health:** `http://localhost:8080/health`
- **Bandeja de correos de prueba (Mailpit — reportes PDF/Excel automáticos):** `http://localhost:8025`
- **Usuario administrador inicial (dev):** `admin@ideam.gov.co` / `AdminIFN2026!Secure`

### 2. Verificación local (sin Docker)
```bash
npm install
npm run typecheck
npm run build
npm test
```
