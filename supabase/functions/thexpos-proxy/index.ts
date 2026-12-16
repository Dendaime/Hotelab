// ============================================================================
// Hotelab · Supabase Edge Function: thexpos-proxy
// Proxy server-side para TOTVS Hotelaria POS (ThexPOS + Metabase embed)
// ============================================================================

const THEXPOS_API_BASE = "https://api.thexpos.net/masterpiece/api";
const METABASE_EMBED_BASE = "https://metabase.thexpdv.com/api/embed/card";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" },
  });
}

function extractJwt(raw: unknown, depth = 0): string {
  if (!raw || depth > 6) return "";
  if (typeof raw === "string") {
    const clean = raw.trim().replace(/^"|"$/g, "");
    const m = clean.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
    return m ? m[0] : "";
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const found = extractJwt(item, depth + 1);
      if (found) return found;
    }
    return "";
  }
  if (typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    for (const v of Object.values(o)) {
      const found = extractJwt(v, depth + 1);
      if (found) return found;
    }
  }
  return "";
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
      const login = String(body?.login || body?.payload?.login || "").trim();
      const password = String(body?.password || body?.payload?.password || "");
      const culture = String(body?.culture || "es-AR");
      if (!login || !password) {
        return jsonResp({ ok: false, error: "Faltan credenciales (login y password)" }, 400);
      }

      const res = await fetch(`${THEXPOS_API_BASE}/user/login?culture=${encodeURIComponent(culture)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ login, password, keepAlive: true }),
      });

      const ct = res.headers.get("content-type") || "";
      const parsed = ct.includes("application/json")
        ? await res.json().catch(() => ({}))
        : await res.text().catch(() => "");

      if (!res.ok) {
        const errMsg = typeof parsed === "object" && parsed
          ? (parsed as Record<string, unknown>).message || (parsed as Record<string, unknown>).error || `Error HTTP ${res.status}`
          : String(parsed || `Error HTTP ${res.status}`);
        return jsonResp({ ok: false, status: res.status, error: String(errMsg) }, res.status);
      }

      let token = extractJwt(parsed);
      if (!token) {
        for (const h of ["authorization", "x-access-token", "x-token", "token", "set-cookie"]) {
          const hv = res.headers.get(h);
          if (hv) {
            token = extractJwt(hv);
            if (token) break;
          }
        }
      }
      if (!token) {
        const keys = typeof parsed === "object" && parsed ? Object.keys(parsed as Record<string, unknown>).join(", ") : typeof parsed;
        return jsonResp({ ok: false, error: `Login exitoso (HTTP ${res.status}) pero no se halló JWT. Claves: [${keys}]` }, 502);
      }

      return jsonResp({
        ok: true,
        token,
        user: { login },
      });
    }

    if (action === "report") {
      const token = String(body?.token || "").trim();
      const reportId = String(body?.reportId || "848dab5b-55d9-4b5b-bc0b-5fea6acc5b62").trim();
      const questionId = String(body?.questionId || "265").trim();
      const startDate = String(body?.startDate || "").trim();
      const endDate = String(body?.endDate || "").trim();
      const culture = String(body?.culture || "es-AR").trim();

      if (!token) return jsonResp({ ok: false, error: "Falta token de sesión TOTVS / ThexPOS." }, 401);
      if (!startDate || !endDate) return jsonResp({ ok: false, error: "Faltan fechas startDate y endDate." }, 400);

      // Paso 1: pedir embed token a ThexPOS
      const qs = new URLSearchParams({
        id: reportId,
        questionId,
        startDate,
        endDate,
        culture,
      });
      const tokRes = await fetch(`${THEXPOS_API_BASE}/reports/token?${qs.toString()}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json, text/plain, */*",
        },
      });

      if (tokRes.status === 401 || tokRes.status === 403) {
        return jsonResp({ ok: false, status: tokRes.status, error: "Sesión de TOTVS / ThexPOS expirada." }, 401);
      }
      const tokText = await tokRes.text().catch(() => "");
      if (!tokRes.ok) {
        return jsonResp({ ok: false, status: tokRes.status, error: tokText || `Error HTTP ${tokRes.status}` }, tokRes.status);
      }

      let embedToken = "";
      try {
        embedToken = extractJwt(JSON.parse(tokText));
      } catch {
        embedToken = extractJwt(tokText);
      }
      if (!embedToken) {
        return jsonResp({ ok: false, error: "No se pudo obtener el token de Metabase desde ThexPOS." }, 502);
      }

      // Paso 2: consultar los datos JSON en Metabase embebido
      const mbUrl = `${METABASE_EMBED_BASE}/${embedToken}/query?parameters=%7B%7D`;
      let mbJson: Record<string, unknown> = {};
      let lastStatus = 200;

      for (let attempt = 0; attempt < 4; attempt++) {
        const mbRes = await fetch(mbUrl, {
          method: "GET",
          headers: { Accept: "application/json" },
        });
        lastStatus = mbRes.status;
        mbJson = await mbRes.json().catch(() => ({}));
        if (mbRes.ok && mbJson?.data && Array.isArray((mbJson.data as Record<string, unknown>).rows)) {
          break;
        }
        if (mbRes.status === 202 && attempt < 3) {
          await new Promise((r) => setTimeout(r, 900));
          continue;
        }
        if (!mbRes.ok) {
          return jsonResp({ ok: false, status: mbRes.status, error: String(mbJson?.message || `Error Metabase HTTP ${mbRes.status}`) }, mbRes.status);
        }
      }

      const data = (mbJson?.data || {}) as Record<string, unknown>;
      const cols = Array.isArray(data.cols)
        ? (data.cols as Array<Record<string, unknown>>).map((c) => String(c.display_name || c.name || ""))
        : [];
      const rows = Array.isArray(data.rows) ? data.rows : [];

      return jsonResp({
        ok: true,
        status: lastStatus,
        cols,
        rows,
      });
    }

    return jsonResp({ ok: false, error: "Acción inválida" }, 400);
  } catch (e) {
    return jsonResp({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
