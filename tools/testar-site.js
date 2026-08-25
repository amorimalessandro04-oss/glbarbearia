// Testa o site estático como o dono da barbearia vai usar: agenda pela tela do
// cliente e confere se o horário aparece na fila do painel (mesmo aparelho).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const DOCS = 'D:\\GLBarbearia\\docs';
const PORTA = 3102;
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };

const servidor = http.createServer((req, res) => {
  let caminho = path.join(DOCS, decodeURIComponent(req.url.split('?')[0]));
  if (fs.existsSync(caminho) && fs.statSync(caminho).isDirectory()) caminho = path.join(caminho, 'index.html');
  let conteudo = null;
  try { conteudo = fs.readFileSync(caminho); } catch { /* inexistente */ }
  if (!conteudo) return res.writeHead(404).end('nao achei');
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(caminho)] || 'text/plain' });
  res.end(conteudo);
});
await new Promise((r) => servidor.listen(PORTA, r));

const navegador = await puppeteer.launch({
  executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
  defaultViewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
});
const pagina = await navegador.newPage();
const erros = [];
pagina.on('pageerror', (e) => erros.push('JS: ' + e.message));
pagina.on('console', (m) => { if (m.type() === 'error') erros.push('console: ' + m.text()); });
pagina.on('dialog', async (d) => d.accept());

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (c, t) => console.log(`  ${c ? '[OK]  ' : '[FALHA]'} ${t}`);
const foto = (n) => pagina.screenshot({ path: `D:\\GLBarbearia\\_telas\\site-${n}.png` });
const base = process.argv[2] || `http://localhost:${PORTA}`;

console.log('\n=== TELA DO CLIENTE ===');
await pagina.goto(`${base}/`, { waitUntil: 'networkidle2' });
await pagina.waitForSelector('.servico');
await pausa(400);

const logo = await pagina.evaluate(() => {
  const img = document.querySelector('.banner-logo');
  const caixa = img.getBoundingClientRect();
  return {
    carregou: img.complete && img.naturalWidth > 0,
    ocupa: Math.round(100 * Math.min(caixa.width, caixa.height * (img.naturalWidth / img.naturalHeight)) / window.innerWidth),
  };
});
ok(logo.carregou && logo.ocupa > 80, `logo aparece ocupando ${logo.ocupa}% da largura`);
ok((await pagina.$$('.servico')).length === 8, 'oito serviços na lista');

await pagina.evaluate(() => {
  const querem = ['Corte', 'Barba'];
  document.querySelectorAll('.servico').forEach((s) => {
    if (querem.includes(s.querySelector('b').textContent.trim())) s.click();
  });
});
await pausa(400);
ok((await pagina.$eval('#valorTotal', (e) => e.textContent)).includes('45'), 'total somado: Corte + Barba = R$ 45,00');

await pagina.click('#btnPrincipal');
await pausa(500);
await pagina.evaluate(() => document.querySelectorAll('.tira-datas .dia')[1].click());
await pagina.waitForSelector('.hora:not(.ocupado)');
await pausa(400);
const horaEscolhida = await pagina.evaluate(() => {
  const h = document.querySelector('.hora:not(.ocupado)');
  h.click();
  return h.textContent.trim();
});
await pausa(400);
await pagina.click('#btnPrincipal');
await pausa(400);
await pagina.type('#campoNome', 'Cliente Teste');
await pagina.type('#campoTelefone', '75991234567');
await pagina.click('#btnConfirmar');
await pausa(1000);
const codigo = await pagina.$eval('#sucessoCodigo', (e) => e.textContent.trim());
ok(/^[A-Z0-9]{6}$/.test(codigo), `agendou às ${horaEscolhida}, código ${codigo}`);
await foto('01-cliente');

ok(await pagina.$('.rodape-demo a[href="dono/"]') !== null, 'rodapé leva ao painel do dono');

console.log('\n=== PAINEL DO DONO (outro endereço) ===');
await pagina.goto(`${base}/dono/`, { waitUntil: 'networkidle2' });
await pausa(500);
ok(await pagina.$('#telaEntrada') !== null, 'painel pede senha');
const avisoSenha = await pagina.$eval('.senha-demo', (e) => e.textContent).catch(() => '');
ok(avisoSenha.includes('gl@2026'), 'a senha da demonstração aparece na tela de entrada');
await foto('02-login-dono');

await pagina.type('#campoSenha', 'gl@2026');
await pagina.click('#btnEntrar');
await pagina.waitForSelector('#filaHoje .agendamento', { timeout: 8000 });
await pausa(700);

const fila = await pagina.$$eval('#filaHoje .agendamento .nome', (e) => e.map((x) => x.textContent.trim()));
ok(fila.length >= 3, `fila de hoje: ${fila.join(', ')}`);
await foto('03-painel');

// o agendamento feito na outra página tem de estar guardado no mesmo aparelho
const achou = await pagina.evaluate((cod) => {
  const banco = JSON.parse(localStorage.getItem('gl_demo_banco') || '{}');
  return (banco.agendamentos || []).some((a) => a.codigo === cod);
}, codigo);
ok(achou, `o agendamento ${codigo} feito na tela do cliente chegou ao painel`);

await pagina.evaluate(() => document.querySelector('#filaHoje [data-acao="iniciar"]').click());
await pausa(900);
ok(await pagina.$eval('#balaoNotificacao', (e) => e.classList.contains('mostra')), 'aviso do próximo cliente disparou');
await foto('04-notificacao');

// endereços que começam com "/" sairiam da pasta do projeto no GitHub Pages
const absolutos = await pagina.evaluate(() => [...document.querySelectorAll('[href^="/"], [src^="/"]')]
  .map((e) => e.getAttribute('href') || e.getAttribute('src')));
ok(absolutos.length === 0, absolutos.length ? `links que saem do projeto: ${absolutos.join(', ')}` : 'nenhum link aponta para fora da pasta do projeto');

console.log('\n=== ERROS DE JAVASCRIPT ===');
console.log(erros.length ? erros.map((e) => '  ' + e).join('\n') : '  nenhum');

await navegador.close();
servidor.close();
console.log('');
