-- ============================================================================
-- Hotelito · Cola de sincronización a pedido para Bejerman e-Flexware
-- Tabla: public.bejerman_sync_requests
-- Proyecto Supabase: dhcwsqgnbkcoxlrlatey
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.bejerman_sync_requests (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    estado          TEXT NOT NULL DEFAULT 'pendiente',
    solicitado_por  TEXT,
    solicitado_en   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    iniciado_en     TIMESTAMPTZ,
    finalizado_en   TIMESTAMPTZ,
    detalle         TEXT
);

CREATE INDEX IF NOT EXISTS idx_bejerman_sync_requests_estado
    ON public.bejerman_sync_requests (estado, solicitado_en DESC);

ALTER TABLE public.bejerman_sync_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bejerman_sync_req_select_editor" ON public.bejerman_sync_requests;
DROP POLICY IF EXISTS "bejerman_sync_req_insert_editor" ON public.bejerman_sync_requests;

CREATE POLICY "bejerman_sync_req_select_editor"
    ON public.bejerman_sync_requests
    FOR SELECT
    TO authenticated
    USING (public.es_editor());

CREATE POLICY "bejerman_sync_req_insert_editor"
    ON public.bejerman_sync_requests
    FOR INSERT
    TO authenticated
    WITH CHECK (public.es_editor());
