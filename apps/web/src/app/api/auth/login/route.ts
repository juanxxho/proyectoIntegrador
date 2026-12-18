import { NextResponse } from "next/server";
import { ACCESS_COOKIE, getGatewayUrl, isSecureCookie, REFRESH_COOKIE } from "@/lib/server-session";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const upstream = await fetch(`${getGatewayUrl()}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });

    const data = await upstream.json();
    if (!upstream.ok) {
      return NextResponse.json(data, { status: upstream.status });
    }

    const response = NextResponse.json({ user: data.user }, { status: 200 });
    const secure = isSecureCookie();

    response.cookies.set(ACCESS_COOKIE, data.accessToken, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 15,
    });
    response.cookies.set(REFRESH_COOKIE, data.refreshToken, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return response;
  } catch {
    return NextResponse.json(
      { error: { code: "BAD_GATEWAY", message: "No se pudo conectar con el servicio de autenticación." } },
      { status: 502 }
    );
  }
}
