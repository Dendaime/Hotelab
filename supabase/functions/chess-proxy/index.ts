// Supabase Edge Function: chess-proxy
// Proxy HTTP -> HTTPS para Chess ERP (Nextbyn) de SURIA S.A. (:8090) y BADIE S.A. (:8089)
// Permite login vía Spring Security (j_spring_security_check) y consulta de comprobantes.

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const COMPANY_BASE_URLS: Record<string, string> = {
  suria: 'http://grupomanzur.ddns.net:8090',
  badie: 'http://grupomanzur.ddns.net:8089',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

function getBaseUrl(company?: string): string {
  const key = String(company || 'suria').trim().toLowerCase();
  return COMPANY_BASE_URLS[key] || COMPANY_BASE_URLS.suria;
}

function mergeSetCookies(existing: string, res: Response): string {
  const map = new Map<string, string>();
  if (existing) {
    existing.split(';').forEach((part) => {
      const idx = part.indexOf('=');
      if (idx > 0) {
        const name = part.slice(0, idx).trim();
        const val = part.slice(idx + 1).trim();
        if (name) map.set(name, val);
      }
    });
  }
  const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const rawList: string[] = typeof getSetCookie === 'function'
    ? getSetCookie.call(res.headers)
    : (() => {
        const single = res.headers.get('set-cookie');
        return single ? [single] : [];
      })();

  rawList.forEach((raw) => {
    const firstPart = raw.split(';')[0] || '';
    const idx = firstPart.indexOf('=');
    if (idx > 0) {
      const name = firstPart.slice(0, idx).trim();
      const val = firstPart.slice(idx + 1).trim();
      if (name) map.set(name, val);
    }
  });

  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

function parsePackFactor(descrip: string): number {
  const s = String(descrip || '').toUpperCase();
  // Ej: "AQUARIUS MANZANA 500*6 PET", "COCA COLA 350 X 24 VIDRIO", "BENEDICTINO C/GAS 500*15 VR"
  const m = s.match(/(?:\*|X)\s*(\d{1,3})(?!\d)/);
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n >= 1 && n <= 200) return n;
  }
  return 1;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Método no permitido' }, 405);
  }

  try {
    const body = await req.json();
    const action = String(body?.action || '').trim();
    const company = String(body?.company || 'suria').trim().toLowerCase();
    const baseUrl = getBaseUrl(company);

    if (action === 'login') {
      const username = String(body?.username || '').trim();
      const password = String(body?.password || '');
      if (!username || !password) {
        return jsonResponse({ ok: false, error: 'Faltan usuario o contraseña.' }, 400);
      }

      const form = new URLSearchParams();
      form.set('j_username', username);
      form.set('j_password', password);

      const loginRes = await fetch(`${baseUrl}/static/auth/j_spring_security_check`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Accept': 'application/json, text/plain, */*',
          'Referer': `${baseUrl}/`,
        },
        body: form.toString(),
        redirect: 'manual',
      });

      const cookie = mergeSetCookies('', loginRes);
      if (!cookie) {
        return jsonResponse({ ok: false, error: 'Chess no devolvió cookie de sesión. Verificá credenciales.' }, 401);
      }

      const sessRes = await fetch(`${baseUrl}/web/api/sesion/getSessionInfo`, {
        method: 'GET',
        headers: {
          'Accept': 'application/json, text/plain, */*',
          'Cookie': cookie,
          'Referer': `${baseUrl}/`,
        },
      });

      if (!sessRes.ok) {
        return jsonResponse({ ok: false, error: `Credenciales inválidas o sesión rechazada (HTTP ${sessRes.status}).` }, 401);
      }

      const finalCookie = mergeSetCookies(cookie, sessRes);
      let session: unknown = null;
      try {
        session = await sessRes.json();
      } catch {}

      return jsonResponse({
        ok: true,
        company,
        baseUrl,
        cookie: finalCookie,
        session,
      });
    }

    if (action === 'session_check') {
      const cookie = String(body?.cookie || '').trim();
      if (!cookie) return jsonResponse({ ok: false, error: 'Sin cookie de sesión.' }, 401);

      const sessRes = await fetch(`${baseUrl}/web/api/sesion/getSessionInfo`, {
        method: 'GET',
        headers: {
          'Accept': 'application/json, text/plain, */*',
          'Cookie': cookie,
          'Referer': `${baseUrl}/`,
        },
      });

      if (!sessRes.ok) {
        return jsonResponse({ ok: false, error: `Sesión vencida (HTTP ${sessRes.status}).` }, 401);
      }
      const session = await sessRes.json().catch(() => null);
      return jsonResponse({ ok: true, company, session });
    }

    if (action === 'consultar_comprobante') {
      const cookie = String(body?.cookie || '').trim();
      if (!cookie) return jsonResponse({ ok: false, error: 'Iniciá sesión en Chess primero.' }, 401);

      const piEmp = Number(body?.piEmp ?? 1);
      const pcIddocu = String(body?.pcIddocu || 'FCVTA').trim().toUpperCase();
      const pcLetra = String(body?.pcLetra || 'A').trim().toUpperCase();
      const piSerie = Number(body?.piSerie || 0);
      const piNrodoc = Number(body?.piNrodoc || 0);

      if (!piSerie || !piNrodoc) {
        return jsonResponse({ ok: false, error: 'Faltan serie (punto de venta) o número de comprobante.' }, 400);
      }

      const qs = new URLSearchParams({
        piEmp: String(piEmp),
        pcIddocu,
        pcLetra,
        piSerie: String(piSerie),
        piNrodoc: String(piNrodoc),
      });

      const res = await fetch(`${baseUrl}/web/api/comprobante/consultarComprobante?${qs.toString()}`, {
        method: 'GET',
        headers: {
          'Accept': 'application/json, text/plain, */*',
          'Cookie': cookie,
          'Referer': `${baseUrl}/`,
        },
      });

      if (res.status === 401 || res.status === 403) {
        return jsonResponse({ ok: false, authExpired: true, error: 'La sesión de Chess expiró. Volvé a iniciar sesión.' }, 401);
      }
      if (!res.ok) {
        return jsonResponse({ ok: false, error: `Chess respondió HTTP ${res.status}.` }, res.status);
      }

      const data = await res.json();
      const rawLines = Array.isArray(data?.dsTmpmascara?.tmpLineas) ? data.dsTmpmascara.tmpLineas : [];
      const enrichedLines = rawLines.map((ln: Record<string, unknown>) => {
        const cant = Number(ln?.cant || 0);
        const resto = Number(ln?.resto || 0);
        const factor = parsePackFactor(String(ln?.descrip || ''));
        return {
          ...ln,
          _packFactor: factor,
          _unidadesEstimadas: (cant * factor) + resto,
        };
      });

      return jsonResponse({
        ok: true,
        company,
        cabecera: data?.dsTmpmascara?.tmpMascara?.[0] || null,
        lineas: enrichedLines,
        estado: Array.isArray(data?.eEstadoCbt) ? data.eEstadoCbt[0] || null : null,
        raw: data,
      });
    }

    return jsonResponse({ ok: false, error: `Acción no reconocida: ${action}` }, 400);
  } catch (err) {
    return jsonResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
