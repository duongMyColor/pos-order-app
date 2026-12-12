@echo off
rem PRN-07: tu chay Print Bridge khi bat may (Windows). Dat file nay canh print-bridge.exe roi chay 1 lan.
rem Tao loi tat trong thu muc Startup cua nguoi dung hien tai; go bo: xoa file PrintBridge.cmd trong shell:startup.
setlocal
set "EXE=%~dp0print-bridge.exe"
if not exist "%EXE%" (
  echo Khong tim thay %EXE%
  exit /b 1
)
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
> "%STARTUP%\PrintBridge.cmd" (
  echo @echo off
  echo cd /d "%~dp0"
  echo start "" /min "%EXE%" run
)
echo Da cai tu chay: %STARTUP%\PrintBridge.cmd
endlocal
