@echo off
echo Starting StockPad...
cd /d "%~dp0"
start "" http://localhost:3000
npm run start
pause