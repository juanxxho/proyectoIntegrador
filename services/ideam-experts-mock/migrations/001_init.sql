-- Simulated external IDEAM Experts database (read-only by platform services)
CREATE TABLE IF NOT EXISTS ideam.expertos (
  id INTEGER PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  email VARCHAR(120) UNIQUE NOT NULL,
  rol VARCHAR(40) NOT NULL CHECK (rol IN ('JEFE_BRIGADA', 'BOTANICO', 'AUXILIAR', 'COINVESTIGADOR')),
  especialidad VARCHAR(120) NOT NULL,
  telefono VARCHAR(30),
  activo BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_expertos_rol ON ideam.expertos(rol);
CREATE INDEX IF NOT EXISTS idx_expertos_email ON ideam.expertos(LOWER(email));

-- Idempotent seed of realistic IDEAM Colombian forestry specialists
INSERT INTO ideam.expertos (id, nombre, email, rol, especialidad, telefono) VALUES
  (101, 'Carlos Andrés Mendoza', 'carlos.mendoza@ideam.gov.co', 'JEFE_BRIGADA', 'Ingeniería Forestal', '+57 310 555 0101'),
  (102, 'Laura Sofía Ramírez', 'laura.ramirez@ideam.gov.co', 'JEFE_BRIGADA', 'Gestión Ambiental y Cuencas', '+57 310 555 0102'),
  (103, 'Diego Fernando Castro', 'diego.castro@ideam.gov.co', 'JEFE_BRIGADA', 'Silvicultura Tropical', '+57 310 555 0103'),
  (201, 'María Fernanda López', 'maria.lopez@ideam.gov.co', 'BOTANICO', 'Taxonomía de Flora Andina', '+57 311 555 0201'),
  (202, 'Julián Esteban Herrera', 'julian.herrera@ideam.gov.co', 'BOTANICO', 'Botánica Amazónica', '+57 311 555 0202'),
  (203, 'Valentina Ortiz Pardo', 'valentina.ortiz@ideam.gov.co', 'BOTANICO', 'Ecología de Bosques Húmedos', '+57 311 555 0203'),
  (301, 'Andrés Felipe Vargas', 'andres.vargas@ideam.gov.co', 'AUXILIAR', 'Cartografía y Registro Fotográfico GPS', '+57 312 555 0301'),
  (302, 'Camila Andrea Torres', 'camila.torres@ideam.gov.co', 'AUXILIAR', 'Logística de Campo y Georreferenciación', '+57 312 555 0302'),
  (303, 'Mateo Alejandro Silva', 'mateo.silva@ideam.gov.co', 'AUXILIAR', 'Medición Dasométrica y Fotografía', '+57 312 555 0303'),
  (401, 'Paula Andrea Gómez', 'paula.gomez@ideam.gov.co', 'COINVESTIGADOR', 'Inventario de Carbono y Biomasa', '+57 313 555 0401'),
  (402, 'Santiago Morales Ruiz', 'santiago.morales@ideam.gov.co', 'COINVESTIGADOR', 'Suelos Forestales', '+57 313 555 0402'),
  (403, 'Natalia Rojas Peña', 'natalia.rojas@ideam.gov.co', 'COINVESTIGADOR', 'Biodiversidad y Parcelas Permanentes', '+57 313 555 0403'),
  (404, 'Sebastián Díaz León', 'sebastian.diaz@ideam.gov.co', 'COINVESTIGADOR', 'Teledetección y SIG', '+57 313 555 0404')
ON CONFLICT (id) DO NOTHING;
