; ═══════════════════════════════════════════════════════════════════════════
;  INSTALADOR · PASOS EXTRA DE WINDOWS
;  ─────────────────────────────────────────────────────────────────────────
;  Esto se ejecuta durante la instalación, además de copiar los archivos.
;  Resuelve el problema #1 de instalaciones así: las tablets no conectan
;  porque el Firewall de Windows bloqueó el puerto en silencio.
;
;  ⚠️ En la laptop del bar está TAMBIÉN la RESTA anterior y no se toca: aquí
;  ningún nombre (regla del firewall, carpeta, arranque) puede ser el suyo.
;  Los de ella son «RESTA punto de venta», C:\RESTA, C:\RESTA-V2 y «RESTA».
; ═══════════════════════════════════════════════════════════════════════════

!macro customInstall

  ; ── 1. Abrir el puerto 8090 en el Firewall ──────────────────────────────
  ; profile=any incluye redes "públicas": el WiFi del local muchas veces
  ; queda marcado así y entonces nada conecta, sin ningún mensaje de error.
  DetailPrint "Abriendo el puerto 8090 para las tablets..."
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="RESTA 3.0 punto de venta"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="RESTA 3.0 punto de venta" dir=in action=allow protocol=TCP localport=8090 profile=any description="Permite que las tablets de los meseros se conecten a RESTA"'

  ; ── 2. Carpeta de datos ─────────────────────────────────────────────────
  ; Fuera de "Archivos de programa" a propósito: así los respaldos y la base
  ; sobreviven a desinstalar o reinstalar la aplicación.
  DetailPrint "Preparando la carpeta de datos C:\RESTA-3..."
  CreateDirectory "C:\RESTA-3"
  CreateDirectory "C:\RESTA-3\respaldos"
  CreateDirectory "C:\RESTA-3\bitacora"

  ; ── 3. Arrancar solo al prender la laptop ───────────────────────────────
  DetailPrint "Configurando el arranque automatico..."
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "RESTA-3" '"$INSTDIR\RESTA-3.exe"'

!macroend


!macro customUnInstall

  ; Quitamos la regla del firewall y el arranque automático...
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="RESTA 3.0 punto de venta"'
  DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "RESTA-3"

  ; ...pero NUNCA borramos C:\RESTA-3.
  ; Ahí viven las ventas y los respaldos del negocio. Si alguien desinstala
  ; por error, los datos siguen ahí al reinstalar.
  DetailPrint "Los datos y respaldos se conservan en C:\RESTA-3"

!macroend
