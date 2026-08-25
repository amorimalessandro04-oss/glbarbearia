// ---------------------------------------------------------------------------
// O app de verdade agora mora na Cloudflare. Os endereços antigos do GitHub
// Pages continuam de pé, mas só para levar quem já os tem até o novo lugar —
// assim nenhum link que já foi mandado para um cliente deixa de funcionar.
//
//   node tools/gerar-redirecionamento.js
// ---------------------------------------------------------------------------
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(RAIZ, 'docs');
const NOVO = 'https://glbarbearia.pages.dev';

function pagina({ titulo, destino, subindo }) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titulo}</title>
<meta http-equiv="refresh" content="0; url=${destino}">
<link rel="canonical" href="${destino}">
<link rel="icon" href="${subindo}img/favicon-32.png" sizes="32x32">
<style>
  body {
    margin: 0; min-height: 100vh;
    display: grid; place-items: center;
    background: #0b0b0d; color: #f2f2f5;
    font-family: 'Segoe UI', system-ui, -apple-system, Roboto, Arial, sans-serif;
    text-align: center; padding: 24px;
  }
  img { width: 100%; max-width: 280px; border-radius: 14px; background: #dad9d5; padding: 8px 12px; }
  p { color: #9a9aa8; line-height: 1.6; max-width: 34ch; }
  a {
    display: inline-block; margin-top: 8px; padding: 14px 22px;
    background: linear-gradient(180deg, #f0d060, #d4af37);
    color: #1a1509; font-weight: 800; border-radius: 12px; text-decoration: none;
  }
</style>
</head>
<body>
  <div>
    <img src="${subindo}img/logo.jpg" alt="GL Barbearia">
    <p>O aplicativo mudou de endereço. Estamos te levando para o novo — se não for sozinho, é só tocar no botão.</p>
    <a href="${destino}">Abrir o aplicativo</a>
  </div>
</body>
</html>
`;
}

fs.mkdirSync(path.join(DOCS, 'dono'), { recursive: true });
fs.writeFileSync(path.join(DOCS, 'index.html'),
  pagina({ titulo: 'GL Barbearia', destino: `${NOVO}/`, subindo: '' }), 'utf8');
fs.writeFileSync(path.join(DOCS, 'dono', 'index.html'),
  pagina({ titulo: 'GL Barbearia — painel do dono', destino: `${NOVO}/dono/`, subindo: '../' }), 'utf8');

// o que existia da versão de demonstração sai de cena
for (const sobra of ['app.webmanifest', 'sw.js', path.join('dono', 'painel.webmanifest')]) {
  fs.rmSync(path.join(DOCS, sobra), { force: true });
}

console.log(`\n  Endereços antigos agora levam para ${NOVO}\n`);
