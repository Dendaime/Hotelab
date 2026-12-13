// ============================================================================
// Hotelab · Supabase Edge Function: vesta-mwr-proxy
// Proxy server-side para Vesta MWR (Maimará Wine Resort)
// Backend destino: https://backend-745864507929.us-central1.run.app/api
// ============================================================================

const VESTA_MWR_BASE = "https://backend-745864507929.us-central1.run.app/api";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const ALLOWED_PREFIXES = [
  "/auth",
  "/insumos",
  "/preelaborados",
  "/planillas-recepciones",
  "/planilla-recepcion",
  "/producciones",
  "/stocks",
  "/movimientos-caja",
];

function extractCookies(res: Response): string {
  const hdrs = res.headers as Headers & { getSetCookie?: () => string[] };
  let rawList: string[] = [];
  if (typeof hdrs.getSetCookie === "function") {
    rawList = hdrs.getSetCookie();
  } else {
    const single = res.headers.get("set-cookie");
    if (single) rawList = single.split(/,(?=\s*[A-Za-z0-9_\-]+=)/);
  }
  const pairs: string[] = [];
  for (const c of rawList) {
    const first = String(c || "").split(";")[0].trim();
    if (first && first.includes("=")) pairs.push(first);
  }
  return pairs.join("; ");
}

function mergeCookies(oldCookie: string, newCookie: string): string {
  const map = new Map<string, string>();
  for (const src of [oldCookie, newCookie]) {
    for (const part of String(src || "").split(";")) {
      const idx = part.indexOf("=");
      if (idx > 0) {
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        if (k) map.set(k, v);
      }
    }
  }
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResp({ ok: false, error: "Method not allowed" }, 405);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || "");

    if (action === "login") {
      const login = String(body?.payload?.login || "").trim();
      const password = String(body?.payload?.password || "");
      if (!login || !password) {
        return jsonResp({ ok: false, error: "Faltan credenciales (login y password)" }, 400);
      }
      const res = await fetch(`${VESTA_MWR_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ login, password }),
      });
      const json = await res.json().catch(() => ({}));
      const cookie = extractCookies(res);
      if (!res.ok) {
        return jsonResp(
          { ok: false, status: res.status, error: json?.message || json?.error || `Error HTTP ${res.status}` },
          res.status,
        );
      }
      const d = json?.data || json;
      return jsonResp({
        ok: true,
        cookie,
        accessToken: d?.accessToken || d?.token || "",
        refreshToken: d?.refreshToken || "",
        user: d?.user || { login },
        data: d,
      });
    }

    if (action === "refresh") {
      const oldCookie = String(body?.cookie || "");
      const res = await fetch(`${VESTA_MWR_BASE}/auth/refresh`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(oldCookie ? { Cookie: oldCookie } : {}),
        },
        body: JSON.stringify(body?.refreshToken ? { refreshToken: body.refreshToken } : {}),
      });
      const json = await res.json().catch(() => ({}));
      const newCookie = mergeCookies(oldCookie, extractCookies(res));
      if (!res.ok) {
        return jsonResp({ ok: false, status: res.status, error: json?.message || `Error HTTP ${res.status}` }, res.status);
      }
      const d = json?.data || json;
      return jsonResp({
        ok: true,
        cookie: newCookie,
        accessToken: d?.accessToken || d?.token || "",
        refreshToken: d?.refreshToken || "",
        data: d,
      });
    }

    if (action === "proxy") {
      const path = String(body?.path || "");
      if (!path.startsWith("/") || !ALLOWED_PREFIXES.some((p) => path.startsWith(p))) {
        return jsonResp({ ok: false, error: "Ruta no permitida" }, 400);
      }
      const method = String(body?.method || "GET").toUpperCase();
      const oldCookie = String(body?.cookie || "");
      const accessToken = String(body?.accessToken || "");
      const headers: Record<string, string> = { Accept: "application/json" };
      if (oldCookie) headers["Cookie"] = oldCookie;
      if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;
      if (body?.payload && method !== "GET") headers["Content-Type"] = "application/json";

      const res = await fetch(`${VESTA_MWR_BASE}${path}`, {
        method,
        headers,
        ...(body?.payload && method !== "GET" ? { body: JSON.stringify(body.payload) } : {}),
      });
      const mergedCookie = mergeCookies(oldCookie, extractCookies(res));
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("application/json")) {
        const json = await res.json().catch(() => ({}));
        return jsonResp({ ok: res.ok, status: res.status, cookie: mergedCookie, data: json }, res.ok ? 200 : res.status);
      }
      const text = await res.text().catch(() => "");
      return jsonResp({ ok: res.ok, status: res.status, cookie: mergedCookie, text }, res.ok ? 200 : res.status);
    }

    return jsonResp({ ok: false, error: "Acción inválida" }, 400);
  } catch (e) {
    return jsonResp({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
