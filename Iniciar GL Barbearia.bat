@echo off
chcp 65001 >nul
title GL Barbearia - servidor do aplicativo
cd /d "%~dp0"

echo.
echo  ==========================================
echo    GL BARBEARIA
echo  ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo  [ERRO] O Node.js nao esta instalado nesta maquina.
  echo  Baixe em https://nodejs.org e instale a versao LTS.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo  Primeira vez: instalando o que o app precisa...
  call npm install --no-fund --no-audit
  echo.
)

echo  Abra no computador:
echo     http://localhost:3000          ^(tela do cliente^)
echo     http://localhost:3000/admin.html   ^(painel do dono^)
echo.
echo  Abra no celular ^(mesmo Wi-Fi^):
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do (
  for /f "tokens=* delims= " %%b in ("%%a") do echo     http://%%b:3000
)
echo.
echo  Para desligar o servidor: feche esta janela ou aperte Ctrl+C.
echo.

node server/server.js
pause
