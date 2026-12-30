!include "nsDialogs.nsh"

; 安装目录和作品目录独立。升级不修改用户当前的工作区。
!macro customPageAfterChangeDir
  Var SoundRippleData
  Var SoundRipplePathField
  Page custom SoundRipplePage

  Function SoundRipplePage
    IfFileExists "$APPDATA\SoundRipple\settings.sqlite" skip
    IfFileExists "$APPDATA\SoundRipple\workspace\soundripple.sqlite" skip
    !insertmacro MUI_HEADER_TEXT "创作数据位置" "为作品库、音色、工程和成品选择独立的工作目录。"
    nsDialogs::Create 1018
    Pop $0
    StrCmp $0 error skip
    ${NSD_CreateLabel} 0 8u 100% 26u "建议使用空间充足的本地磁盘。请选择空文件夹，首次启动时可再次确认或修改。"
    Pop $0
    ${NSD_CreateText} 0 46u 73% 14u "$SoundRippleData"
    Pop $SoundRipplePathField
    SendMessage $SoundRipplePathField ${EM_SETREADONLY} 1 0
    ${NSD_CreateButton} 75% 45u 25% 16u "选择目录…"
    Pop $0
    ${NSD_OnClick} $0 SoundRippleBrowse
    ${NSD_CreateLabel} 0 80u 100% 26u "留空将在首次启动时选择。不建议将作品放入程序安装目录。"
    Pop $0
    nsDialogs::Show
    Return
    skip:
    Abort
  FunctionEnd

  Function SoundRippleBrowse
    Pop $0
    nsDialogs::SelectFolderDialog "选择创作数据目录" "$SoundRippleData"
    Pop $0
    StrCmp $0 error done
    StrCpy $SoundRippleData $0
    ${NSD_SetText} $SoundRipplePathField "$SoundRippleData"
    done:
  FunctionEnd
!macroend

!macro customInstall
  !ifndef BUILD_UNINSTALLER
    StrCmp $SoundRippleData "" doneWorkspace
    SetShellVarContext current
    CreateDirectory "$APPDATA\SoundRipple"
    FileOpen $0 "$APPDATA\SoundRipple\installer-workspace.txt" w
    IfErrors restoreWorkspaceContext
    FileWriteUTF16LE $0 "$SoundRippleData"
    FileClose $0
    restoreWorkspaceContext:
    ${If} $installMode == "all"
      SetShellVarContext all
    ${EndIf}
    doneWorkspace:
  !endif
!macroend
