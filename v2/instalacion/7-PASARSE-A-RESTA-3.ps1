# ===========================================================================
#  PASARSE A RESTA 3.0
#
#  1. Cierra DE VERDAD la RESTA anterior (la X solo la esconde).
#  2. Guarda una copia de sus datos como quedaron hoy.
#  3. Instala RESTA 3.0 aparte y la abre: ella pregunta si copia los datos.
#  4. Quita del escritorio el icono de la anterior y deja el de la 3.0.
#  5. Que la anterior ya no arranque sola al prender la laptop.
#
#  A la anterior NO se le borra nada: ni el programa ni los datos. Los iconos
#  se mueven a la carpeta del respaldo. Para volver a usarla: menu Inicio.
#
#  Se corre pegando esto en PowerShell (el mismo pide permiso):
#    irm https://raw.githubusercontent.com/endoferrari/RESTA/v2/v2/instalacion/7-PASARSE-A-RESTA-3.ps1 | iex
#
#  SIN ACENTOS a proposito: PowerShell 5.1 los rompe segun como llegue el texto.
# ===========================================================================
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'   # con la barra, bajar 100 MB tarda 10 veces mas
  [Net.ServicePointManager]::SecurityProtocol = 'Tls12'
  $direccion = 'https://raw.githubusercontent.com/endoferrari/RESTA/v2/v2/instalacion/7-PASARSE-A-RESTA-3.ps1'
  $solo = $env:RESTA3_SIN_PREGUNTAR -eq '1'   # para la prueba automatica

  function Bien($t) { Write-Host "  [OK] $t" -ForegroundColor Green }
  function Ojo($t)  { Write-Host "  [!]  $t" -ForegroundColor Yellow }
  function Paso($t) { Write-Host "`n$t" -ForegroundColor Cyan }

  # El escritorio de quien esta sentado aqui, aunque el permiso sea de otro.
  $escritorio = if ($env:RESTA3_ESCRITORIO) { $env:RESTA3_ESCRITORIO } else { [Environment]::GetFolderPath('Desktop') }

  $yo = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  if (-not $yo.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host 'Windows va a pedir permiso: contesta SI. Sigue en la ventana nueva.' -ForegroundColor Yellow
    Start-Process powershell.exe -Verb RunAs -ArgumentList '-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
      "`$env:RESTA3_ESCRITORIO='$($escritorio -replace "'", "''")'; irm $direccion | iex"
    return
  }

  # Las de la anterior se llaman RESTA; las de esta, RESTA-3. No se confunden.
  function Vieja { Get-Process -Name 'RESTA' -ErrorAction SilentlyContinue }

  try {
    # -- 0. Tener el instalador ANTES de cerrar nada: si no hay internet, el
    #       bar sigue trabajando con la anterior.
    Paso '0. Bajando RESTA 3.0 (son unos 100 MB, ten paciencia)'
    if ($env:RESTA3_INSTALADOR) { $instalador = $env:RESTA3_INSTALADOR }
    else {
      $suelta = Invoke-RestMethod 'https://api.github.com/repos/endoferrari/RESTA/releases/latest' -UseBasicParsing
      $archivo = $suelta.assets | Where-Object { $_.name -like 'RESTA-3-Setup-*.exe' } | Select-Object -First 1
      if (-not $archivo) { throw 'RESTA 3.0 todavia no esta publicada, o GitHub la esta preparando. Intenta en 15 minutos.' }
      $instalador = Join-Path $env:TEMP $archivo.name
      Invoke-WebRequest $archivo.browser_download_url -OutFile $instalador -UseBasicParsing
      if ($archivo.digest) {
        $huella = 'sha256:' + (Get-FileHash $instalador -Algorithm SHA256).Hash.ToLower()
        if ($huella -ne $archivo.digest) { throw 'El instalador llego incompleto. Vuelve a intentar.' }
      }
    }
    Bien (Split-Path $instalador -Leaf)

    if (-not $solo) {
      Write-Host "`nSe va a cerrar la RESTA anterior. Que nadie este cobrando ni anotando." -ForegroundColor Yellow
      if ((Read-Host 'Escribe SI para seguir') -notmatch '^\s*s[i\u00ed]\s*$') { Write-Host 'No se hizo ningun cambio.'; return }
    }

    # -- 1. Cerrarla --------------------------------------------------------
    # Se termina el proceso porque pedirle que se cierre solo la esconde. No se
    # pierde nada: cada cobro se escribe en el disco en el momento.
    Paso '1. Cerrando la RESTA anterior'
    foreach ($i in 1..10) {
      if (-not (Vieja)) { break }
      Vieja | Stop-Process -Force -ErrorAction SilentlyContinue
      Start-Sleep 1
    }
    Start-Sleep 4
    if (Vieja) {
      Vieja | ForEach-Object {
        $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($_.Id)"
        $papa = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)"
        Ojo "Se volvio a abrir. La abre: $($papa.Name) $($papa.CommandLine)"
      }
      Get-ScheduledTask -ErrorAction SilentlyContinue |
        Where-Object { ($_.Actions | ForEach-Object { "$($_.Execute) $($_.Arguments)" }) -match 'RESTA' } |
        ForEach-Object { Ojo "Tarea programada: $($_.TaskPath)$($_.TaskName)" }
      throw 'Algo la vuelve a abrir. Mandame una foto de esta ventana.'
    }
    Bien 'Cerrada'

    # -- 2. Respaldar -------------------------------------------------------
    Paso '2. Respaldando los datos como quedaron hoy'
    $respaldo = "C:\Respaldo-RESTA\$(Get-Date -Format 'yyyy-MM-dd_HH-mm-ss')"
    New-Item $respaldo -ItemType Directory -Force | Out-Null
    $datos = [Environment]::GetEnvironmentVariable('RESTA_DATOS', 'User')
    foreach ($c in @($env:RESTA_DATOS, $datos, 'C:\RESTA-V2', 'C:\RESTA') | Where-Object { $_ } | Select-Object -Unique) {
      if (-not (Test-Path "$c\resta.db")) { continue }
      $destino = Join-Path $respaldo (Split-Path $c -Leaf)
      New-Item $destino -ItemType Directory -Force | Out-Null
      # El -wal tambien: ahi esta lo ultimo que se cobro.
      foreach ($f in 'resta.db', 'resta.db-wal') {
        if (-not (Test-Path "$c\$f")) { continue }
        Copy-Item "$c\$f" $destino
        if ((Get-FileHash "$c\$f").Hash -ne (Get-FileHash "$destino\$f").Hash) { throw "La copia de $c\$f no salio igual." }
      }
      Bien "$c  ->  $destino"
    }

    # -- 3. Instalar --------------------------------------------------------
    Paso '3. Instalando RESTA 3.0 (aparte: no toca a la anterior)'
    $p = Start-Process $instalador '/S' -Wait -PassThru
    $programa = 'C:\Program Files\RESTA-3\RESTA-3.exe'
    if (-not (Test-Path $programa)) { throw "El instalador no termino bien (codigo $($p.ExitCode)). La anterior sigue intacta." }
    Bien 'Instalada'

    # -- 4. Iconos ----------------------------------------------------------
    Paso '4. Cambiando el icono del escritorio'
    $lugares = @($escritorio, "$env:PUBLIC\Desktop", "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup",
      "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Startup")
    $guardados = Join-Path $respaldo 'iconos-de-la-anterior'
    New-Item $guardados -ItemType Directory -Force | Out-Null
    $ws = New-Object -ComObject WScript.Shell
    $n = 0
    foreach ($a in Get-ChildItem $lugares -Filter '*.lnk' -ErrorAction SilentlyContinue) {
      $s = $ws.CreateShortcut($a.FullName)
      # Solo la v2 anterior: ni la 3.0, ni la v1 (que se abre en el navegador).
      if ("$($s.TargetPath) $($s.Arguments)" -match '\\RESTA\\RESTA\.exe|RESTA-v2\.vbs') {
        $n++
        Move-Item $a.FullName (Join-Path $guardados "$n-$($a.Name)")
        Bien "Guardado el icono viejo: $($a.Name)"
      }
    }
    $icono = "$env:PUBLIC\Desktop\RESTA 3.0.lnk"
    if (-not (Test-Path $icono) -and -not (Test-Path "$escritorio\RESTA 3.0.lnk")) {
      $s = $ws.CreateShortcut($icono); $s.TargetPath = $programa; $s.Save()
    }
    Bien 'RESTA 3.0 esta en el escritorio (icono naranja con un 3)'

    # -- 5. Arranque --------------------------------------------------------
    Paso '5. Que la anterior ya no se abra sola al prender la laptop'
    foreach ($k in 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Run', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run') {
      $v = (Get-ItemProperty $k -ErrorAction SilentlyContinue).RESTA
      if (-not $v) { continue }
      Add-Content "$respaldo\arranque-de-la-anterior.txt" "$k  RESTA = $v"
      Remove-ItemProperty $k -Name RESTA
    }
    Bien 'Listo. RESTA 3.0 si arranca sola'

    # Se abre por explorer.exe para que NO herede el permiso de administrador:
    # si no, sus archivos quedarian a nombre del administrador.
    if ($solo) { Start-Process $programa '--copiar-sin-preguntar' }
    else { Start-Process explorer.exe "`"$programa`"" }

    Write-Host "`nTERMINADO. RESTA 3.0 se esta abriendo y te va a preguntar si copia los datos." -ForegroundColor Green
    Write-Host "Respaldo de hoy: $respaldo"
  } catch {
    Write-Host "`nSe detuvo: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'La RESTA anterior y sus datos siguen en su lugar. Mandame una foto de esta ventana.' -ForegroundColor Yellow
    if ($solo) { throw }
  }
}
