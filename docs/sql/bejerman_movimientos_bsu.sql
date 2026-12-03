-- ============================================================================
-- Hotelito · Integración Thomson Reuters Bejerman e-Flexware (Bienes de Uso)
-- Tabla: public.bejerman_movimientos_bsu
-- Proyecto Supabase: dhcwsqgnbkcoxlrlatey
-- ============================================================================
-- Nota: Esta migración NO modifica public.articulos ni ninguna tabla existente.
-- La carga de datos se realiza desde el servidor remoto (SV-BEJERBD / SBDAE002)
-- mediante el script PowerShell scripts/Sync-Bejerman-Hotelito.ps1 usando
-- service_role (que omite RLS para escritura/upsert).
-- En el frontend (Hotelito), solo los usuarios autenticados con es_editor()
-- pueden consultar (SELECT) estos movimientos.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.bejerman_movimientos_bsu (
    movimiento_id         BIGINT PRIMARY KEY,
    cabecera_id           BIGINT,
    fecha_emision         DATE,
    fecha_contable        DATE,
    tipo_comprobante      TEXT,
    letra                 TEXT,
    punto_venta           TEXT,
    numero_comprobante    TEXT,
    puesto_trabajo        TEXT,
    causa_emision         TEXT,
    articulo_codigo       TEXT,
    articulo_descripcion  TEXT,
    clase                 TEXT,
    deposito              TEXT,
    sector_id             INTEGER,
    cantidad_comprobante  NUMERIC(14,3),
    cantidad_stock        NUMERIC(14,3),
    costo_total           NUMERIC(16,2),
    usuario_bejerman      TEXT,
    fecha_modificacion    TIMESTAMPTZ,
    sincronizado_en       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.bejerman_movimientos_bsu IS
    'Movimientos de stock de Bienes de Uso (Clase = BSU) sincronizados desde Thomson Reuters Bejerman e-Flexware (SBDAE002).';

-- Índices para acelerar filtros y agrupaciones en Hotelito
CREATE INDEX IF NOT EXISTS idx_bejerman_bsu_fecha_emision
    ON public.bejerman_movimientos_bsu (fecha_emision DESC);

CREATE INDEX IF NOT EXISTS idx_bejerman_bsu_articulo_codigo
    ON public.bejerman_movimientos_bsu (articulo_codigo);

CREATE INDEX IF NOT EXISTS idx_bejerman_bsu_deposito
    ON public.bejerman_movimientos_bsu (deposito);

CREATE INDEX IF NOT EXISTS idx_bejerman_bsu_tipo_comprobante
    ON public.bejerman_movimientos_bsu (tipo_comprobante);

CREATE INDEX IF NOT EXISTS idx_bejerman_bsu_sincronizado_en
    ON public.bejerman_movimientos_bsu (sincronizado_en DESC);

-- Seguridad a nivel de fila (RLS)
ALTER TABLE public.bejerman_movimientos_bsu ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bejerman_bsu_select_editor" ON public.bejerman_movimientos_bsu;

CREATE POLICY "bejerman_bsu_select_editor"
    ON public.bejerman_movimientos_bsu
    FOR SELECT
    TO authenticated
    USING (public.es_editor());
