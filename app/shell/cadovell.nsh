!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"

!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customPageAfterChangeDir
  Var FolderLabel
  Var PickButton
  Var Page
  Var BrandFont
  Var IconImage
  Var BackButton
  Page custom CadovellPage CadovellValidate
  Function CadovellPage
    !insertmacro MUI_HEADER_TEXT "Cadovell" "Windows  x64    /    完整版    /    ${VERSION}"
    nsDialogs::Create 1018
    Pop $Page
    ${If} $Page == error
      Abort
    ${EndIf}
    SetCtlColors $Page 25272B F8F8F6
    ${NSD_CreateIcon} 2u 10u 28u 26u ""
    Pop $0
    ${NSD_SetIconFromInstaller} $0 $IconImage
    ${NSD_CreateLabel} 34u 10u 251u 24u "唱到哪个词，哪个词就出现"
    Pop $0
    CreateFont $BrandFont "Microsoft YaHei UI" 14 700
    SendMessage $0 ${WM_SETFONT} $BrandFont 1
    SetCtlColors $0 25272B transparent
    ${NSD_CreateLabel} 2u 43u 290u 16u "内置逐词对齐和人声分离组件，无需另下模型"
    Pop $0
    SetCtlColors $0 47494D transparent
    ${NSD_CreateLabel} 2u 61u 290u 16u "建议预留 5 GB 空间，安装完成后自动打开播放器"
    Pop $0
    SetCtlColors $0 47494D transparent
    ${NSD_CreateLabel} 2u 93u 210u 12u "安装位置"
    Pop $0
    SetCtlColors $0 47494D transparent
    ${NSD_CreateLabel} 2u 109u 213u 28u "$INSTDIR"
    Pop $FolderLabel
    SetCtlColors $FolderLabel 47494D transparent
    ${NSD_CreateButton} 218u 102u 75u 21u "更改位置…"
    Pop $PickButton
    ${NSD_OnClick} $PickButton CadovellPick
    ${If} $perUserInstallationFolder != ""
      ShowWindow $PickButton ${SW_HIDE}
    ${EndIf}
    GetDlgItem $BackButton $HWNDPARENT 3
    ShowWindow $BackButton ${SW_HIDE}
    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $0 ${WM_SETTEXT} 0 "STR:一键安装"
    nsDialogs::Show
    ${NSD_FreeIcon} $IconImage
  FunctionEnd
  Function CadovellPick
    Pop $0
    nsDialogs::SelectFolderDialog "选择 Cadovell 的安装位置" "$LOCALAPPDATA"
    Pop $0
    ${If} $0 == error
      Return
    ${EndIf}
    ${GetFileName} "$0" $1
    ${If} $1 != "Cadovell"
      StrCpy $0 "$0\Cadovell"
    ${EndIf}
    ${If} ${FileExists} "$0\*.*"
      MessageBox MB_ICONEXCLAMATION "该目录已存在，请换一个位置，以免覆盖已有文件。"
      Return
    ${EndIf}
    StrCpy $INSTDIR $0
    ${NSD_SetText} $FolderLabel "$INSTDIR"
  FunctionEnd
  Function CadovellValidate
    ClearErrors
    CreateDirectory "$INSTDIR"
    GetTempFileName $0 "$INSTDIR"
    ${If} ${Errors}
      MessageBox MB_ICONEXCLAMATION "无法写入该位置，请选择可写的文件夹。"
      Abort
    ${EndIf}
    Delete "$0"
  FunctionEnd
  !define MUI_PAGE_HEADER_TEXT "正在安装 Cadovell"
  !define MUI_PAGE_HEADER_SUBTEXT "正在准备播放器和本机音频组件，请稍候"
!macroend

!macro customFinishPage
  AutoCloseWindow true
!macroend

!macro customInstall
  ${IfNot} ${Silent}
    HideWindow
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
  ${EndIf}
!macroend
