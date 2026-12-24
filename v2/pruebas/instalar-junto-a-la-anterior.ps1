# ═══════════════════════════════════════════════════════════════════════════
#  PRUEBA EN WINDOWS · RESTA 3.0 junto a la anterior
#  Sólo para GitHub Actions: instala y desinstala programas de verdad.
#  NO correr en la laptop del bar.
# ═══════════════════════════════════════════════════════════════════════════
$ErrorActionPreference = 'Stop'
if (-not $env:GITHUB_ACTIONS) { throw 'Esto sólo se corre en GitHub Actions.' }

function Revisar($que, $bien) {
  if (-not $bien) { throw "MAL: $que" }
  Write-Host "[OK] $que"
}
function Huellas($carpeta) {
  (Get-ChildItem $carpeta -Recurse -File | Sort-Object FullName |
    ForEach-Object { "$($_.FullName) $((Get-FileHash $_.FullName).Hash)" }) -join "`n"
}
# Con la anterior abierta, Get-FileHash no puede: pide el archivo para él solo.
function Huella-Abierta($ruta) {
  $f = [IO.File]::Open($ruta, 'Open', 'Read', 'ReadWrite')
  try { [Convert]::ToHexString([Security.Cryptography.SHA256]::Create().ComputeHash($f)) } finally { $f.Dispose() }
}
function Esperar-Salud($puerto) {
  foreach ($i in 1..60) {
    try { return Invoke-RestMethod "http://127.0.0.1:$puerto/api/salud" -TimeoutSec 2 } catch { Start-Sleep 1 }
  }
  return $null
}
$run = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Run'
$vieja = 'C:\Program Files\RESTA'

# 1. La anterior, instalada como en el bar: datos en C:\RESTA-V2.
$bajada = Join-Path $env:RUNNER_TEMP 'anterior'
gh release download v2.1.5 --repo $env:GITHUB_REPOSITORY --pattern '*.exe' --dir $bajada
Start-Process (Get-ChildItem "$bajada\*.exe").FullName '/S' -Wait
Revisar 'la anterior quedó instalada' (Test-Path "$vieja\RESTA.exe")

[Environment]::SetEnvironmentVariable('RESTA_DATOS', 'C:\RESTA-V2', 'User')
$env:RESTA_DATOS = 'C:\RESTA-V2'
Start-Process "$vieja\RESTA.exe"
Revisar 'la anterior abre en el 8080' ((Esperar-Salud 8080).version -eq '2.1.5')

$b = 'http://127.0.0.1:8080'
function Pedir($ruta, $cuerpo, $pase) {
  Invoke-RestMethod "$b$ruta" -Method Post -ContentType 'application/json' -Body ($cuerpo | ConvertTo-Json) `
    -Headers @{ 'x-pase' = "$pase"; 'x-folio-operacion' = [guid]::NewGuid().ToString() }
}
Pedir '/api/usuarios/primero' @{ nombre = 'Prueba'; pin = '1111' } | Out-Null
$pase = (Pedir '/api/sesion' @{ pin = '1111' }).pase
Pedir '/api/cuentas' @{ nombre = '7' } $pase | Out-Null
# La impresora como en el bar: Bluetooth por puerto COM.
Invoke-RestMethod "$b/api/impresion" -Method Put -ContentType 'application/json' -Headers @{ 'x-pase' = $pase } `
  -Body (@{ modo = 'com'; com = 'COM3' } | ConvertTo-Json) | Out-Null

$programaAntes = Huellas $vieja
$arranqueAntes = (Get-ItemProperty $run).RESTA
$reglaAntes = netsh advfirewall firewall show rule name="RESTA punto de venta" | Out-String

# 2. La 3.0, con la anterior ABIERTA (el peor caso).
Start-Process (Get-ChildItem 'dist\RESTA-3-Setup-*.exe').FullName '/S' -Wait
$nueva = 'C:\Program Files\RESTA-3\RESTA-3.exe'
Revisar 'la 3.0 quedó en su propia carpeta' (Test-Path $nueva)
Revisar 'el programa anterior no cambió ni un archivo' ((Huellas $vieja) -eq $programaAntes)
Revisar 'la anterior siguió abierta mientras tanto' ((Esperar-Salud 8080).version -eq '2.1.5')
Revisar 'su arranque automático es el mismo' ((Get-ItemProperty $run).RESTA -eq $arranqueAntes)
Revisar 'su regla del firewall es la misma' `
  ((netsh advfirewall firewall show rule name="RESTA punto de venta" | Out-String) -eq $reglaAntes)
$atajos = Get-ChildItem "$env:PUBLIC\Desktop", "$env:USERPROFILE\Desktop" -Filter 'RESTA*.lnk' | ForEach-Object Name
Revisar "hay dos iconos distintos en el escritorio ($atajos)" (($atajos -contains 'RESTA.lnk') -and ($atajos -contains 'RESTA 3.0.lnk'))

# 3. Abrirla, con la variable RESTA_DATOS apuntando a los datos de la otra.
$datosAntes = (Huella-Abierta 'C:\RESTA-V2\resta.db')
# Y la base abandonada de C:\RESTA, que también está en la laptop: no es la buena.
New-Item 'C:\RESTA' -ItemType Directory -Force | Out-Null
Set-Content 'C:\RESTA\resta.db' 'esto no es una base'
Start-Process $nueva '--copiar-sin-preguntar'
$esperada = (Get-Content package.json -Raw | ConvertFrom-Json).version
Revisar "la 3.0 abre en el 8090 (versión $esperada)" ((Esperar-Salud 8090).version -eq $esperada)
Revisar 'guarda en C:\RESTA-3' (Test-Path 'C:\RESTA-3\resta.db')
Revisar 'dejó la copia aparte' ((Get-ChildItem 'C:\RESTA-3\copia-de-la-anterior\*.db').Count -eq 1)
Revisar 'los datos de la anterior no cambiaron' ((Huella-Abierta 'C:\RESTA-V2\resta.db') -eq $datosAntes)
Revisar 'las dos están abiertas a la vez' ((Esperar-Salud 8080).version -eq '2.1.5')

$b = 'http://127.0.0.1:8090'
$pase = (Pedir '/api/sesion' @{ pin = '1111' }).pase
Revisar 'entra con el mismo PIN' ([bool]$pase)
$cuentas = (Invoke-RestMethod "$b/api/cuentas" -Headers @{ 'x-pase' = $pase }).cuentas
Revisar 'trae la cuenta que estaba abierta' ($cuentas.nombre -contains 'Mesa 7')

$imp = (Invoke-RestMethod "$b/api/impresion" -Headers @{ 'x-pase' = $pase }).configuracion
Revisar "la impresora quedó igual ($($imp.modo) $($imp.com))" ($imp.modo -eq 'com' -and $imp.com -eq 'COM3')

# 4. Las tabletas: por la dirección de la red, no por «localhost».
$red = Invoke-RestMethod "$b/api/red"
Revisar "el código para las tabletas trae el puerto nuevo ($($red.principal.url))" ($red.principal.url -like '*:8090')
Revisar 'se entra por la dirección de la red' ((Invoke-WebRequest $red.principal.url -UseBasicParsing).Content -match 'RESTA 3.0')
$regla = netsh advfirewall firewall show rule name="RESTA 3.0 punto de venta" | Out-String
Revisar 'el firewall deja pasar el 8090' ($regla -match '8090')

# 5. El comando que se pega en la laptop: cierra la anterior, respalda, instala,
#    cambia iconos. Empezando de nuevo, como si la 3.0 no existiera.
Get-Process RESTA-3 | Stop-Process -Force; Start-Sleep 3
Rename-Item 'C:\RESTA-3' 'C:\RESTA-3-primera'
$env:RESTA3_SIN_PREGUNTAR = '1'
$env:RESTA3_INSTALADOR = (Get-ChildItem 'dist\RESTA-3-Setup-*.exe').FullName
# Con el PowerShell 5.1 de la laptop y pasado por iex, igual que alla.
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "iex (Get-Content -Raw instalacion/7-PASARSE-A-RESTA-3.ps1)"
Revisar 'el comando termino sin fallas' ($LASTEXITCODE -eq 0)
Revisar 'la anterior quedó cerrada' (-not (Get-Process RESTA -ErrorAction SilentlyContinue))
Revisar 'su programa sigue intacto' ((Huellas $vieja) -eq $programaAntes)
$r = (Get-ChildItem 'C:\Respaldo-RESTA')[0].FullName
Revisar 'el respaldo de hoy está completo' `
  ((Get-FileHash "$r\RESTA-V2\resta.db").Hash -eq (Huella-Abierta 'C:\RESTA-V2\resta.db') -and (Test-Path "$r\RESTA-V2\resta.db-wal"))
$atajos = Get-ChildItem "$env:PUBLIC\Desktop", "$env:USERPROFILE\Desktop" -Filter 'RESTA*.lnk' | ForEach-Object Name
Revisar "en el escritorio sólo queda la 3.0 ($atajos)" ("$atajos" -eq 'RESTA 3.0.lnk')
Revisar 'el icono viejo quedó guardado' ((Get-ChildItem "$r\iconos-de-la-anterior").Count -ge 1)
Revisar 'la anterior ya no arranca sola' (-not (Get-ItemProperty $run).RESTA)
Revisar 'la 3.0 sí arranca sola' ([bool](Get-ItemProperty $run).'RESTA-3')
Revisar 'la 3.0 abrió' ((Esperar-Salud 8090).version -eq $esperada)
$pase = (Pedir '/api/sesion' @{ pin = '1111' }).pase
$cuentas = (Invoke-RestMethod "$b/api/cuentas" -Headers @{ 'x-pase' = $pase }).cuentas
Revisar 'y trae la cuenta abierta, aun después de cerrar la anterior a la fuerza' ($cuentas.nombre -contains 'Mesa 7')

Get-Process RESTA, RESTA-3 -ErrorAction SilentlyContinue | Stop-Process -Force
