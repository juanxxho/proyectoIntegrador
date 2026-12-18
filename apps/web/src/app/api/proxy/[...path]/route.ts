import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ACCESS_COOKIE, getGatewayUrl, isSecureCookie, REFRESH_COOKIE } from "@/lib/server-session";

const ALLOWED_PREFIXES = new Set([
  "users",
  "expertos",
  "brigadas",
  "investigaciones",
  "tareas",
  "novedades",
  "inventario",
  "muestras",
  "fotos",
  "reportes",
]);

async function handleProxy(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const firstSegment = path[0];
  const hasUnsafeSegment = path.some(
    (seg) => !seg || seg === "." || seg === ".." || seg.includes("/") || seg.includes("\\")
  );
  if (!firstSegment || !ALLOWED_PREFIXES.has(firstSegment) || hasUnsafeSegment) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Ruta de API no permitida." } },
      { status: 404 }
    );
  }

  const url = new URL(request.url);

  // Defense-in-depth CSRF check on state-changing requests to cookie-authenticated BFF
  if (request.method !== "GET" && request.method !== "HEAD") {
    const origin = request.headers.get("origin");
    const fetchSite = request.headers.get("sec-fetch-site");
    if ((origin && origin !== url.origin) || fetchSite === "cross-site") {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Solicitud cross-site bloqueada." } },
        { status: 403 }
      );
    }
  }

  const store = await cookies();
  let accessToken = store.get(ACCESS_COOKIE)?.value;
  const refreshToken = store.get(REFRESH_COOKIE)?.value;
  let rotatedCookies: { accessToken: string; refreshToken: string } | null = null;

  const targetUrl = `${getGatewayUrl()}/api/v1/${path.map(encodeURIComponent).join("/")}${url.search}`;

  const rawBody =
    request.method !== "GET" && request.method !== "HEAD"
      ? await request.arrayBuffer()
      : undefined;

  const sendUpstream = async (token?: string) => {
    const headers = new Headers();
    const contentType = request.headers.get("content-type");
    if (contentType) headers.set("content-type", contentType);
    if (token) headers.set("authorization", `Bearer ${token}`);

    return fetch(targetUrl, {
      method: request.method,
      headers,
      body: rawBody ? Buffer.from(rawBody) : undefined,
      cache: "no-store",
    });
  };

  let upstream: Response;
  try {
    upstream = await sendUpstream(accessToken);

    // Automatic single retry using rotating HttpOnly refresh cookie if access token expired
    if (upstream.status === 401 && refreshToken) {
      const refreshRes = await fetch(`${getGatewayUrl()}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
        cache: "no-store",
      });

      if (refreshRes.ok) {
        const refreshed = await refreshRes.json();
        accessToken = refreshed.accessToken;
        rotatedCookies = {
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken,
        };
        upstream = await sendUpstream(accessToken);
      }
    }
  } catch {
    return NextResponse.json(
      { error: { code: "BAD_GATEWAY", message: "No se pudo comunicar con el API Gateway." } },
      { status: 502 }
    );
  }

  const responseBody = await upstream.arrayBuffer();
  const outHeaders = new Headers();
  const upstreamContentType = upstream.headers.get("content-type");
  const upstreamDisposition = upstream.headers.get("content-disposition");
  if (upstreamContentType) outHeaders.set("content-type", upstreamContentType);
  if (upstreamDisposition) outHeaders.set("content-disposition", upstreamDisposition);
  outHeaders.set("x-content-type-options", "nosniff");

  const response = new NextResponse(responseBody, {
    status: upstream.status,
    headers: outHeaders,
  });

  if (rotatedCookies) {
    const secure = isSecureCookie();
    response.cookies.set(ACCESS_COOKIE, rotatedCookies.accessToken, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 15,
    });
    response.cookies.set(REFRESH_COOKIE, rotatedCookies.refreshToken, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
  }

  return response;
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
