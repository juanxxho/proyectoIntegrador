import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_DASHBOARD_PATH, type Role } from "@/lib/roles";

export const ACCESS_COOKIE = "ifn_access_token";
export const REFRESH_COOKIE = "ifn_refresh_token";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  idIdeam: number | null;
}

export function getGatewayUrl(): string {
  return process.env.API_GATEWAY_URL || "http://127.0.0.1:8080";
}

export function isSecureCookie(): boolean {
  return process.env.SESSION_COOKIE_SECURE === "true";
}

/**
 * Server-side session verification (Defense-in-Depth per Next.js 2026 security guidance).
 * Verifies the HttpOnly access token against the API Gateway / identity-service.
 */
export async function getServerSession(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(ACCESS_COOKIE)?.value;
  if (!token) return null;

  try {
    const res = await fetch(`${getGatewayUrl()}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { user?: SessionUser };
    return data.user ?? null;
  } catch {
    return null;
  }
}

export async function requireServerRole(allowedRoles: Role[]): Promise<SessionUser> {
  const user = await getServerSession();
  if (!user) {
    redirect("/login");
  }
  if (!allowedRoles.includes(user.role)) {
    redirect("/unauthorized");
  }
  return user;
}

export function getRoleHomePath(role: Role): string {
  return ROLE_DASHBOARD_PATH[role];
}
