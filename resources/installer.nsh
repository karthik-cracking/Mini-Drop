; Ensure the NSIS Finish page always receives foreground focus so the "Finish"
; button is immediately clickable without needing Alt+Tab on Windows 10/11.
!ifndef BUILD_UNINSTALLER
Function OnFinishPageShow
  System::Call "user32::AllowSetForegroundWindow(i -1)"
  System::Call "user32::SetForegroundWindow(p $HWNDPARENT)"
  System::Call "user32::BringWindowToTop(p $HWNDPARENT)"
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $HWNDPARENT 0x0028 $0 1 ; WM_NEXTDLGCTL to focus Finish button
FunctionEnd

!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  !define MUI_PAGE_CUSTOMFUNCTION_SHOW OnFinishPageShow
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !insertmacro MUI_PAGE_FINISH
!macroend
!endif
