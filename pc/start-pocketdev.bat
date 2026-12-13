@echo off
rem Starts PocketDev. Put a shortcut to this file in your Startup folder to run it at login.
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  echo First time setup: making .venv and installing packages...
  py -3 -m venv .venv || python -m venv .venv
  .venv\Scripts\python -m pip install -r requirements.txt
)
.venv\Scripts\python -m pocketdev %*
pause
