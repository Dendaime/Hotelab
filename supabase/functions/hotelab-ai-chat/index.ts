// ============================================================================
// Hotelab · Supabase Edge Function: hotelab-ai-chat
// Proxy seguro a Google Gemini (Function Calling) para el Asistente IA.
// Requiere secret: GEMINI_API_KEY (opcional: GEMINI_MODEL, default gemini-2.5-flash)
// ============================================================================

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const TOOL_DECLARATIONS = [
  {
    name: "consultar_movimientos_insumos_vesta",
    description:
      "Consulta movimientos de insumos (auditoría de stock, ingresos por recepción y consumos en producción) en Vesta para HMS, MWR o AMBAS unidades en un rango de fechas o últimos N días.",
    parameters: {
      type: "OBJECT",
      properties: {
        unidad: {
          type: "STRING",
          description: "Unidad de negocio: 'HMS', 'MWR' o 'AMBAS'. Por defecto 'AMBAS' (o la unidad activa).",
        },
        dias: {
          type: "NUMBER",
          description: "Cantidad de días hacia atrás desde hoy (ej. 2 para últimos 2 días, 7 para última semana). Opcional si se indican desde/hasta.",
        },
        desde: {
          type: "STRING",
          description: "Fecha inicio YYYY-MM-DD (opcional).",
        },
        hasta: {
          type: "STRING",
          description: "Fecha fin YYYY-MM-DD (opcional).",
        },
        busqueda: {
          type: "STRING",
          description: "Filtro opcional por nombre, código de insumo, motivo o usuario.",
        },
      },
    },
  },
  {
    name: "consultar_planillas_recepcion",
    description:
      "Consulta planillas de recepción de mercadería en Vesta (HMS, MWR o AMBAS), incluyendo artículos recibidos, diferencias entre cantidad facturada y real, proveedor, comprobante y estado de auditoría.",
    parameters: {
      type: "OBJECT",
      properties: {
        unidad: { type: "STRING", description: "'HMS', 'MWR' o 'AMBAS'." },
        dias: { type: "NUMBER", description: "Últimos N días desde hoy (opcional)." },
        desde: { type: "STRING", description: "Fecha inicio YYYY-MM-DD (opcional)." },
        hasta: { type: "STRING", description: "Fecha fin YYYY-MM-DD (opcional)." },
        solo_sin_auditar: { type: "BOOLEAN", description: "Si es true, devuelve solo planillas sin categorizar/auditar." },
        proveedor: { type: "STRING", description: "Filtro opcional por nombre de proveedor." },
        insumo: { type: "STRING", description: "Filtro opcional por nombre de insumo contenido en la planilla." },
        incluir_detalle_items: { type: "BOOLEAN", description: "Si es true, devuelve una fila por cada artículo recibido con su código de Vesta (cruzado con el maestro de insumos y pre-elaborados) y todos los datos del movimiento." },
        solo_sin_codigo: { type: "BOOLEAN", description: "Si es true, devuelve únicamente los artículos que no tienen código ('SIN CODIGO') en el maestro de Vesta, con todas las columnas que identifican el movimiento." },
      },
    },
  },
  {
    name: "consultar_movimientos_preelaborados",
    description:
      "Consulta movimientos de stock de pre-elaborados y producciones en Vesta (HMS, MWR o AMBAS) en un rango de fechas o últimos N días.",
    parameters: {
      type: "OBJECT",
      properties: {
        unidad: { type: "STRING", description: "'HMS', 'MWR' o 'AMBAS'." },
        dias: { type: "NUMBER", description: "Últimos N días desde hoy (opcional)." },
        desde: { type: "STRING", description: "Fecha inicio YYYY-MM-DD (opcional)." },
        hasta: { type: "STRING", description: "Fecha fin YYYY-MM-DD (opcional)." },
        busqueda: { type: "STRING", description: "Filtro opcional por nombre/código de pre-elaborado o responsable." },
        solo_sin_auditar: { type: "BOOLEAN", description: "Si es true, filtra solo registros sin categorizar." },
      },
    },
  },
  {
    name: "consultar_stock_vesta_ip",
    description:
      "Consulta el stock actual en vivo de Insumos, mercadería y pre-elaborados (I/M/P) en Vesta (HMS, MWR o AMBAS).",
    parameters: {
      type: "OBJECT",
      properties: {
        unidad: { type: "STRING", description: "'HMS', 'MWR' o 'AMBAS'." },
        tipo: { type: "STRING", description: "'todos', 'insumo' o 'preelaborado'." },
        busqueda: { type: "STRING", description: "Filtro opcional por código, nombre, familia o grupo." },
        solo_con_stock: { type: "BOOLEAN", description: "Si es true, excluye artículos con stock 0." },
      },
    },
  },
  {
    name: "consultar_bejerman_bsu",
    description:
      "Consulta Bienes de Uso (BSU) en Bejerman: puede traer el stock oficial actual (modo='stock') o el historial de movimientos (modo='movimientos'), filtrando por depósito (HPB=HMS, CMB=CM, HMB=MWR), fechas o artículo.",
    parameters: {
      type: "OBJECT",
      properties: {
        modo: { type: "STRING", description: "'movimientos' o 'stock'." },
        deposito: { type: "STRING", description: "Código de depósito Bejerman opcional (ej. HPB, CMB, HMB)." },
        dias: { type: "NUMBER", description: "Últimos N días (solo modo='movimientos')." },
        desde: { type: "STRING", description: "Fecha inicio YYYY-MM-DD." },
        hasta: { type: "STRING", description: "Fecha fin YYYY-MM-DD." },
        busqueda: { type: "STRING", description: "Filtro opcional por código o descripción del bien de uso." },
      },
      required: ["modo"],
    },
  },
  {
    name: "consultar_compras_gastos_adm",
    description:
      "Consulta comprobantes de Compras y Gastos Administrativos (ACGM y Solicitudes de pago), incluyendo montos facturados vs a pagar, estado de auditoría, proveedor, empresa, resumen y el detalle ítem por ítem de Conceptos facturados (concepto, cantidad y unidad de medida).",
    parameters: {
      type: "OBJECT",
      properties: {
        tipo: { type: "STRING", description: "'ambas', 'acgm' o 'solicitud'." },
        dias: { type: "NUMBER", description: "Últimos N días desde hoy (opcional)." },
        desde: { type: "STRING", description: "Fecha inicio YYYY-MM-DD (opcional)." },
        hasta: { type: "STRING", description: "Fecha fin YYYY-MM-DD (opcional)." },
        solo_sin_auditar: { type: "BOOLEAN", description: "Si es true, filtra solo comprobantes sin categorizar." },
        proveedor: { type: "STRING", description: "Filtro opcional por razón social/proveedor." },
        empresa: { type: "STRING", description: "Filtro opcional por empresa." },
        nro_factura: { type: "STRING", description: "Filtro opcional por número de factura o comprobante (ej. 'A-00003-00000660' o '00000660')." },
        busqueda: { type: "STRING", description: "Filtro opcional de texto libre por N° de factura, proveedor, empresa, rubro, resumen o cualquier concepto/ítem facturado (ej. 'aceite', 'sillas', 'harina')." },
        monto_minimo: { type: "NUMBER", description: "Monto mínimo opcional." },
      },
    },
  },
  {
    name: "consultar_planificacion_tareas",
    description:
      "Consulta tareas de Planificación / Matriz de Eisenhower (cuadrantes C1 Hacer ya, C2 Planificar, C3 Delegar, C4 Postergar), vencimientos y progreso.",
    parameters: {
      type: "OBJECT",
      properties: {
        estado: { type: "STRING", description: "'todas', 'activas', 'vencidas' o 'completadas'." },
        cuadrante: { type: "STRING", description: "'todos', 'q1', 'q2', 'q3' o 'q4'." },
        busqueda: { type: "STRING", description: "Filtro opcional por título o notas." },
      },
    },
  },
  {
    name: "consultar_recuentos_y_prealtas",
    description:
      "Consulta recuentos físicos (BSU, Decomiso de Bienes de Uso, Insumos, mercadería y pre-elaborados (I/M/P)), permite traer el detalle completo de artículos/ítems contados de un recuento (filtrable por categoría o búsqueda, ej. cristalería del último decomiso de BSU) y también las pre-altas pendientes.",
    parameters: {
      type: "OBJECT",
      properties: {
        estado_recuento: { type: "STRING", description: "'todos', 'abierto' o 'cerrado'." },
        tipo_recuento: {
          type: "STRING",
          description: "'todos', 'bienes_uso', 'decomiso_bienes_uso' o 'insumos_preelaborados'.",
        },
        unidad: { type: "STRING", description: "Unidad de negocio opcional: 'HMS', 'MWR' o 'CM'." },
        recuento_nombre: { type: "STRING", description: "Filtro opcional por nombre de recuento." },
        incluir_detalle_items: {
          type: "BOOLEAN",
          description: "Si es true, trae la tabla detallada de artículos (código, descripción, categoría, cantidad) del recuento coincidente más reciente.",
        },
        categoria: {
          type: "STRING",
          description: "Filtro opcional por categoría de artículo dentro del detalle del recuento (ej. 'cristalería', 'vajilla', 'blanquería').",
        },
        busqueda: {
          type: "STRING",
          description: "Filtro opcional por código o descripción de artículo dentro del recuento.",
        },
        incluir_prealtas: { type: "BOOLEAN", description: "Si es true, incluye resumen de pre-altas pendientes." },
      },
    },
  },
  {
    name: "consultar_cortesias",
    description:
      "Consulta el módulo Controles Hotelería → Control de cortesías (Consumo Interno de TOTVS Hotelaria POS para HMS y MWR), con sus clasificaciones de auditoría (usuario, área, sector, etiqueta, firma, observación, fotos) e ítems. Usar SIEMPRE para cualquier pregunta sobre cortesías, consumos internos, desayunos de cortesía, gastos de cortesías por usuario/área/sector o comprobantes de cortesías.",
    parameters: {
      type: "OBJECT",
      properties: {
        hotel: { type: "STRING", description: "'ambos', 'HMS' (Manantial del Silencio) o 'MWR' (Maimará Wine Resort). Default 'ambos'." },
        dias: { type: "NUMBER", description: "Últimos N días desde hoy (opcional)." },
        desde: { type: "STRING", description: "Fecha inicio YYYY-MM-DD (opcional; si se omite usa mes actual)." },
        hasta: { type: "STRING", description: "Fecha fin YYYY-MM-DD (opcional; si se omite usa hoy)." },
        excluir_desayunos: { type: "BOOLEAN", description: "Si es true, descuenta/excluye las cortesías de desayunos." },
        usuario: { type: "STRING", description: "Filtro opcional por usuario/beneficiario." },
        area: { type: "STRING", description: "Filtro opcional por área." },
        sector: { type: "STRING", description: "Filtro opcional por sector (ej. Dirección, Gerencia, Eventos, Desayuno)." },
        etiqueta: { type: "STRING", description: "Filtro opcional por etiqueta de auditoría (ej. Controlado OK, Sin comprobante, Sin firma)." },
        busqueda: { type: "STRING", description: "Filtro opcional de texto libre por comprobante, ítem, usuario, área, sector u observación." },
      },
    },
  },
];

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" },
  });
}

async function verifySupabaseUser(req: Request): Promise<{ ok: boolean; email?: string; error?: string }> {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization") || "";
  if (!authHeader.toLowerCase().startsWith("bearer ")) {
    return { ok: false, error: "Sesión no autorizada. Iniciá sesión como editor en Hotelab." };
  }
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || req.headers.get("apikey") || "";
  if (!supabaseUrl || !supabaseAnonKey) {
    return { ok: true };
  }
  try {
    const res = await fetch(`${supabaseUrl.replace(/\/$/, "")}/auth/v1/user`, {
      headers: {
        Authorization: authHeader,
        apikey: supabaseAnonKey,
      },
    });
    if (!res.ok) {
      return { ok: false, error: "Token de sesión inválido o vencido. Volvé a iniciar sesión." };
    }
    const user = await res.json().catch(() => ({}));
    if (!user?.id) {
      return { ok: false, error: "No se pudo verificar el usuario autenticado." };
    }
    return { ok: true, email: user.email || "" };
  } catch (e) {
    return { ok: false, error: `Error validando sesión: ${String((e as Error)?.message || e)}` };
  }
}

function buildSystemInstruction(ctx: Record<string, unknown>): string {
  const todayAr = String(ctx?.todayAr || new Date().toISOString().slice(0, 10));
  const activeUnit = String(ctx?.activeVestaUnit || "HMS");
  const connected = (ctx?.connections && typeof ctx.connections === "object")
    ? JSON.stringify(ctx.connections)
    : "{}";

  return [
    "Sos el Asistente IA integrado en Hotelab (sistema de auditorías operativas hoteleras en Argentina).",
    "Respondés siempre en español rioplatense claro, profesional y directo (sin emojis excesivos; priorizá claridad y tablas limpias).",
    `Fecha actual en Argentina: ${todayAr}. Unidad Vesta activa por defecto: ${activeUnit}.`,
    `Estado de conexiones activas en el navegador del usuario: ${connected}.`,
    "Equivalencias de depósitos Bejerman: HMS -> HPB, CM -> CMB, MWR -> HMB.",
    "REGLAS IMPORTANTES:",
    "1. Antes de responder sobre stock, movimientos, planillas, compras, tareas o recuentos, SIEMPRE llamá a las herramientas correspondientes para obtener datos reales.",
    "2. Si el usuario no especifica unidad (HMS o MWR) y pregunta por Vesta, consultá AMBAS si están conectadas, o la que esté conectada.",
    "3. Nunca inventes cifras, fechas ni nombres de artículos. Si una herramienta devuelve error o una conexión está desconectada, indicalo con claridad y sugerí reconectarla en el menú Conexiones.",
    "4. Cuando presentes un detalle de movimientos, stock, planillas o compras, estructurá la respuesta con:",
    "   - Un resumen breve con totales clave (cantidad de registros, unidades/montos, alertas o hallazgos).",
    "   - Una tabla Markdown limpia y legible (si hay más de 25 registros, mostrá los más relevantes/recientes e indicá que el usuario puede descargar el detalle completo con el botón 'Exportar a Excel').",
    "5. Formateá fechas como DD/MM/YYYY y números al estilo argentino cuando corresponda.",
  ].join("\n");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResp({ ok: false, error: "Method not allowed" }, 405);
  }

  try {
    const auth = await verifySupabaseUser(req);
    if (!auth.ok) {
      return jsonResp({ ok: false, error: auth.error }, 401);
    }

    const geminiKey = Deno.env.get("GEMINI_API_KEY") || "";
    const geminiModel = Deno.env.get("GEMINI_MODEL") || "gemini-3.5-flash-lite";
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || "chat");

    if (action === "health") {
      return jsonResp({
        ok: Boolean(geminiKey),
        configured: Boolean(geminiKey),
        model: geminiModel,
        user: auth.email || "",
        error: geminiKey ? undefined : "Falta configurar el secret GEMINI_API_KEY en Supabase Edge Functions.",
      });
    }

    if (!geminiKey) {
      return jsonResp(
        {
          ok: false,
          code: "MISSING_API_KEY",
          error:
            "Falta configurar el secret GEMINI_API_KEY en tu proyecto de Supabase (Edge Functions → Secrets).",
        },
        500,
      );
    }

    const endpoint =
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(geminiKey)}`;

    const fetchFileAsInlinePart = async (
      fileUrl: string,
    ): Promise<{ inline_data: { mime_type: string; data: string } } | null> => {
      const cleanUrl = String(fileUrl || "").trim();
      if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) return null;
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 22000);
        const fileRes = await fetch(cleanUrl, { signal: ctrl.signal });
        clearTimeout(timer);
        if (!fileRes.ok) return null;
        const rawCt = (fileRes.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        let mime = rawCt;
        if (!mime || mime === "application/octet-stream" || mime === "binary/octet-stream") {
          const lowerUrl = cleanUrl.split("?")[0].toLowerCase();
          if (lowerUrl.endsWith(".pdf")) mime = "application/pdf";
          else if (lowerUrl.endsWith(".png")) mime = "image/png";
          else if (lowerUrl.endsWith(".webp")) mime = "image/webp";
          else if (lowerUrl.endsWith(".jpg") || lowerUrl.endsWith(".jpeg")) mime = "image/jpeg";
        }
        const allowedMimes = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
        if (!allowedMimes.has(mime)) return null;
        const ab = await fileRes.arrayBuffer();
        if (ab.byteLength <= 0 || ab.byteLength > 12 * 1024 * 1024) return null;
        const bytes = new Uint8Array(ab);
        let binary = "";
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
        }
        return { inline_data: { mime_type: mime, data: btoa(binary) } };
      } catch {
        return null;
      }
    };

    if (action === "summarize_invoice") {
      const inv = (body?.invoice && typeof body.invoice === "object")
        ? (body.invoice as Record<string, unknown>)
        : {};
      const url = String(inv.url || "").trim();
      const proveedor = String(inv.proveedor || "").trim();
      const rubro = String(inv.rubro || "").trim();
      const empresa = String(inv.empresa || "").trim();
      const observacion = String(inv.observacion || "").trim();
      const nroFactura = String(inv.nro_factura || "").trim();
      const extractConcepts = Boolean(inv.extract_concepts);

      const inlinePart = await fetchFileAsInlinePart(url);

      if (extractConcepts) {
        const promptLines = [
          "Sos un auditor operativo y contable hotelero en Argentina.",
          "Analizá el comprobante adjunto (si fue provisto) y los metadatos para devolver DOS cosas en JSON:",
          "A) 'summary': un resumen muy breve de qué se compró o qué gasto corresponde.",
          "B) 'conceptos': la lista ítem por ítem de CADA producto o servicio facturado, con su cantidad facturada y unidad de medida.",
          "",
          "REGLAS PARA 'summary':",
          "1. Nombrá los productos o servicios principales en forma concreta y clara (ej.: 'Mesas y sillas', 'Platos, tazas y cubiertos', 'Aceites de oliva y girasol', 'Servicio de fumigación').",
          "2. NO agrupes en categorías genéricas si son pocos ítems.",
          "3. SOLO agrupá en una categoría general cuando el detalle tenga demasiados ítems distintos (ej.: 'Insumos de limpieza varios', 'Frutas y verduras varias').",
          "4. Una sola línea, máximo 70 caracteres, mayúscula inicial, sin punto final ni comillas. Si no hay información suficiente, 'Sin detalle'.",
          "",
          "REGLAS PARA 'conceptos':",
          "1. Extraé CADA línea de producto o servicio facturado en el comprobante (ignorá subtotales, IVA, impuestos, percepciones, retenciones, descuentos globales, intereses o totales).",
          "2. Para cada línea devolvé: {\"concepto\": string, \"cantidad\": number|null, \"unidad\": string}.",
          "3. En 'concepto': descripción fiel y limpia del ítem facturado (sin códigos internos irrelevantes si entorpecen la lectura, pero conservando tamaño/presentación ej. 'Aceite de oliva virgen extra bidón 5L').",
          "4. En 'cantidad': número decimal/entero facturado (ej. 2, 10, 0.5). Si es un servicio o abono sin cantidad explícita, poné 1. Si no figura cantidad ni se puede inferir, poné null.",
          "5. En 'unidad': unidad de medida corta normalizada (ej. 'un', 'kg', 'lt', 'gr', 'ml', 'caja', 'pack', 'bulto', 'bolsa', 'bidon', 'm', 'hs', 'mes', 'serv'). Si no figura, devolvé ''.",
          "6. Si no hay archivo adjunto o no se distinguen líneas de ítems, devolvé [].",
          "",
          "Metadatos del comprobante:",
          `- Empresa: ${empresa || "N/D"}`,
          `- Proveedor: ${proveedor || "N/D"}`,
          `- Rubro: ${rubro || "N/D"}`,
          `- N° Comprobante: ${nroFactura || "N/D"}`,
          `- Observación: ${observacion || "N/D"}`,
          "",
          'Respondé EXCLUSIVAMENTE un objeto JSON válido con esta estructura exacta: {"summary": "...", "conceptos": [{"concepto": "...", "cantidad": 1, "unidad": "un"}]}',
        ];

        const userParts: unknown[] = [];
        if (inlinePart) userParts.push(inlinePart);
        userParts.push({ text: promptLines.join("\n") });

        const gemRes = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: userParts }],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 2048,
              responseMimeType: "application/json",
            },
          }),
        });

        const gemJson = await gemRes.json().catch(() => ({}));
        if (!gemRes.ok) {
          const errMsg = gemJson?.error?.message || `Error Gemini HTTP ${gemRes.status}`;
          return jsonResp(
            { ok: false, status: gemRes.status, error: errMsg },
            gemRes.status >= 400 && gemRes.status < 600 ? gemRes.status : 500,
          );
        }

        const rawText = (gemJson?.candidates?.[0]?.content?.parts || [])
          .filter((p: Record<string, unknown>) => typeof p?.text === "string")
          .map((p: Record<string, unknown>) => String(p.text))
          .join("\n")
          .trim();

        let parsed: Record<string, unknown> = {};
        try {
          const cleaned = rawText
            .replace(/^```(?:json)?\s*/i, "")
            .replace(/\s*```$/i, "")
            .trim();
          parsed = JSON.parse(cleaned);
        } catch {
          const m = rawText.match(/\{[\s\S]*\}/);
          if (m) {
            try {
              parsed = JSON.parse(m[0]);
            } catch {
              parsed = {};
            }
          }
        }

        let summary = String(parsed?.summary || "")
          .replace(/[\r\n]+/g, " ")
          .replace(/^\s*(resumen|detalle|concepto)\s*:\s*/i, "")
          .replace(/^["'«»“”`]+|["'«»“”`]+$/g, "")
          .replace(/\.\s*$/, "")
          .replace(/\s+/g, " ")
          .trim();
        if (summary.length > 90) summary = summary.slice(0, 87).trim() + "…";
        if (!summary) summary = "Sin detalle";

        const rawConceptos = Array.isArray(parsed?.conceptos) ? parsed.conceptos : [];
        const conceptos = rawConceptos
          .map((c: Record<string, unknown>) => {
            const concepto = String(c?.concepto || c?.descripcion || c?.item || "")
              .replace(/[\r\n]+/g, " ")
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 160);
            if (!concepto) return null;
            const rawQty = c?.cantidad;
            let cantidad: number | null = null;
            if (rawQty != null && rawQty !== "") {
              const n = Number(String(rawQty).replace(",", "."));
              if (Number.isFinite(n)) cantidad = Math.round(n * 10000) / 10000;
            }
            const unidad = String(c?.unidad || c?.um || c?.unidad_medida || "")
              .replace(/[\r\n]+/g, " ")
              .trim()
              .slice(0, 24);
            return { concepto, cantidad, unidad };
          })
          .filter(Boolean)
          .slice(0, 80);

        return jsonResp({
          ok: true,
          summary,
          conceptos,
          usedFile: Boolean(inlinePart),
          model: geminiModel,
        });
      }

      const promptLines = [
        "Sos un auditor operativo y contable hotelero en Argentina.",
        "Analizá el comprobante adjunto (si fue provisto) y los metadatos para escribir un resumen muy breve de qué se compró o qué gasto corresponde.",
        "REGLAS ESTRICTAS:",
        "1. Nombrá los productos o servicios principales en forma concreta y clara (ej.: 'Mesas y sillas', 'Platos, tazas y cubiertos', 'Aceites de oliva y girasol', 'Servicio de fumigación', 'Reparación de caldera').",
        "2. NO agrupes en categorías genéricas si son pocos ítems (ej.: preferí 'Mesas y sillas' en lugar de 'Muebles varios'; preferí 'Platos, tazas y cubiertos' en lugar de 'Vajilla').",
        "3. SOLO agrupá en una categoría general cuando el detalle tenga demasiados ítems distintos como para entrar en una frase breve (ej.: 'Insumos de limpieza varios', 'Artículos de librería varios', 'Frutas y verduras varias').",
        "4. Devolvé ÚNICAMENTE el texto del resumen en una sola línea (máximo 70 caracteres), en español, con mayúscula inicial, sin punto final, sin comillas, sin viñetas ni prefijos como 'Resumen:'.",
        "5. Si no hay archivo legible ni detalle de ítems, inferilo brevemente a partir del proveedor, rubro y observación. Si no hay información suficiente, devolvé exactamente 'Sin detalle'.",
        "",
        "Metadatos del comprobante:",
        `- Empresa: ${empresa || "N/D"}`,
        `- Proveedor: ${proveedor || "N/D"}`,
        `- Rubro: ${rubro || "N/D"}`,
        `- N° Comprobante: ${nroFactura || "N/D"}`,
        `- Observación: ${observacion || "N/D"}`,
      ];

      const userParts: unknown[] = [];
      if (inlinePart) userParts.push(inlinePart);
      userParts.push({ text: promptLines.join("\n") });

      const gemRes = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: userParts }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 100,
          },
        }),
      });

      const gemJson = await gemRes.json().catch(() => ({}));
      if (!gemRes.ok) {
        const errMsg = gemJson?.error?.message || `Error Gemini HTTP ${gemRes.status}`;
        return jsonResp(
          { ok: false, status: gemRes.status, error: errMsg },
          gemRes.status >= 400 && gemRes.status < 600 ? gemRes.status : 500,
        );
      }

      const rawText = (gemJson?.candidates?.[0]?.content?.parts || [])
        .filter((p: Record<string, unknown>) => typeof p?.text === "string")
        .map((p: Record<string, unknown>) => String(p.text))
        .join(" ");

      let summary = rawText
        .replace(/[\r\n]+/g, " ")
        .replace(/^\s*(resumen|detalle|concepto)\s*:\s*/i, "")
        .replace(/^["'«»“”`]+|["'«»“”`]+$/g, "")
        .replace(/\.\s*$/, "")
        .replace(/\s+/g, " ")
        .trim();

      if (summary.length > 90) {
        summary = summary.slice(0, 87).trim() + "…";
      }
      if (!summary) summary = "Sin detalle";

      return jsonResp({
        ok: true,
        summary,
        usedFile: Boolean(inlinePart),
        model: geminiModel,
      });
    }

    if (action === "reconcile_recepcion") {
      const rec = (body?.recepcion && typeof body.recepcion === "object")
        ? (body.recepcion as Record<string, unknown>)
        : {};
      const rawUrls: string[] = [];
      if (typeof rec.url === "string" && rec.url.trim()) rawUrls.push(rec.url.trim());
      if (Array.isArray(rec.extra_urls)) {
        for (const u of rec.extra_urls) {
          const s = String(u || "").trim();
          if (s && !rawUrls.includes(s)) rawUrls.push(s);
        }
      }
      const itemsRaw = Array.isArray(rec.items) ? rec.items : [];
      if (!itemsRaw.length) {
        return jsonResp({ ok: false, code: "NO_ITEMS", error: "La planilla no tiene ítems cargados para conciliar." }, 400);
      }
      if (!rawUrls.length) {
        return jsonResp({ ok: false, code: "NO_DOCUMENT", error: "La planilla no tiene comprobante adjunto." }, 400);
      }

      const fileParts: { inline_data: { mime_type: string; data: string } }[] = [];
      for (const u of rawUrls.slice(0, 2)) {
        const part = await fetchFileAsInlinePart(u);
        if (part) fileParts.push(part);
      }
      if (!fileParts.length) {
        return jsonResp(
          { ok: false, code: "FILE_UNAVAILABLE", error: "No se pudo descargar o leer el comprobante adjunto." },
          422,
        );
      }

      const normalizedItems = itemsRaw.map((it: Record<string, unknown>, i: number) => ({
        idx: Number.isFinite(Number(it?.idx)) ? Number(it.idx) : i,
        nombre: String(it?.nombre || "").trim(),
        unidad: String(it?.unidad || "").trim(),
        cant_facturada: it?.cant_facturada != null ? Number(it.cant_facturada) : null,
        cant_real: it?.cant_real != null ? Number(it.cant_real) : null,
      }));

      const itemsListText = normalizedItems
        .map(
          (it) =>
            `${it.idx}. ${it.nombre} | Unidad: ${it.unidad || "N/D"} | Cant. Facturada: ${it.cant_facturada ?? "N/D"} | Cant. Real: ${it.cant_real ?? "N/D"}`,
        )
        .join("\n");

      const promptLines = [
        "Sos un auditor de recepción de mercadería hotelera en Argentina.",
        "Tu tarea es cruzar CADA ítem cargado en la planilla del sistema contra el comprobante adjunto (remito, factura o ticket, impreso o manuscrito).",
        "",
        "REGLAS DE CONCILIACIÓN ESTRICTAS:",
        "1. IGNORÁ POR COMPLETO LOS PRECIOS E IMPORTES. Nunca marques diferencia por precio, monto o subtotal.",
        "2. Para cada ítem registrado verificá DOS cosas: (a) que el insumo/producto coincida con el comprobante y (b) que la cantidad facturada y la cantidad real coincidan entre sí y con la cantidad del comprobante.",
        "3. Aceptá abreviaturas, manuscritos, ortografía aproximada, singular/plural y agrupaciones lógicas evidentes:",
        "   - Ej.: '1/2 kg Ciruela' coincide con 'CIRUELA | KG | 0.5'.",
        "   - Ej.: '1 Lechuga Repoll. + 1 Lechuga Crespa' suma 2 y coincide con 'LECHUGA | UN | 2'.",
        "   - Ej.: 'Cebolla Verde' o 'Verdeo' coincide con 'CEBOLLA DE VERDEO'.",
        "   - Ej.: '500 gr' coincide con '0.5 kg'; '1000 ml' con '1 lt'; '1 docena' con '12 un'.",
        "4. Marcá status='ok' SOLO si el producto coincide Y tanto cant_facturada como cant_real coinciden con el comprobante.",
        "5. Marcá status='diff' si:",
        "   - cant_facturada y cant_real son distintas entre sí,",
        "   - la cantidad del comprobante difiere de la cargada (o hay contradicción clara de cantidad/unidad, ej. comprobante dice 1 y cargado dice 0.5 sin equivalencia clara),",
        "   - el insumo no figura en el comprobante,",
        "   - o la línea del comprobante es ilegible o dudosa.",
        "6. En 'motivo', si status='ok' dejalo vacío ''. Si status='diff', escribí una explicación MUY breve y concreta en español (máx 65 caracteres, ej.: 'Comprobante dice 1, cargado 0,5 kg' o 'No figura en el comprobante').",
        "7. En 'faltantes_en_planilla', listá solo productos físicos reales que figuren claramente en el comprobante y NO hayan sido cargados (ni agrupados) en ningún ítem de la planilla. Nunca incluyas totales, IVA, envases, firmas ni encabezados.",
        "8. Si la imagen/PDF está totalmente borrosa, cortada o no corresponde a un comprobante legible, devolvé legible=false y todos los ítems con status='diff'.",
        "",
        "Datos de cabecera:",
        `- Proveedor: ${String(rec.proveedor || "N/D")}`,
        `- Documento: ${String(rec.tipo_ingreso || "")} ${String(rec.numero_documento || "N/D")}`,
        "",
        "Ítems cargados en la planilla:",
        itemsListText,
        "",
        "Respondé EXCLUSIVAMENTE un objeto JSON válido con esta estructura exacta:",
        '{"legible": true, "items": [{"idx": 0, "status": "ok", "motivo": ""}], "faltantes_en_planilla": []}',
      ];

      const userParts: unknown[] = [...fileParts, { text: promptLines.join("\n") }];

      const gemRes = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: userParts }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 2048,
            responseMimeType: "application/json",
          },
        }),
      });

      const gemJson = await gemRes.json().catch(() => ({}));
      if (!gemRes.ok) {
        const errMsg = gemJson?.error?.message || `Error Gemini HTTP ${gemRes.status}`;
        return jsonResp(
          { ok: false, status: gemRes.status, error: errMsg },
          gemRes.status >= 400 && gemRes.status < 600 ? gemRes.status : 500,
        );
      }

      const rawText = (gemJson?.candidates?.[0]?.content?.parts || [])
        .filter((p: Record<string, unknown>) => typeof p?.text === "string")
        .map((p: Record<string, unknown>) => String(p.text))
        .join("\n")
        .trim();

      let parsed: Record<string, unknown> = {};
      try {
        const cleaned = rawText
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/i, "")
          .trim();
        parsed = JSON.parse(cleaned);
      } catch {
        const m = rawText.match(/\{[\s\S]*\}/);
        if (m) {
          try {
            parsed = JSON.parse(m[0]);
          } catch {
            parsed = {};
          }
        }
      }

      const legible = parsed?.legible !== false;
      const aiMap = new Map<number, { status: string; motivo: string }>();
      if (Array.isArray(parsed?.items)) {
        for (const row of parsed.items as Record<string, unknown>[]) {
          const idx = Number(row?.idx);
          if (!Number.isFinite(idx)) continue;
          const st = String(row?.status || "").toLowerCase() === "ok" ? "ok" : "diff";
          const motivo = String(row?.motivo || "").replace(/[\r\n]+/g, " ").trim().slice(0, 90);
          aiMap.set(idx, { status: st, motivo });
        }
      }

      const faltantes = Array.isArray(parsed?.faltantes_en_planilla)
        ? (parsed.faltantes_en_planilla as unknown[])
            .map((x) => String(x || "").trim())
            .filter(Boolean)
            .slice(0, 10)
        : [];

      const finalItems = normalizedItems.map((it) => {
        const aiRes = aiMap.get(it.idx);
        let status: "ok" | "diff" = legible && aiRes?.status === "ok" ? "ok" : "diff";
        let motivo = aiRes?.motivo || (!legible ? "Comprobante ilegible" : status === "diff" ? "No validado contra comprobante" : "");

        if (
          it.cant_facturada != null &&
          it.cant_real != null &&
          Math.abs(it.cant_facturada - it.cant_real) > 0.0001
        ) {
          status = "diff";
          if (!motivo) {
            motivo = `Dif. cant. facturada (${it.cant_facturada}) vs real (${it.cant_real})`;
          }
        }

        if (status === "ok") motivo = "";
        return { idx: it.idx, status, motivo };
      });

      const allOk =
        legible &&
        finalItems.length > 0 &&
        finalItems.every((x) => x.status === "ok") &&
        faltantes.length === 0;

      return jsonResp({
        ok: true,
        legible,
        all_ok: allOk,
        items: finalItems,
        faltantes_en_planilla: faltantes,
        model: geminiModel,
      });
    }

    const contents = Array.isArray(body?.contents) ? body.contents : [];
    if (!contents.length) {
      return jsonResp({ ok: false, error: "Falta el historial de mensajes (contents)." }, 400);
    }

    const systemInstruction = buildSystemInstruction((body?.context || {}) as Record<string, unknown>);

    const gemRes = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents,
        tools: [{ function_declarations: TOOL_DECLARATIONS }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 4096,
        },
      }),
    });

    const gemJson = await gemRes.json().catch(() => ({}));
    if (!gemRes.ok) {
      const errMsg = gemJson?.error?.message || `Error Gemini HTTP ${gemRes.status}`;
      return jsonResp({ ok: false, status: gemRes.status, error: errMsg }, gemRes.status >= 400 && gemRes.status < 600 ? gemRes.status : 500);
    }

    const candidate = gemJson?.candidates?.[0];
    const content = candidate?.content || { role: "model", parts: [] };
    const parts = Array.isArray(content.parts) ? content.parts : [];
    const functionCalls = parts
      .filter((p: Record<string, unknown>) => p && p.functionCall)
      .map((p: Record<string, unknown>) => p.functionCall);
    const text = parts
      .filter((p: Record<string, unknown>) => typeof p?.text === "string")
      .map((p: Record<string, unknown>) => p.text)
      .join("\n")
      .trim();

    return jsonResp({
      ok: true,
      model: geminiModel,
      content,
      functionCalls,
      text,
      finishReason: candidate?.finishReason || "",
    });
  } catch (e) {
    return jsonResp({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
