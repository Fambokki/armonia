; Passaggi aggiuntivi dell'installer di Armonia.
!include "WordFunc.nsh"
!include "FileFunc.nsh"

; Prima di installare: rimuove la versione precedente di Armonia (quella basata su Electron), se presente.
; Si riconosce dal programma di disinstallazione "Uninstall Armonia.exe".
; Le preferenze e la libreria non vengono toccate: la nuova app le importa al primo avvio.
!macro NSIS_HOOK_PREINSTALL
  Push $R0
  Push $R1
  Push $R2
  Push $R3
  Push $R4
  Push $R5
  StrCpy $R0 0
  armonia_old_loop:
    EnumRegKey $R1 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall" $R0
    StrCmp $R1 "" armonia_old_done
    IntOp $R0 $R0 + 1
    ReadRegStr $R2 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\$R1" "QuietUninstallString"
    StrCmp $R2 "" armonia_old_loop
    ClearErrors
    ${WordFind} "$R2" "Uninstall Armonia.exe" "E+1{" $R3
    IfErrors armonia_old_loop
    ReadRegStr $R4 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\$R1" "InstallLocation"
    DetailPrint "Rimozione della versione precedente di Armonia..."
    ExecWait '$R2'
    ; Il programma di disinstallazione continua da solo in background: si aspetta che finisca
    ; (al massimo 30 secondi), così non cancella i collegamenti della nuova versione.
    StrCmp $R4 "" armonia_old_done
    StrCpy $R5 0
    armonia_old_wait:
      IfFileExists "$R4\Armonia.exe" 0 armonia_old_gone
      IntOp $R5 $R5 + 1
      IntCmp $R5 60 armonia_old_gone
      Sleep 500
      Goto armonia_old_wait
    armonia_old_gone:
    Sleep 1000
  armonia_old_done:
  Pop $R5
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
  Pop $R0
!macroend

; Dopo un aggiornamento automatico (installazione silenziosa con /ARMONIARUN) riapre Armonia.
!macro NSIS_HOOK_POSTINSTALL
  Push $R9
  ClearErrors
  ${GetOptions} $CMDLINE "/ARMONIARUN" $R9
  IfErrors +2
  Exec '"$INSTDIR\Armonia.exe"'
  Pop $R9
!macroend
