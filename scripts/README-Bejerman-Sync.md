# Sincronización Bejerman e-Flexware → Hotelito (Supabase)

Este módulo sincroniza los movimientos de **Bienes de Uso (`artcla_Cod = 'BSU'`)** desde SQL Server (`SV-BEJERBD` / `SBDAE002`) hacia la tabla `public.bejerman_movimientos_bsu` en Supabase.

## 1. Preparar Supabase (una sola vez)

Ejecutar el script SQL [`docs/sql/bejerman_movimientos_bsu.sql`](../docs/sql/bejerman_movimientos_bsu.sql) en el **SQL Editor** del proyecto Supabase (`dhcwsqgnbkcoxlrlatey`).

## 2. Configurar la clave `service_role` en el servidor Windows

En el servidor de Escritorio Remoto donde corre la tarea programada, guardar la clave `service_role` como variable de entorno del sistema (o del usuario que ejecuta la tarea), **sin escribirla dentro del script**:

```powershell
# Ejecutar en PowerShell (como el usuario de la tarea o Administrador para Machine)
[Environment]::SetEnvironmentVariable("SUPABASE_SERVICE_ROLE_KEY", "PEGAR_AQUI_TU_SERVICE_ROLE_KEY", "User")
```

> **Seguridad:** Nunca usar `service_role` en `index.html` ni commitear la clave en Git.

## 3. Ejecutar carga inicial manual (desde 2022-01-01)

Copiar `scripts\Sync-Bejerman-Hotelito.ps1` a una carpeta fija del servidor (ej. `C:\HotelitoSync\Sync-Bejerman-Hotelito.ps1`) y ejecutar una primera vez:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\HotelitoSync\Sync-Bejerman-Hotelito.ps1" -CargaInicial
```

## 4. Configurar el Programador de Tareas de Windows (ejecución incremental)

1. Abrir **Programador de tareas** (`taskschd.msc`) → **Crear tarea…**
2. **General:**
   - Nombre: `Hotelito - Sync Bejerman BSU`
   - Seleccionar **Ejecutar tanto si el usuario inició sesión como si no** (usando una cuenta de dominio con permiso de lectura en `SV-BEJERBD` / `SBDAE002`).
3. **Desencadenadores:**
   - Nuevo → **Diariamente** (o repetir cada **2 horas** / **4 horas** según necesidad operativa).
4. **Acciones:**
   - Programa o script: `powershell.exe`
   - Agregar argumentos:
     ```text
     -NoProfile -ExecutionPolicy Bypass -File "C:\HotelitoSync\Sync-Bejerman-Hotelito.ps1"
     ```
   - Iniciar en: `C:\HotelitoSync`
5. **Guardar** e ingresar la contraseña de la cuenta de Windows. Probar con clic derecho → **Ejecutar**.
