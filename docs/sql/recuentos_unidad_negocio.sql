-- ============================================================================
-- Hotelab · Unidad de negocio en Recuentos Físicos (HMS / MWR)
-- Tabla: public.recuentos
-- Proyecto Supabase: dhcwsqgnbkcoxlrlatey
-- ============================================================================

ALTER TABLE public.recuentos
    ADD COLUMN IF NOT EXISTS unidad_negocio TEXT NOT NULL DEFAULT 'HMS';

CREATE INDEX IF NOT EXISTS idx_recuentos_unidad_negocio
    ON public.recuentos (unidad_negocio);
