; Keep both the executable and selected file quoted when installed under a path with spaces.
!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\ORGANISATION V3 Image\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" --image-viewer "%1"'
!macroend
