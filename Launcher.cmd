@echo off
setlocal
if not exist "%~dp0lib\verovio-toolkit-wasm.js" (
  echo First run: install the pinned Verovio renderer with python setup.py
  pause
  exit /b 1
)
start "" "%~dp0PianoStudio.html"
