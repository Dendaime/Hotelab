# Configuración del Asistente IA (Gemini + Supabase Edge Function)

El módulo **Asistente IA** de Hotelab utiliza una **Supabase Edge Function** (`supabase/functions/hotelab-ai-chat/index.ts`) para hablar con Google Gemini manteniendo tu `GEMINI_API_KEY` segura en el servidor (nunca expuesta en `index.html`).

## 1. Obtener una API Key de Gemini
1. Entrá a [Google AI Studio](https://aistudio.google.com/apikey).
2. Hacé clic en **Create API key** y copiá la clave generada (`AIza...`).

## 2. Desplegar la Edge Function y cargar el Secret en Supabase

### Opción A — Desde el Dashboard de Supabase (sin CLI)
1. Abrí tu proyecto `dhcwsqgnbkcoxlrlatey` en [Supabase Dashboard](https://supabase.com/dashboard/project/dhcwsqgnbkcoxlrlatey/functions).
2. En **Edge Functions → Secrets**, agregá un nuevo secret:
   - **Name:** `GEMINI_API_KEY`
   - **Value:** tu clave de Google AI Studio (`AIza...`)
   - *(Opcional)* `GEMINI_MODEL` = `gemini-3.5-flash-lite` (es el modelo por defecto).
3. En **Edge Functions → Deploy a new function → Via Editor**, creá una función llamada exactamente:
   `hotelab-ai-chat`
4. Pegá el contenido completo de `supabase/functions/hotelab-ai-chat/index.ts` y hacé clic en **Deploy function**.

### Opción B — Con Supabase CLI
```bash
supabase secrets set GEMINI_API_KEY="TU_CLAVE_AQUI" --project-ref dhcwsqgnbkcoxlrlatey
supabase functions deploy hotelab-ai-chat --project-ref dhcwsqgnbkcoxlrlatey
```

## 3. Verificar en Hotelab
Abrí el menú lateral → **Asistente IA** y tocá **↻ Verificar estado**. Cuando la píldora pase a **`● Conectado · gemini-2.5-flash`**, ya podés hacer consultas y exportar resultados a Excel.
