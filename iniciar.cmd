@echo off
rem Dois cliques aqui liga o Cognita inteiro. Feche esta janela (ou Ctrl+C) para desligar.
title Cognita AI
cd /d "%~dp0"
node scripts\dev.mjs
echo.
pause
