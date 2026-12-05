import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

// Defesa básica em profundidade para o servidor HTTP.
// Limites em memória: em produção com várias instâncias, complemente com Redis/WAF.
const apiBuckets = new Map<string, { count: number; resetAt: number }>();
const API_WINDOW_MS = 60_000;
const API_LIMIT = 90;
const API_WRITE_LIMIT = 18;
const MAX_API_BODY_BYTES = 256 * 1024;

function clientKey(request: Request): string {
  // Em deploy atrás de proxy confiável, prioriza cabeçalhos preenchidos pelo proxy.
  const ip = request.headers.get("cf-connecting-ip")
    || request.headers.get("x-real-ip")
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "unknown";
  return ip.slice(0, 100);
}

function secureResponse(response: Response, request: Request): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  headers.set("X-Frame-Options", "SAMEORIGIN");
  if (new URL(request.url).protocol === "https:") {
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  if (new URL(request.url).pathname.startsWith("/api/")) {
    headers.set("Cache-Control", "no-store");
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function apiGuard(request: Request): Response | null {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) return null;

  const method = request.method.toUpperCase();
  const isWrite = !["GET", "HEAD", "OPTIONS"].includes(method);
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_API_BODY_BYTES) {
    return Response.json({ error: "Corpo da requisição excede o limite permitido." }, { status: 413 });
  }

  // Requisições de navegador que alteram dados devem vir da mesma origem.
  const origin = request.headers.get("origin");
  if (isWrite && origin) {
    try {
      if (new URL(origin).origin !== url.origin) {
        return Response.json({ error: "Origem não autorizada." }, { status: 403 });
      }
    } catch {
      return Response.json({ error: "Origem inválida." }, { status: 403 });
    }
  }

  const now = Date.now();
  const key = `${clientKey(request)}:${isWrite ? "write" : "read"}`;
  let bucket = apiBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + API_WINDOW_MS };
  }
  bucket.count += 1;
  apiBuckets.set(key, bucket);

  // Limpeza oportunista para não deixar o mapa crescer indefinidamente.
  if (apiBuckets.size > 10_000) {
    for (const [k, v] of apiBuckets) if (v.resetAt <= now) apiBuckets.delete(k);
  }

  const limit = isWrite ? API_WRITE_LIMIT : API_LIMIT;
  if (bucket.count > limit) {
    return Response.json(
      { error: "Muitas tentativas. Aguarde um minuto e tente novamente." },
      { status: 429, headers: { "Retry-After": "60", "Cache-Control": "no-store" } },
    );
  }
  return null;
}


async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const blocked = apiGuard(request);
      if (blocked) return secureResponse(blocked, request);
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);
      return secureResponse(normalized, request);
    } catch (error) {
      console.error(error);
      return secureResponse(new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      }), request);
    }
  },
};
