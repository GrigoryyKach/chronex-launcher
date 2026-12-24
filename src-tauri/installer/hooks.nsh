; Uninstalling takes the launcher's "start with the system" entry with it, but only the one that starts
; this folder, and not while an update replaces the program. The user's data stays.
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "ChronexLauncher"
    StrCpy $1 '"$INSTDIR\'
    StrLen $2 $1
    StrCpy $3 $0 $2
    ${If} $3 == $1
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "ChronexLauncher"
    ${EndIf}
  ${EndIf}
!macroend
