// Abre o app num navegador de verdade, clica como um cliente clicaria e
// guarda as telas em _telas/. Serve para conferir o visual e a responsividade.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.argv[3] || 'http://localhost:3000';
const PASTA = 'D:\\GLBarbearia\\_telas';
const LARGURA = Number(process.argv[2]) || 390;

fs.mkdirSync(PASTA, { recursive: true });

const navegador = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
  defaultViewport: { width: LARGURA, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
});

const pagina = await navegador.newPage();
const erros = [];
pagina.on('pageerror', (e) => erros.push('JS: ' + e.message));
pagina.on('console', (m) => { if (m.type() === 'error') erros.push('console: ' + m.text()); });

const foto = async (nome) => {
  await pagina.screenshot({ path: `${PASTA}\\${nome}.png` });
  const largura = await pagina.evaluate(() =>
    ({ documento: document.documentElement.scrollWidth, janela: window.innerWidth }));
  const estoura = largura.documento > largura.janela;
  console.log(`  ${nome.padEnd(24)} ${largura.documento}px / ${largura.janela}px ${estoura ? '<<< ESTOURA A TELA' : 'ok'}`);
};

console.log(`\n=== TELAS DO CLIENTE (${LARGURA}px) ===`);
await pagina.goto(BASE, { waitUntil: 'networkidle2' });
await pagina.waitForSelector('.servico');
await foto('01-cliente-servicos');

// marca Corte + Barba + Sobrancelha
await pagina.evaluate(() => {
  const nomes = ['Corte', 'Barba', 'Sobrancelha'];
  document.querySelectorAll('.servico').forEach((s) => {
    if (nomes.includes(s.querySelector('b').textContent.trim())) s.click();
  });
});
await new Promise((r) => setTimeout(r, 400));
const total = await pagina.$eval('#valorTotal', (e) => e.textContent);
const resumo = await pagina.$eval('#resumoServicos', (e) => e.textContent);
console.log(`  >> soma automatica: ${resumo} = ${total}`);
await foto('02-cliente-total');

// escolhe o segundo dia da tira e um horario
await pagina.evaluate(() => document.getElementById('btnPrincipal').click());
await new Promise((r) => setTimeout(r, 500));
await pagina.evaluate(() => document.querySelectorAll('.tira-datas .dia')[1].click());
await pagina.waitForSelector('.hora:not(.ocupado)', { timeout: 5000 });
await new Promise((r) => setTimeout(r, 500));
await foto('03-cliente-horarios');

await pagina.evaluate(() => document.querySelector('.hora:not(.ocupado)').click());
await new Promise((r) => setTimeout(r, 600));
await pagina.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await new Promise((r) => setTimeout(r, 400));
await foto('04-cliente-resumo');

// abre a confirmacao
await pagina.evaluate(() => document.getElementById('btnPrincipal').click());
await new Promise((r) => setTimeout(r, 500));
await pagina.type('#campoNome', 'Alessandro');
await pagina.type('#campoTelefone', '75988887777');
await foto('05-cliente-confirmar');

// confirma de verdade
await pagina.evaluate(() => document.getElementById('btnConfirmar').click());
await new Promise((r) => setTimeout(r, 1200));
await foto('06-cliente-sucesso');

const codigo = await pagina.$eval('#sucessoCodigo', (e) => e.textContent).catch(() => '---');
console.log(`  >> agendamento criado com o codigo ${codigo}`);

await pagina.evaluate(() => document.getElementById('btnFechaSucesso').click());
await new Promise((r) => setTimeout(r, 900));
await foto('07-cliente-meus');

console.log(`\n=== TELAS DO DONO (${LARGURA}px) ===`);
await pagina.goto(BASE + '/dono/', { waitUntil: 'networkidle2' });
await foto('08-admin-entrada');

await pagina.type('#campoSenha', 'gl@2026');
await pagina.evaluate(() => document.getElementById('btnEntrar').click());
await pagina.waitForSelector('#numeros .numero', { timeout: 6000 });
await new Promise((r) => setTimeout(r, 900));
await foto('09-admin-hoje');

for (const [pagina_, nome] of [['Servicos', '10-admin-servicos'], ['Horarios', '11-admin-horarios'], ['Ajustes', '12-admin-ajustes'], ['Agenda', '13-admin-agenda']]) {
  await pagina.evaluate((p) => document.querySelector(`.menu-baixo [data-pagina="${p}"]`).click(), pagina_);
  await new Promise((r) => setTimeout(r, 800));
  await foto(nome);
}

console.log('\n=== ERROS DE JAVASCRIPT ===');
console.log(erros.length ? erros.map((e) => '  ' + e).join('\n') : '  nenhum');

await navegador.close();
console.log(`\n  Telas salvas em ${PASTA}\n`);
