<#
.SYNOPSIS
    Revisa si hay un pedido pendiente en public.bejerman_sync_requests y ejecuta
    Sync-Bejerman-Hotelito.ps1 automáticamente.
#>
[CmdletBinding()]
param(
    [string]$SupabaseUrl = "https://dhcwsqgnbkcoxlrlatey.supabase.co",
    [string]$ServiceRoleKey = $env:SUPABASE_SERVICE_ROLE_KEY,
    [string]$SyncScriptPath = "C:\HotelitoSync\Sync-Bejerman-Hotelito.ps1"
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

if ([string]::IsNullOrWhiteSpace($ServiceRoleKey)) { exit 0 }

$headers = @{
    "apikey"       = $ServiceRoleKey
    "Content-Type" = "application/json; charset=utf-8"
}
if (-not $ServiceRoleKey.StartsWith("sb_secret_")) {
    $headers["Authorization"] = "Bearer $ServiceRoleKey"
}

$baseUrl = "$($SupabaseUrl.TrimEnd('/'))/rest/v1/bejerman_sync_requests"

# 1. Buscar pedido pendiente más antiguo
$pending = Invoke-RestMethod -Uri "${baseUrl}?estado=eq.pendiente&order=solicitado_en.asc&limit=1" -Method Get -Headers $headers -UserAgent "HotelitoSync/1.0" -TimeoutSec 20
if (-not $pending -or $pending.Count -eq 0) {
    exit 0
}

$req = if ($pending -is [array]) { $pending[0] } else { $pending }
$reqId = $req.id

# 2. Marcar como en_proceso
$nowIso = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$bodyStart = [System.Text.Encoding]::UTF8.GetBytes((ConvertTo-Json @{ estado = "en_proceso"; iniciado_en = $nowIso } -Compress))
Invoke-RestMethod -Uri "${baseUrl}?id=eq.$reqId" -Method Patch -Headers $headers -Body $bodyStart -UserAgent "HotelitoSync/1.0" -TimeoutSec 20 | Out-Null

# 3. Ejecutar sincronización
$statusFinal = "completado"
$detalle = "Sincronización completada correctamente."
try {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $SyncScriptPath
    if ($LASTEXITCODE -ne 0) {
        $statusFinal = "error"
        $detalle = "El script finalizó con código $LASTEXITCODE."
    }
} catch {
    $statusFinal = "error"
    $detalle = $_.Exception.Message
}

# 4. Marcar como completado / error
$endIso = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$bodyEnd = [System.Text.Encoding]::UTF8.GetBytes((ConvertTo-Json @{ estado = $statusFinal; finalizado_en = $endIso; detalle = $detalle } -Compress))
Invoke-RestMethod -Uri "${baseUrl}?id=eq.$reqId" -Method Patch -Headers $headers -Body $bodyEnd -UserAgent "HotelitoSync/1.0" -TimeoutSec 20 | Out-Null
exit 0
