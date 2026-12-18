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

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/proxy${path}`, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = "Ocurrió un error al comunicarse con el servidor.";
    try {
      const errBody = (await res.json()) as { error?: { message?: string } };
      if (errBody?.error?.message) message = errBody.error.message;
    } catch {
      // keep generic error message
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}
