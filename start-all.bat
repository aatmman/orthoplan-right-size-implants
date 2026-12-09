@echo off
REM ============================================================
REM  OrthoPlan - Right-Size Implants  ::  Full Stack Launcher
REM  CPU-only. No CUDA required.
REM    1) Python FastAPI geometry service  -> http://127.0.0.1:8001
REM    2) Node API gateway + SQLite        -> http://127.0.0.1:4000
REM    3) Vite React frontend              -> http://localhost:5173
REM ============================================================

setlocal
set ROOT=%~dp0..
pushd %ROOT%

echo ============================================================
echo  Starting OrthoPlan full stack (CPU mode)
echo ============================================================
echo.

REM --- 1. Python geometry service -------------------------------------
echo [1/3] Starting Python FastAPI geometry service on :8001 ...
start "OrthoPlan Geometry (Python)" /min cmd /c "cd /d ""%ROOT%"" && python -m uvicorn core.api:app --host 127.0.0.1 --port 8001 > ""%ROOT%\..\orthoplan-geometry.log"" 2>&1"
timeout /t 6 /nobreak >nul

REM --- 2. Node API gateway ---------------------------------------------
echo [2/3] Starting Node API gateway on :4000 ...
start "OrthoPlan API Gateway (Node)" /min cmd /c "cd /d ""%ROOT%\backend"" && npm start > ""%ROOT%\..\orthoplan-gateway.log"" 2>&1"
timeout /t 4 /nobreak >nul

REM --- 3. Vite frontend -------------------------------------------------
echo [3/3] Starting Vite frontend on :5173 ...
start "OrthoPlan Frontend (Vite)" /min cmd /c "cd /d ""%ROOT%\frontend"" && npm run dev > ""%ROOT%\..\orthoplan-frontend.log"" 2>&1"
timeout /t 5 /nobreak >nul

echo.
echo ============================================================
echo  All services launching.
echo.
echo    Frontend  :  http://localhost:5173
echo    API       :  http://127.0.0.1:4000/api/health
echo    Geometry  :  http://127.0.0.1:8001/health
echo.
echo  Logs: orthoplan-frontend.log / orthoplan-gateway.log / orthoplan-geometry.log
echo ============================================================
popd
endlocal
