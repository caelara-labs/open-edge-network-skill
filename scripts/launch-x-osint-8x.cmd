@echo off
rem Open Edge Network proof-ledger: one scheduled slot. Credentials are read by run-x-osint-slot.mjs from
rem %%USERPROFILE%%\.caelaralabs\x-osint.env (never echoed); only timestamped status lines reach the log.
setlocal
set "STATE_DIR=%USERPROFILE%\.caelaralabs"
if not exist "%STATE_DIR%" mkdir "%STATE_DIR%"
set "NODE=node"
if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
"%NODE%" "%~dp0run-x-osint-slot.mjs" --live >> "%STATE_DIR%\x-osint.log" 2>&1
endlocal
