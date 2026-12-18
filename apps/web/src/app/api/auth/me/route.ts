import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ACCESS_COOKIE, getGatewayUrl, isSecureCookie, REFRESH_COOKIE } from "@/lib/server-session";

export async function GET() {
  const store = await cookies();
  const accessToken = store.get(ACCESS_COOKIE)?.value;
  const refreshToken = store.get(REFRESH_COOKIE)?.value;

  try {
    if (accessToken) {
      const res = await fetch(`${getGatewayUrl()}/api/v1/auth/me`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        return NextResponse.json(data, { status: 200 });
      }
    }

    if (refreshToken) {
      const refreshRes = await fetch(`${getGatewayUrl()}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
        cache: "no-store",
      });
      if (refreshRes.ok) {
        const refreshed = await refreshRes.json();
        const response = NextResponse.json({ user: refreshed.user }, { status: 200 });
        const secure = isSecureCookie();
        response.cookies.set(ACCESS_COOKIE, refreshed.accessToken, {
          httpOnly: true,
          secure,
          sameSite: "lax",
          path: "/",
          maxAge: 60 * 15,
        });
        response.cookies.set(REFRESH_COOKIE, refreshed.refreshToken, {
          httpOnly: true,
          secure,
          sameSite: "lax",
          path: "/",
          maxAge: 60 * 60 * 24 * 7,
        });
        return response;
      }
    }
  } catch {
    return NextResponse.json(
      { error: { code: "BAD_GATEWAY", message: "No se pudo verificar la sesión con el API Gateway." } },
      { status: 502 }
    );
  }

  return NextResponse.json({ user: null }, { status: 401 });
}
