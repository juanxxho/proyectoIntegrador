export const ROLES = [
  "ADMIN",
  "JEFE_BRIGADA",
  "BOTANICO",
  "AUXILIAR",
  "COINVESTIGADOR",
] as const;

export type Role = (typeof ROLES)[number];

export const FIELD_ROLES = [
  "JEFE_BRIGADA",
  "BOTANICO",
  "AUXILIAR",
  "COINVESTIGADOR",
] as const;

export type FieldRole = (typeof FIELD_ROLES)[number];

export const SUBORDINATE_FIELD_ROLES = [
  "BOTANICO",
  "AUXILIAR",
  "COINVESTIGADOR",
] as const;

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: "Administrador",
  JEFE_BRIGADA: "Jefe de Brigada",
  BOTANICO: "Botánico",
  AUXILIAR: "Auxiliar Técnico",
  COINVESTIGADOR: "Co-investigador",
};

export const ROLE_DASHBOARD_PATH: Record<Role, string> = {
  ADMIN: "/dashboard/admin",
  JEFE_BRIGADA: "/dashboard/jefe",
  BOTANICO: "/dashboard/botanico",
  AUXILIAR: "/dashboard/auxiliar",
  COINVESTIGADOR: "/dashboard/coinvestigador",
};

export function getDashboardPath(role: Role): string {
  return ROLE_DASHBOARD_PATH[role];
}

export function stripAccents(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

export function normalizeRoleInput(raw: string): Role | null {
  const cleaned = stripAccents(raw).replace(/[\s-]+/g, "_");
  switch (cleaned) {
    case "admin":
    case "administrador":
      return "ADMIN";
    case "jefe":
    case "jefe_brigada":
    case "jefe_de_brigada":
      return "JEFE_BRIGADA";
    case "botanico":
      return "BOTANICO";
    case "auxiliar":
    case "auxiliar_tecnico":
      return "AUXILIAR";
    case "coinvestigador":
    case "co_investigador":
      return "COINVESTIGADOR";
    default:
      return null;
  }
}
