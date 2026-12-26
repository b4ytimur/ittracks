; An update keeps the shortcuts of the version before it as they are, and 1.0.0-beta.1 had another
; app id. Windows shows an app's notifications only when its Start Menu shortcut carries its id.
!macro customInstall
  ${if} ${FileExists} "$newStartMenuLink"
    WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
  ${endIf}
  ${if} ${FileExists} "$newDesktopLink"
    WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
  ${endIf}
!macroend
