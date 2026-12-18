import { NextResponse } from "next/server";
import { getGatewayUrl } from "@/lib/server-session";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const upstream = await fetch(`${getGatewayUrl()}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });

    const data = await upstream.json();
    return NextResponse.json(data, { status: upstream.status });
  } catch {
    return NextResponse.json(
      { error: { code: "BAD_GATEWAY", message: "No se pudo conectar con el servicio de registro." } },
      { status: 502 }
    );
  }
}
