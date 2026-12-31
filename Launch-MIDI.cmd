@echo off
setlocal
if not exist "%~dp0lib\verovio-toolkit-wasm.js" (
  echo First run: install the pinned Verovio renderer with python setup.py
  pause
  exit /b 1
)
where py >nul 2>nul
if not errorlevel 1 (
  py -3 "%~dp0local_midi.py"
  exit /b
)
where python >nul 2>nul
if not errorlevel 1 (
  python "%~dp0local_midi.py"
  exit /b
)
echo Python 3 was not found. Open PianoStudio.html directly in Edge or Chrome.
start "" "%~dp0PianoStudio.html"
pause
