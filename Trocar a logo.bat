@echo off
chcp 65001 >nul
title GL Barbearia - trocar a logo
cd /d "%~dp0"

echo.
echo  ==========================================
echo    TROCAR A LOGO DO APLICATIVO
echo  ==========================================
echo.
echo  Arraste o arquivo da logo para esta janela e aperte ENTER.
echo  (aceita PNG, JPG ou WEBP)
echo.

set /p ARQUIVO="  Arquivo da logo: "
set ARQUIVO=%ARQUIVO:"=%

if not exist "%ARQUIVO%" (
  echo.
  echo  [ERRO] Nao encontrei esse arquivo.
  pause
  exit /b 1
)

node tools/aplicar-logo.js "%ARQUIVO%"
pause
