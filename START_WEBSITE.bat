@echo off
setlocal
cd /d "%~dp0"

set "PYTHON=%~dp0.venv\Scripts\python.exe"
if not exist "%PYTHON%" set "PYTHON=%~dp0venv\Scripts\python.exe"
set "USE_LAUNCHER=0"
if not exist "%PYTHON%" (
  where py >nul 2>nul
  if errorlevel 1 goto missing_python
  py -3 -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>nul
  if errorlevel 1 goto missing_python
  set "USE_LAUNCHER=1"
) else (
  "%PYTHON%" -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>nul
  if errorlevel 1 (
    echo The project virtual environment needs Python 3.11 or newer for the patched Pillow release.
    echo Rebuild it with: py -3.12 -m venv .venv
    pause
    exit /b 1
  )
)

echo Starting Nisar's Frame Collection at http://127.0.0.1:8001/
echo Keep this console open for server logs. Press Ctrl+C to stop the server.
start "" /min powershell.exe -NoProfile -WindowStyle Hidden -Command "$url='http://127.0.0.1:8001/'; for($i=0;$i -lt 60;$i++){try{$r=Invoke-WebRequest -Uri $url -Method Get -TimeoutSec 2 -UseBasicParsing;if($r.StatusCode -lt 500){Start-Process $url;exit}}catch{};Start-Sleep -Seconds 1}"
if "%USE_LAUNCHER%"=="1" (
  py -3 manage.py runserver 127.0.0.1:8001
) else (
  "%PYTHON%" manage.py runserver 127.0.0.1:8001
)
pause
exit /b %ERRORLEVEL%

:missing_python
echo Python 3.11 or newer is required. Install it, create .venv, and run pip install -r requirements.txt.
pause
exit /b 1
