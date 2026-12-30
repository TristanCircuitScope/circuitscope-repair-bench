Unicode true
!include MUI2.nsh
!define N "CircuitScope OBS Repair Bench"
!define V "1.1.0"
!define K "Software\Microsoft\Windows\CurrentVersion\Uninstall\CircuitScopeRepairBench"
Name "${N}"
OutFile "..\out\Repair-Bench-Setup-${V}.exe"
InstallDir "$LOCALAPPDATA\Programs\CircuitScope OBS Repair Bench"
InstallDirRegKey HKCU "${K}" "InstallLocation"
RequestExecutionLevel user
VIProductVersion "${V}.0"
VIAddVersionKey "ProductName" "${N}"
VIAddVersionKey "CompanyName" "CircuitScope"
VIAddVersionKey "FileDescription" "${N} installer"
VIAddVersionKey "FileVersion" "${V}"
VIAddVersionKey "ProductVersion" "${V}"
VIAddVersionKey "LegalCopyright" "CircuitScope, GPL version 3"
SetCompressor /SOLID lzma
!define MUI_ICON "..\app.ico"
!define MUI_UNICON "..\app.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "side.bmp"
!define MUI_FINISHPAGE_RUN "$INSTDIR\RepairBench.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open Repair Bench"
!define MUI_WELCOMEPAGE_TITLE "Install CircuitScope OBS Repair Bench"
!define MUI_WELCOMEPAGE_TEXT "This puts Repair Bench on your PC for you only, so it does not need an administrator.$\r$\n$\r$\nYour repairs are kept in Documents, and updating keeps them.$\r$\n$\r$\nPress Install to start."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "Your repairs, photos and backups stay in Documents. Only the app is removed."
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Section
  nsExec::Exec 'taskkill /F /IM RepairBench.exe'
  Pop $0
  Sleep 700
  RMDir /r "$INSTDIR\wwwroot"
  SetOutPath "$INSTDIR"
  File /r "..\out\app\*"
  CreateShortcut "$SMPROGRAMS\${N}.lnk" "$INSTDIR\RepairBench.exe"
  CreateShortcut "$DESKTOP\Repair Bench.lnk" "$INSTDIR\RepairBench.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${K}" "DisplayName" "${N}"
  WriteRegStr HKCU "${K}" "DisplayVersion" "${V}"
  WriteRegStr HKCU "${K}" "Publisher" "CircuitScope"
  WriteRegStr HKCU "${K}" "DisplayIcon" "$INSTDIR\RepairBench.exe"
  WriteRegStr HKCU "${K}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${K}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${K}" "NoModify" 1
  WriteRegDWORD HKCU "${K}" "NoRepair" 1
SectionEnd
Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM RepairBench.exe'
  Pop $0
  Sleep 700
  IfFileExists "$INSTDIR\RepairBench.exe" 0 +2
  RMDir /r "$INSTDIR"
  Delete "$SMPROGRAMS\${N}.lnk"
  Delete "$DESKTOP\Repair Bench.lnk"
  DeleteRegKey HKCU "${K}"
SectionEnd
