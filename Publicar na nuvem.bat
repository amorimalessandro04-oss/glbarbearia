@echo off
chcp 65001 >nul
title GL Barbearia - publicar na nuvem
cd /d "%~dp0"

echo.
echo  ==========================================
echo    PUBLICAR A GL BARBEARIA NA NUVEM
echo  ==========================================
echo.
echo  Isto coloca o app no ar de verdade, com banco compartilhado:
echo  o agendamento que o cliente fizer aparece no painel do dono,
echo  em qualquer celular.
echo.
echo  Na primeira vez o navegador vai abrir para voce entrar na
echo  Cloudflare. E gratis e nao pede cartao.
echo.
pause

node tools/publicar-nuvem.js

echo.
pause
