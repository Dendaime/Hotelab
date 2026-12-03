-- ============================================================================
-- Hotelito · Integración Thomson Reuters Bejerman e-Flexware (Módulo Stock)
-- Tabla: public.bejerman_stock_bsu
-- Proyecto Supabase: dhcwsqgnbkcoxlrlatey
-- ============================================================================
-- Almacena el stock real oficial de Bienes de Uso (artcla_Cod = 'BSU')
-- leído directamente desde dbo.Stock en SV-BEJERBD / SBDAE002.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.bejerman_stock_bsu (
    articulo_codigo       TEXT NOT NULL,
    deposito              TEXT NOT NULL,
    articulo_descripcion  TEXT,
    clase                 TEXT,
    cantidad_um1          NUMERIC(14,3) NOT NULL DEFAULT 0,
    cantidad_um2          NUMERIC(14,3) NOT NULL DEFAULT 0,
    comprometido_um1      NUMERIC(14,3) NOT NULL DEFAULT 0,
    usuario_mod           TEXT,
    fecha_modificacion    TIMESTAMPTZ,
    sincronizado_en       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (articulo_codigo, deposito)
);

COMMENT ON TABLE public.bejerman_stock_bsu IS
    'Stock oficial por artículo y depósito de Bienes de Uso (BSU) sincronizado desde dbo.Stock en Bejerman (SBDAE002).';

CREATE INDEX IF NOT EXISTS idx_bejerman_stock_bsu_deposito
    ON public.bejerman_stock_bsu (deposito);

CREATE INDEX IF NOT EXISTS idx_bejerman_stock_bsu_sincronizado_en
    ON public.bejerman_stock_bsu (sincronizado_en DESC);

ALTER TABLE public.bejerman_stock_bsu ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bejerman_stock_bsu_select_editor" ON public.bejerman_stock_bsu;

CREATE POLICY "bejerman_stock_bsu_select_editor"
    ON public.bejerman_stock_bsu
    FOR SELECT
    TO authenticated
    USING (public.es_editor());
