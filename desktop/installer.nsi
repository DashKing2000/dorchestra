; D’Orchestra for Windows: the installer (built on Linux with makensis; see ../build_desktop.sh)
Unicode true
!include "MUI2.nsh"
!define APPNAME "D’Orchestra"
!define EXE "DOrchestra.exe"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\DOrchestra"
!ifndef VERSION
  !define VERSION "0.0.0"
!endif
Name "${APPNAME}"
OutFile "dist\DOrchestra-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\DOrchestra"
InstallDirRegKey HKCU "Software\DOrchestra" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "${APPNAME} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "FileDescription" "${APPNAME} installer"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "CompanyName" "Dominion AI Consult & Works"
VIAddVersionKey "LegalCopyright" "Dominion AI Consult & Works"

!define MUI_ICON "build\icon.ico"
!define MUI_UNICON "build\icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Welcome to ${APPNAME}"
!define MUI_WELCOMEPAGE_TEXT "This installs ${APPNAME} ${VERSION}, a music player for the songs on your PC.$\r$\n$\r$\nIt finds the music on your PC by itself, works without internet, and has a built-in browser.$\r$\n$\r$\nClick Next to continue."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Open ${APPNAME} now"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

!macro Assoc EXT
  WriteRegStr HKCU "Software\Classes\.${EXT}\OpenWithProgids" "DOrchestra.Audio" ""
  WriteRegStr HKCU "Software\Classes\Applications\${EXE}\SupportedTypes" ".${EXT}" ""
!macroend
!macro UnAssoc EXT
  DeleteRegValue HKCU "Software\Classes\.${EXT}\OpenWithProgids" "DOrchestra.Audio"
!macroend

Section "Install"
  nsExec::Exec 'taskkill /f /im ${EXE}'
  Sleep 400
  SetOutPath "$INSTDIR"
  File /r "dist\win-unpacked\*"
  File "build\icon.ico"
  WriteUninstaller "$INSTDIR\Uninstall ${APPNAME}.exe"
  CreateShortCut "$SMPROGRAMS\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\icon.ico" 0
  CreateShortCut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\icon.ico" 0
  WriteRegStr HKCU "Software\DOrchestra" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${REGKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REGKEY}" "Publisher" "Dominion AI Consult & Works"
  WriteRegStr HKCU "${REGKEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Uninstall ${APPNAME}.exe"'
  WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${REGKEY}" "EstimatedSize" 380000
  ; "Open with D’Orchestra" for songs in File Explorer
  WriteRegStr HKCU "Software\Classes\DOrchestra.Audio" "" "Song"
  WriteRegStr HKCU "Software\Classes\DOrchestra.Audio\DefaultIcon" "" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Classes\DOrchestra.Audio\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\${EXE}" "FriendlyAppName" "${APPNAME}"
  WriteRegStr HKCU "Software\Classes\Applications\${EXE}\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  !insertmacro Assoc mp3
  !insertmacro Assoc m4a
  !insertmacro Assoc aac
  !insertmacro Assoc flac
  !insertmacro Assoc ogg
  !insertmacro Assoc opus
  !insertmacro Assoc wav
  !insertmacro Assoc wma
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /f /im ${EXE}'
  Sleep 400
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  Delete "$DESKTOP\${APPNAME}.lnk"
  RMDir /r "$INSTDIR"
  !insertmacro UnAssoc mp3
  !insertmacro UnAssoc m4a
  !insertmacro UnAssoc aac
  !insertmacro UnAssoc flac
  !insertmacro UnAssoc ogg
  !insertmacro UnAssoc opus
  !insertmacro UnAssoc wav
  !insertmacro UnAssoc wma
  DeleteRegKey HKCU "Software\Classes\DOrchestra.Audio"
  DeleteRegKey HKCU "Software\Classes\Applications\${EXE}"
  DeleteRegKey HKCU "${REGKEY}"
  DeleteRegKey HKCU "Software\DOrchestra"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
