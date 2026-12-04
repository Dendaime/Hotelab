<#
.SYNOPSIS
    Sincroniza movimientos de Bienes de Uso (Clase = 'BSU') desde Thomson Reuters Bejerman
    e-Flexware (SQL Server) hacia Supabase (Hotelito).

.DESCRIPTION
    Consulta dbo.MovStock, dbo.CabMovS y dbo.Articulos en SV-BEJERBD / SBDAE002 usando
    Autenticación Integrada de Windows (Integrated Security=True), sin dependencias externas.
    Envía los registros en lotes por HTTPS a Supabase con upsert (merge-duplicates).

.PARAMETER CargaInicial
    Si se especifica, trae todos los movimientos desde 2022-01-01.
    Si se omite, realiza carga incremental de los últimos 90 días (o -DiasIncremental).

.PARAMETER DiasIncremental
    Cantidad de días hacia atrás para la sincronización incremental (por defecto: 90).

.PARAMETER SqlServer
    Instancia de SQL Server de Bejerman (por defecto: SV-BEJERBD).

.PARAMETER SqlDatabase
    Base de datos de Bejerman (por defecto: SBDAE002).

.PARAMETER SupabaseUrl
    URL base del proyecto Supabase (por defecto: https://dhcwsqgnbkcoxlrlatey.supabase.co).

.PARAMETER ServiceRoleKey
    Clave service_role de Supabase. Si no se pasa por parámetro, se lee de la variable de entorno
    SUPABASE_SERVICE_ROLE_KEY. NUNCA guardar esta clave en el frontend ni en repositorios públicos.

.PARAMETER BatchSize
    Cantidad de registros por lote HTTP hacia Supabase (por defecto: 500).

.EXAMPLE
    .\Sync-Bejerman-Hotelito.ps1 -CargaInicial

.EXAMPLE
    .\Sync-Bejerman-Hotelito.ps1
#>

[CmdletBinding()]
param(
    [switch]$CargaInicial,
    [int]$DiasIncremental = 90,
    [string]$SqlServer = "SV-BEJERBD",
    [string]$SqlDatabase = "SBDAE002",
    [string]$SupabaseUrl = "https://dhcwsqgnbkcoxlrlatey.supabase.co",
    [string]$ServiceRoleKey = $env:SUPABASE_SERVICE_ROLE_KEY,
    [int]$BatchSize = 500
)

$ErrorActionPreference = "Stop"

# Forzar TLS 1.2 para compatibilidad con Windows Server / PowerShell 5.1
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Write-Log {
    param([string]$Message, [string]$Level = "INFO")
    $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    Write-Host "[$ts] [$Level] $Message"
}

if ([string]::IsNullOrWhiteSpace($ServiceRoleKey)) {
    Write-Log "Falta la clave de Supabase. Definí la variable de entorno SUPABASE_SERVICE_ROLE_KEY o pasá -ServiceRoleKey." "ERROR"
    exit 1
}

if ($CargaInicial) {
    $FechaDesde = [datetime]::ParseExact("2022-01-01", "yyyy-MM-dd", $null)
    Write-Log "Modo: CARGA INICIAL desde $($FechaDesde.ToString('yyyy-MM-dd'))"
} else {
    $FechaDesde = (Get-Date).Date.AddDays(-$DiasIncremental)
    Write-Log "Modo: INCREMENTAL (últimos $DiasIncremental días, desde $($FechaDesde.ToString('yyyy-MM-dd')))"
}

$ConnectionString = "Server=$SqlServer;Database=$SqlDatabase;Integrated Security=True;TrustServerCertificate=True;Connection Timeout=30;"

$SqlQuery = @"
SELECT
    CAST(m.mst_ID AS BIGINT) AS movimiento_id,
    CAST(c.cms_ID AS BIGINT) AS cabecera_id,
    CAST(c.cms_FComp AS DATE) AS fecha_emision,
    CAST(c.cms_FContab AS DATE) AS fecha_contable,
    LTRIM(RTRIM(ISNULL(c.cmstco_Cod, ''))) AS tipo_comprobante,
    LTRIM(RTRIM(ISNULL(c.cms_Letra, ''))) AS letra,
    LTRIM(RTRIM(ISNULL(CAST(c.cms_CodPvt AS VARCHAR(20)), ''))) AS punto_venta,
    LTRIM(RTRIM(ISNULL(CAST(c.cms_Nro AS VARCHAR(30)), ''))) AS numero_comprobante,
    LTRIM(RTRIM(ISNULL(c.cmsptr_Cod, ''))) AS puesto_trabajo,
    LTRIM(RTRIM(ISNULL(m.mstcem_Cod, ''))) AS causa_emision,
    LTRIM(RTRIM(a.art_CodGen))
        + CASE WHEN LTRIM(RTRIM(ISNULL(a.art_CodEle1, ''))) <> '' THEN '-' + LTRIM(RTRIM(a.art_CodEle1)) ELSE '' END
        + CASE WHEN LTRIM(RTRIM(ISNULL(a.art_CodEle2, ''))) <> '' THEN '-' + LTRIM(RTRIM(a.art_CodEle2)) ELSE '' END
        + CASE WHEN LTRIM(RTRIM(ISNULL(a.art_CodEle3, ''))) <> '' THEN '-' + LTRIM(RTRIM(a.art_CodEle3)) ELSE '' END
        AS articulo_codigo,
    LTRIM(RTRIM(ISNULL(a.art_DescGen, ''))) AS articulo_descripcion,
    LTRIM(RTRIM(ISNULL(a.artcla_Cod, ''))) AS clase,
    LTRIM(RTRIM(ISNULL(m.mstdep_Cod, ''))) AS deposito,
    m.mstsec_ID AS sector_id,
    CAST(ISNULL(m.mst_CantUM1, 0) AS DECIMAL(14,3)) AS cantidad_comprobante,
    CAST(ISNULL(m.mst_CantStockUM1, 0) AS DECIMAL(14,3)) AS cantidad_stock,
    CAST(ISNULL(m.mst_PrCostoT, 0) AS DECIMAL(16,2)) AS costo_total,
    LTRIM(RTRIM(ISNULL(c.cmsusu_Codigo, ''))) AS usuario_bejerman,
    c.cms_FecMod AS fecha_modificacion
FROM dbo.MovStock m
INNER JOIN dbo.CabMovS c
    ON m.mstemp_Codigo = c.cmsemp_Codigo
   AND m.mstsuc_Cod    = c.cmssuc_Cod
   AND m.mstcms_ID     = c.cms_ID
INNER JOIN dbo.Articulos a
    ON m.mstart_CodGen                 = a.art_CodGen
   AND ISNULL(m.mstart_CodEle1, '')    = ISNULL(a.art_CodEle1, '')
   AND ISNULL(m.mstart_CodEle2, '')    = ISNULL(a.art_CodEle2, '')
   AND ISNULL(m.mstart_CodEle3, '')    = ISNULL(a.art_CodEle3, '')
WHERE a.artcla_Cod = 'BSU'
  AND (c.cms_FComp >= @FechaDesde OR c.cms_FecMod >= @FechaDesde)
ORDER BY c.cms_FComp ASC, m.mst_ID ASC;
"@

$rows = New-Object System.Collections.Generic.List[object]
$syncTimestamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")

Write-Log "Conectando a SQL Server $SqlServer / $SqlDatabase..."
$conn = New-Object System.Data.SqlClient.SqlConnection($ConnectionString)

try {
    $conn.Open()
    $cmd = $conn.CreateCommand()
    $cmd.CommandText = $SqlQuery
    $cmd.CommandTimeout = 180
    $param = $cmd.Parameters.Add("@FechaDesde", [System.Data.SqlDbType]::DateTime)
    $param.Value = $FechaDesde

    $reader = $cmd.ExecuteReader()
    try {
        while ($reader.Read()) {
            $fechaEmision = if ($reader.IsDBNull(2)) { $null } else { ([datetime]$reader.GetValue(2)).ToString("yyyy-MM-dd") }
            $fechaContable = if ($reader.IsDBNull(3)) { $null } else { ([datetime]$reader.GetValue(3)).ToString("yyyy-MM-dd") }
            $sectorId = if ($reader.IsDBNull(14)) { $null } else { [int]$reader.GetValue(14) }
            $fechaMod = if ($reader.IsDBNull(19)) { $null } else { ([datetime]$reader.GetValue(19)).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ") }

            $obj = [ordered]@{
                movimiento_id        = [int64]$reader.GetValue(0)
                cabecera_id          = if ($reader.IsDBNull(1)) { $null } else { [int64]$reader.GetValue(1) }
                fecha_emision        = $fechaEmision
                fecha_contable       = $fechaContable
                tipo_comprobante     = [string]$reader.GetValue(4)
                letra                = [string]$reader.GetValue(5)
                punto_venta          = [string]$reader.GetValue(6)
                numero_comprobante   = [string]$reader.GetValue(7)
                puesto_trabajo       = [string]$reader.GetValue(8)
                causa_emision        = [string]$reader.GetValue(9)
                articulo_codigo      = [string]$reader.GetValue(10)
                articulo_descripcion = [string]$reader.GetValue(11)
                clase                = [string]$reader.GetValue(12)
                deposito             = [string]$reader.GetValue(13)
                sector_id            = $sectorId
                cantidad_comprobante = [decimal]$reader.GetValue(15)
                cantidad_stock       = [decimal]$reader.GetValue(16)
                costo_total          = [decimal]$reader.GetValue(17)
                usuario_bejerman     = [string]$reader.GetValue(18)
                fecha_modificacion   = $fechaMod
                sincronizado_en      = $syncTimestamp
            }
            $rows.Add($obj)
        }
    } finally {
        $reader.Close()
    }
} finally {
    if ($conn.State -eq [System.Data.ConnectionState]::Open) {
        $conn.Close()
    }
    $conn.Dispose()
}

$total = $rows.Count
Write-Log "Consulta SQL completada. Registros BSU obtenidos: $total"

if ($total -eq 0) {
    Write-Log "No hay movimientos para sincronizar. Finalizado."
    exit 0
}

$endpoint = "$($SupabaseUrl.TrimEnd('/'))/rest/v1/bejerman_movimientos_bsu"
$headers = @{
    "apikey"       = $ServiceRoleKey
    "Content-Type" = "application/json; charset=utf-8"
    "Prefer"       = "resolution=merge-duplicates,return=minimal"
}
# Las nuevas Secret keys (sb_secret_...) se autentican solo con 'apikey'; las legacy JWT requieren además 'Authorization: Bearer'
if (-not $ServiceRoleKey.StartsWith("sb_secret_")) {
    $headers["Authorization"] = "Bearer $ServiceRoleKey"
}

$sent = 0
for ($i = 0; $i -lt $total; $i += $BatchSize) {
    $count = [Math]::Min($BatchSize, $total - $i)
    $batch = $rows.GetRange($i, $count)

    # Convertir a JSON (siempre como array) y codificar en UTF-8 para preservar acentos/ñ
    $json = ConvertTo-Json -InputObject @($batch) -Depth 4 -Compress
    $bodyBytes = [System.Text.Encoding]::UTF8.GetBytes($json)

    try {
        Invoke-RestMethod -Uri $endpoint -Method Post -Headers $headers -Body $bodyBytes -UserAgent "HotelitoSync/1.0" -TimeoutSec 60 | Out-Null
        $sent += $count
        Write-Log "Lote enviado: $sent / $total"
    } catch {
        Write-Log "Error enviando lote ($i..$($i + $count - 1)): $($_.Exception.Message)" "ERROR"
        if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
            Write-Log "Detalle Supabase: $($_.ErrorDetails.Message)" "ERROR"
        }
        exit 1
    }
}

Write-Log "Sincronización de movimientos finalizada. Total procesado: $sent registros."

# Eliminar de Supabase los movimientos que fueron borrados en Bejerman dentro de la ventana sincronizada
$fechaDesdeStr = $FechaDesde.ToString("yyyy-MM-dd")
$deleteMovUrl = "${endpoint}?fecha_emision=gte.${fechaDesdeStr}&sincronizado_en=lt.${syncTimestamp}"
try {
    Invoke-RestMethod -Uri $deleteMovUrl -Method Delete -Headers $headers -UserAgent "HotelitoSync/1.0" -TimeoutSec 60 | Out-Null
    Write-Log "Limpieza de movimientos eliminados en Bejerman (>= $fechaDesdeStr) completada."
} catch {
    Write-Log "Advertencia al limpiar movimientos eliminados: $($_.Exception.Message)" "WARN"
}

# ============================================================================
# 2. SINCRONIZACIÓN DE STOCK OFICIAL (dbo.Stock -> public.bejerman_stock_bsu)
# ============================================================================
$SqlStockQuery = @"
SELECT
    LTRIM(RTRIM(a.art_CodGen))
        + CASE WHEN LTRIM(RTRIM(ISNULL(a.art_CodEle1, ''))) <> '' THEN '-' + LTRIM(RTRIM(a.art_CodEle1)) ELSE '' END
        + CASE WHEN LTRIM(RTRIM(ISNULL(a.art_CodEle2, ''))) <> '' THEN '-' + LTRIM(RTRIM(a.art_CodEle2)) ELSE '' END
        + CASE WHEN LTRIM(RTRIM(ISNULL(a.art_CodEle3, ''))) <> '' THEN '-' + LTRIM(RTRIM(a.art_CodEle3)) ELSE '' END
        AS articulo_codigo,
    LTRIM(RTRIM(ISNULL(s.stkdep_Cod, ''))) AS deposito,
    LTRIM(RTRIM(ISNULL(a.art_DescGen, ''))) AS articulo_descripcion,
    LTRIM(RTRIM(ISNULL(a.artcla_Cod, ''))) AS clase,
    CAST(ISNULL(s.stk_CantUM1, 0) AS DECIMAL(14,3)) AS cantidad_um1,
    CAST(ISNULL(s.stk_CantUM2, 0) AS DECIMAL(14,3)) AS cantidad_um2,
    CAST(ISNULL(s.stk_CantCompUM1, 0) AS DECIMAL(14,3)) AS comprometido_um1,
    LTRIM(RTRIM(ISNULL(s.stkusu_Codigo, ''))) AS usuario_mod,
    s.stk_FecMod AS fecha_modificacion
FROM dbo.Stock s
INNER JOIN dbo.Articulos a
    ON s.stkart_CodGen                 = a.art_CodGen
   AND ISNULL(s.stkart_CodEle1, '')    = ISNULL(a.art_CodEle1, '')
   AND ISNULL(s.stkart_CodEle2, '')    = ISNULL(a.art_CodEle2, '')
   AND ISNULL(s.stkart_CodEle3, '')    = ISNULL(a.art_CodEle3, '')
WHERE a.artcla_Cod = 'BSU'
ORDER BY s.stkdep_Cod ASC, a.art_CodGen ASC;
"@

$stockRows = New-Object System.Collections.Generic.List[object]
Write-Log "Consultando stock oficial (dbo.Stock) en $SqlServer / $SqlDatabase..."
$conn2 = New-Object System.Data.SqlClient.SqlConnection($ConnectionString)
try {
    $conn2.Open()
    $cmd2 = $conn2.CreateCommand()
    $cmd2.CommandText = $SqlStockQuery
    $cmd2.CommandTimeout = 120
    $reader2 = $cmd2.ExecuteReader()
    try {
        while ($reader2.Read()) {
            $fechaMod2 = if ($reader2.IsDBNull(8)) { $null } else { ([datetime]$reader2.GetValue(8)).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ") }
            $stockRows.Add([ordered]@{
                articulo_codigo      = [string]$reader2.GetValue(0)
                deposito             = [string]$reader2.GetValue(1)
                articulo_descripcion = [string]$reader2.GetValue(2)
                clase                = [string]$reader2.GetValue(3)
                cantidad_um1         = [decimal]$reader2.GetValue(4)
                cantidad_um2         = [decimal]$reader2.GetValue(5)
                comprometido_um1     = [decimal]$reader2.GetValue(6)
                usuario_mod          = [string]$reader2.GetValue(7)
                fecha_modificacion   = $fechaMod2
                sincronizado_en      = $syncTimestamp
            })
        }
    } finally {
        $reader2.Close()
    }
} finally {
    if ($conn2.State -eq [System.Data.ConnectionState]::Open) { $conn2.Close() }
    $conn2.Dispose()
}

$totalStock = $stockRows.Count
Write-Log "Stock oficial BSU obtenido: $totalStock registros."

if ($totalStock -gt 0) {
    $stockEndpoint = "$($SupabaseUrl.TrimEnd('/'))/rest/v1/bejerman_stock_bsu"
    $sentStock = 0
    for ($i = 0; $i -lt $totalStock; $i += $BatchSize) {
        $count = [Math]::Min($BatchSize, $totalStock - $i)
        $batch = $stockRows.GetRange($i, $count)
        $json = ConvertTo-Json -InputObject @($batch) -Depth 4 -Compress
        $bodyBytes = [System.Text.Encoding]::UTF8.GetBytes($json)
        try {
            Invoke-RestMethod -Uri $stockEndpoint -Method Post -Headers $headers -Body $bodyBytes -UserAgent "HotelitoSync/1.0" -TimeoutSec 60 | Out-Null
            $sentStock += $count
            Write-Log "Lote stock enviado: $sentStock / $totalStock"
        } catch {
            Write-Log "Error enviando lote stock ($i..$($i + $count - 1)): $($_.Exception.Message)" "ERROR"
            if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
                Write-Log "Detalle Supabase: $($_.ErrorDetails.Message)" "ERROR"
            }
            exit 1
        }
    }
    Write-Log "Sincronización de stock oficial finalizada. Total procesado: $sentStock registros."
    try {
        Invoke-RestMethod -Uri "${stockEndpoint}?sincronizado_en=lt.${syncTimestamp}" -Method Delete -Headers $headers -UserAgent "HotelitoSync/1.0" -TimeoutSec 60 | Out-Null
        Write-Log "Limpieza de registros obsoletos de stock completada."
    } catch {
        Write-Log "Advertencia al limpiar stock obsoleto: $($_.Exception.Message)" "WARN"
    }
}

exit 0
