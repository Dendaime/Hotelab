-- ============================================================================
-- Hotelab · Persistencia en nube de Observaciones manuales y Cruces vinculados
-- Submódulo: Controles de stock -> Cruce Mov. vs Recuentos
-- Tablas: public.cruce_observaciones, public.cruce_vinculos
-- Proyecto Supabase: dhcwsqgnbkcoxlrlatey
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.cruce_observaciones (
    contexto_key    TEXT NOT NULL,
    canon_key       TEXT NOT NULL,
    estado          TEXT NOT NULL,
    cls             TEXT NOT NULL DEFAULT 'warn',
    actualizado_por TEXT,
    actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (contexto_key, canon_key)
);

CREATE INDEX IF NOT EXISTS idx_cruce_observaciones_ctx
    ON public.cruce_observaciones (contexto_key);

ALTER TABLE public.cruce_observaciones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cruce_obs_select_editor" ON public.cruce_observaciones;
DROP POLICY IF EXISTS "cruce_obs_insert_editor" ON public.cruce_observaciones;
DROP POLICY IF EXISTS "cruce_obs_update_editor" ON public.cruce_observaciones;
DROP POLICY IF EXISTS "cruce_obs_delete_editor" ON public.cruce_observaciones;

CREATE POLICY "cruce_obs_select_editor"
    ON public.cruce_observaciones
    FOR SELECT
    TO authenticated
    USING (public.es_editor());

CREATE POLICY "cruce_obs_insert_editor"
    ON public.cruce_observaciones
    FOR INSERT
    TO authenticated
    WITH CHECK (public.es_editor());

CREATE POLICY "cruce_obs_update_editor"
    ON public.cruce_observaciones
    FOR UPDATE
    TO authenticated
    USING (public.es_editor())
    WITH CHECK (public.es_editor());

CREATE POLICY "cruce_obs_delete_editor"
    ON public.cruce_observaciones
    FOR DELETE
    TO authenticated
    USING (public.es_editor());

-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.cruce_vinculos (
    id              TEXT PRIMARY KEY,
    contexto_key    TEXT NOT NULL,
    sobrantes       JSONB NOT NULL DEFAULT '[]'::jsonb,
    faltantes       JSONB NOT NULL DEFAULT '[]'::jsonb,
    net_diff        NUMERIC NOT NULL DEFAULT 0,
    creado_por      TEXT,
    creado_en       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cruce_vinculos_ctx
    ON public.cruce_vinculos (contexto_key, creado_en DESC);

ALTER TABLE public.cruce_vinculos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cruce_vinc_select_editor" ON public.cruce_vinculos;
DROP POLICY IF EXISTS "cruce_vinc_insert_editor" ON public.cruce_vinculos;
DROP POLICY IF EXISTS "cruce_vinc_update_editor" ON public.cruce_vinculos;
DROP POLICY IF EXISTS "cruce_vinc_delete_editor" ON public.cruce_vinculos;

CREATE POLICY "cruce_vinc_select_editor"
    ON public.cruce_vinculos
    FOR SELECT
    TO authenticated
    USING (public.es_editor());

CREATE POLICY "cruce_vinc_insert_editor"
    ON public.cruce_vinculos
    FOR INSERT
    TO authenticated
    WITH CHECK (public.es_editor());

CREATE POLICY "cruce_vinc_update_editor"
    ON public.cruce_vinculos
    FOR UPDATE
    TO authenticated
    USING (public.es_editor())
    WITH CHECK (public.es_editor());

CREATE POLICY "cruce_vinc_delete_editor"
    ON public.cruce_vinculos
    FOR DELETE
    TO authenticated
    USING (public.es_editor());
