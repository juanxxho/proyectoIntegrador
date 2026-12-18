CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- RF-002: Official preloaded IDEAM Manual de Campo IFN equipment catalog (non-editable by field users)
CREATE TABLE IF NOT EXISTS field.catalogo_materiales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo VARCHAR(32) UNIQUE NOT NULL,
  nombre VARCHAR(140) NOT NULL,
  categoria VARCHAR(32) NOT NULL CHECK (categoria IN ('EQUIPOS', 'HERRAMIENTAS', 'MATERIALES', 'EPP')),
  unidad VARCHAR(32) NOT NULL DEFAULT 'Unidad'
);

INSERT INTO field.catalogo_materiales (codigo, nombre, categoria, unidad) VALUES
  ('EQ-GPS-01', 'GPS de alta precisión (Garmin GPSMAP)', 'EQUIPOS', 'Unidad'),
  ('EQ-HIP-02', 'Hipsómetro láser / Telémetro', 'EQUIPOS', 'Unidad'),
  ('EQ-CLI-03', 'Clinómetro óptico Suunto', 'EQUIPOS', 'Unidad'),
  ('EQ-BRU-04', 'Brújula forestal con espejo', 'EQUIPOS', 'Unidad'),
  ('EQ-CAM-05', 'Cámara digital / Dispositivo de campo con GPS', 'EQUIPOS', 'Unidad'),
  ('EQ-RAD-06', 'Radio comunicador VHF de campo', 'EQUIPOS', 'Par'),
  ('HR-CDA-01', 'Cinta diamétrica forestal (5 m)', 'HERRAMIENTAS', 'Unidad'),
  ('HR-DEC-02', 'Decámetro / Cinta métrica de 50 m', 'HERRAMIENTAS', 'Unidad'),
  ('HR-MAC-03', 'Machete con funda de seguridad', 'HERRAMIENTAS', 'Unidad'),
  ('HR-PRB-04', 'Prensa botánica de madera con correas', 'HERRAMIENTAS', 'Unidad'),
  ('HR-TIJ-05', 'Tijera podadora telescópica', 'HERRAMIENTAS', 'Unidad'),
  ('MT-BOL-01', 'Bolsas colectoras herméticas para muestras', 'MATERIALES', 'Paquete x50'),
  ('MT-ETQ-02', 'Etiquetas impermeables y marcadores permanentes', 'MATERIALES', 'Kit'),
  ('MT-PAP-03', 'Papel periódico y alcohol etílico al 70% (herborización)', 'MATERIALES', 'Kit'),
  ('MT-CIN-04', 'Cinta reflectiva de marcación de parcelas', 'MATERIALES', 'Rollo'),
  ('EPP-CAS-01', 'Casco de seguridad forestal con barbuquejo', 'EPP', 'Unidad'),
  ('EPP-BOT-02', 'Botas de campo caña alta antideslizantes', 'EPP', 'Par'),
  ('EPP-POL-03', 'Polainas antiofídicas reforzadas', 'EPP', 'Par'),
  ('EPP-GUA-04', 'Guantes de carnaza / protección mecánica', 'EPP', 'Par'),
  ('EPP-BTQ-05', 'Botiquín de primeros auxilios de campo', 'EPP', 'Unidad')
ON CONFLICT (codigo) DO NOTHING;

-- RF-002: Initial & Final inventory logs per investigation
CREATE TABLE IF NOT EXISTS field.inventario_registros (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investigacion_id UUID NOT NULL,
  fase VARCHAR(16) NOT NULL CHECK (fase IN ('INICIAL', 'FINAL')),
  catalogo_material_id UUID NOT NULL REFERENCES field.catalogo_materiales(id) ON DELETE RESTRICT,
  cantidad INTEGER NOT NULL CHECK (cantidad >= 0),
  observaciones TEXT NOT NULL DEFAULT '',
  registrado_por_user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (investigacion_id, fase, catalogo_material_id)
);

CREATE INDEX IF NOT EXISTS idx_inventario_inv ON field.inventario_registros(investigacion_id);

-- RF-010: Structured & extensible botanical samples (JSONB supports future IFN manual fields)
CREATE TABLE IF NOT EXISTS field.muestras (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investigacion_id UUID NOT NULL,
  codigo_muestra VARCHAR(60) NOT NULL,
  nombre_comun VARCHAR(120) NOT NULL,
  especie VARCHAR(150) NOT NULL,
  ubicacion VARCHAR(255) NOT NULL,
  fisonomia_bosque VARCHAR(40) NOT NULL,
  presencia_lianas BOOLEAN NOT NULL,
  caracteristicas_simple_vista TEXT NOT NULL,
  tamano_individuo_cm NUMERIC(10, 2) NOT NULL CHECK (tamano_individuo_cm > 0),
  determinacion_campo VARCHAR(200) NOT NULL,
  observaciones TEXT NOT NULL DEFAULT '',
  fecha_recoleccion DATE NOT NULL DEFAULT CURRENT_DATE,
  campos_personalizados JSONB NOT NULL DEFAULT '{}'::jsonb,
  botanico_user_id UUID NOT NULL,
  botanico_experto_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (investigacion_id, codigo_muestra)
);

CREATE INDEX IF NOT EXISTS idx_muestras_inv ON field.muestras(investigacion_id);

-- RF-005: Hardened geotagged photos (private MinIO object keys, GPS enforced at DB + API level)
CREATE TABLE IF NOT EXISTS field.fotos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investigacion_id UUID NOT NULL,
  object_key VARCHAR(255) UNIQUE NOT NULL,
  mime_type VARCHAR(32) NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  descripcion TEXT NOT NULL,
  gps_activo BOOLEAN NOT NULL CHECK (gps_activo = TRUE),
  latitud NUMERIC(9, 6) NOT NULL,
  longitud NUMERIC(9, 6) NOT NULL,
  auxiliar_user_id UUID NOT NULL,
  auxiliar_experto_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fotos_inv ON field.fotos(investigacion_id);

-- RF-004 & RF-007: Persisted consolidated investigation reports (PDF & Excel)
CREATE TABLE IF NOT EXISTS field.reportes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investigacion_id UUID NOT NULL,
  nombre_archivo VARCHAR(255) NOT NULL,
  formato VARCHAR(16) NOT NULL CHECK (formato IN ('PDF', 'EXCEL')),
  object_key VARCHAR(255) UNIQUE NOT NULL,
  generado_por_user_id UUID NOT NULL,
  enviado_correo BOOLEAN NOT NULL DEFAULT FALSE,
  correo_destino VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reportes_inv ON field.reportes(investigacion_id);
