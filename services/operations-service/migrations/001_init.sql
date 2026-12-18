CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- RF-006: Brigadas (normalized members support 1 Jefe + >=1 Botanico + >=1 Auxiliar + >=1..N Coinvestigadores)
CREATE TABLE IF NOT EXISTS ops.brigadas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre VARCHAR(120) UNIQUE NOT NULL,
  estado VARCHAR(24) NOT NULL DEFAULT 'DISPONIBLE'
    CHECK (estado IN ('DISPONIBLE', 'ASIGNADA', 'EN_CURSO', 'FINALIZADA')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ops.brigada_miembros (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brigada_id UUID NOT NULL REFERENCES ops.brigadas(id) ON DELETE CASCADE,
  experto_id INTEGER NOT NULL,
  nombre VARCHAR(120) NOT NULL,
  email VARCHAR(120) NOT NULL,
  rol_en_brigada VARCHAR(32) NOT NULL
    CHECK (rol_en_brigada IN ('JEFE_BRIGADA', 'BOTANICO', 'AUXILIAR', 'COINVESTIGADOR')),
  UNIQUE (brigada_id, experto_id)
);

CREATE INDEX IF NOT EXISTS idx_brigada_miembros_experto ON ops.brigada_miembros(experto_id);

-- RF-003 & RF-011: Investigaciones (DB-enforced unique name & fecha_fin >= fecha_inicio)
CREATE TABLE IF NOT EXISTS ops.investigaciones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre VARCHAR(150) NOT NULL,
  departamento VARCHAR(100) NOT NULL,
  municipio VARCHAR(100) NOT NULL,
  fecha_inicio DATE NOT NULL,
  fecha_fin DATE NOT NULL,
  estado VARCHAR(24) NOT NULL DEFAULT 'PLANIFICADA'
    CHECK (estado IN ('PLANIFICADA', 'EN_CURSO', 'FINALIZADA', 'CANCELADA')),
  brigada_id UUID UNIQUE REFERENCES ops.brigadas(id) ON DELETE SET NULL,
  created_by_user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_investigacion_fechas CHECK (fecha_fin >= fecha_inicio)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_investigaciones_nombre_unique
  ON ops.investigaciones (LOWER(TRIM(nombre)));

-- RF-008: Predefined IFN task templates catalog
CREATE TABLE IF NOT EXISTS ops.tarea_plantillas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo VARCHAR(160) UNIQUE NOT NULL,
  descripcion TEXT NOT NULL,
  rol_sugerido VARCHAR(32)
    CHECK (rol_sugerido IS NULL OR rol_sugerido IN ('BOTANICO', 'AUXILIAR', 'COINVESTIGADOR'))
);

INSERT INTO ops.tarea_plantillas (titulo, descripcion, rol_sugerido) VALUES
  ('Registrar condiciones ambientales', 'Medir y documentar temperatura, humedad relativa, nubosidad y precipitaciones en parcela.', 'COINVESTIGADOR'),
  ('Tomar observaciones técnicas del terreno', 'Registrar pendiente, tipo de suelo, drenaje y perturbaciones visibles en el conglomerado.', 'COINVESTIGADOR'),
  ('Apoyar en documentación logística', 'Controlar planillas de campo, permisos de ingreso, rutas y cronograma diario de la brigada.', 'AUXILIAR'),
  ('Recolectar y etiquetar muestras botánicas', 'Colectar especímenes vegetales, registrar fisonomía del bosque y codificar muestras según Manual IFN.', 'BOTANICO'),
  ('Capturar registro fotográfico georreferenciado', 'Documentar parcelas, individuos y evidencias con GPS activo y descripción técnica.', 'AUXILIAR'),
  ('Verificar inventario inicial y final de equipos y EPP', 'Revisar estado, cantidades entregadas y devueltas de herramientas y protección personal.', 'AUXILIAR'),
  ('Otra tarea definida por el jefe de brigada', 'Actividad operativa personalizada según condiciones específicas de la zona.', NULL)
ON CONFLICT (titulo) DO NOTHING;

-- RF-008 & RF-009: Assigned tasks
CREATE TABLE IF NOT EXISTS ops.tareas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investigacion_id UUID NOT NULL REFERENCES ops.investigaciones(id) ON DELETE CASCADE,
  plantilla_id UUID REFERENCES ops.tarea_plantillas(id) ON DELETE SET NULL,
  titulo VARCHAR(160) NOT NULL,
  descripcion TEXT NOT NULL DEFAULT '',
  asignado_experto_id INTEGER NOT NULL,
  creado_por_user_id UUID NOT NULL,
  fecha_limite DATE NOT NULL,
  estado VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE'
    CHECK (estado IN ('PENDIENTE', 'EN_CURSO', 'COMPLETADA')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tareas_inv ON ops.tareas(investigacion_id);
CREATE INDEX IF NOT EXISTS idx_tareas_asignado ON ops.tareas(asignado_experto_id);

-- RF-001: Novedades (field incidents linked to active investigation + involved staff)
CREATE TABLE IF NOT EXISTS ops.novedades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  investigacion_id UUID NOT NULL REFERENCES ops.investigaciones(id) ON DELETE CASCADE,
  nombre VARCHAR(160) NOT NULL,
  fecha_incidente DATE NOT NULL,
  categoria VARCHAR(32) NOT NULL
    CHECK (categoria IN ('CLIMA', 'EQUIPO_DANADO', 'CAMBIO_RUTA', 'AUSENCIA_PERSONAL', 'SEGURIDAD', 'LOGISTICA', 'OTRA')),
  gravedad VARCHAR(16) NOT NULL CHECK (gravedad IN ('BAJA', 'MEDIA', 'GRAVE')),
  descripcion TEXT NOT NULL,
  solucion_aplicada TEXT NOT NULL DEFAULT '',
  registrado_por_user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ops.novedad_personal (
  novedad_id UUID NOT NULL REFERENCES ops.novedades(id) ON DELETE CASCADE,
  experto_id INTEGER NOT NULL,
  PRIMARY KEY (novedad_id, experto_id)
);

CREATE INDEX IF NOT EXISTS idx_novedades_inv ON ops.novedades(investigacion_id);
CREATE INDEX IF NOT EXISTS idx_novedades_fecha ON ops.novedades(fecha_incidente);
