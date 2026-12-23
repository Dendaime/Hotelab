-- ============================================================================
-- Hotelab · Planificación -> Cronograma de recuentos
-- Tabla: public.planificacion_cronograma
-- Ejecutar una vez en el SQL Editor de Supabase (proyecto dhcwsqgnbkcoxlrlatey)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.planificacion_cronograma (
    unidad_negocio  TEXT NOT NULL,
    categoria       TEXT NOT NULL,
    ultimo_recuento DATE,
    ajustes         JSONB NOT NULL DEFAULT '{}'::jsonb,
    actualizado_por UUID,
    actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (unidad_negocio, categoria)
);

ALTER TABLE public.planificacion_cronograma ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cronograma_editor" ON public.planificacion_cronograma;

CREATE POLICY "cronograma_editor"
    ON public.planificacion_cronograma
    FOR ALL
    TO authenticated
    USING (public.es_editor())
    WITH CHECK (public.es_editor());
