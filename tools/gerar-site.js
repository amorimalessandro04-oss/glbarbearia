// ---------------------------------------------------------------------------
// Monta o site estático que vai para o GitHub Pages, com DOIS endereços:
//
//   docs/index.html       -> tela do cliente
//   docs/dono/index.html  -> painel do dono
//
// As duas páginas moram no mesmo endereço, então dividem os mesmos dados no
// aparelho de quem abre: o que o cliente marcar aparece na fila do dono.
// O servidor é trocado pela camada de tools/demo-api.js.
//
//   node tools/gerar-site.js
// ---------------------------------------------------------------------------
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.join(__dirname, '..');
const DOCS = path.join(RAIZ, 'docs');
const publico = (...p) => path.join(RAIZ, 'public', ...p);
const ler = (caminho) => fs.readFileSync(caminho, 'utf8');

// ------------------------------ preparo ------------------------------------
/** Miolo do <body>, sem as tags <script>. `subindo` ajusta os caminhos. */
function corpoDe(arquivo, subindo = '') {
  const html = ler(arquivo);
  const corpo = html.slice(html.indexOf('<body>') + 6, html.lastIndexOf('</body>'));
  return corpo
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/(src|href)="\/img\//g, `$1="${subindo}img/`)
    // no GitHub Pages o site mora numa subpasta: um href="/" sairia do projeto
    .replace(/href="\/"/g, `href="${subindo || './'}"`)
    .trim();
}

const semImports = (js) => js.replace(/^import\s*\{[\s\S]*?\}\s*from\s*'[^']+';\s*$/gm, '').trim();

function comumParaSite() {
  let js = ler(publico('js', 'comum.js'));
  js = js.replace(/\/\/ <<<demo:api>>>[\s\S]*?\/\/ <<<\/demo:api>>>/g, '');
  js = js.replace(/\/\/ <<<demo:sw>>>[\s\S]*?\/\/ <<<\/demo:sw>>>/g, '');
  js = js.replace(/^export\s+/gm, '');
  return js.trim();
}

// ---------------------- pedaços comuns às duas páginas ----------------------
const ESTILO_SITE = `
/* ---- o aviso que o cliente veria no celular ---- */
#balaoNotificacao {
  position: fixed;
  top: 8px;
  left: 50%;
  transform: translateX(-50%) translateY(-140%);
  z-index: 200;
  width: min(94vw, 440px);
  transition: transform .35s cubic-bezier(.2, .9, .3, 1.2);
  pointer-events: none;
}
#balaoNotificacao.mostra { transform: translateX(-50%) translateY(0); pointer-events: auto; }
#balaoNotificacao .balao {
  display: flex;
  gap: 11px;
  background: #1e1e24;
  border: 1px solid #33333d;
  border-radius: 16px;
  padding: 12px 14px;
  box-shadow: 0 12px 34px rgba(0, 0, 0, .6);
  cursor: pointer;
}
#balaoNotificacao img { width: 40px; height: 40px; border-radius: 10px; object-fit: cover; background: var(--fundo-logo); flex: 0 0 40px; }
#balaoNotificacao .texto { min-width: 0; }
#balaoNotificacao b { display: block; font-size: .92rem; }
#balaoNotificacao p { margin: 3px 0 4px; font-size: .84rem; color: #c9c9d4; line-height: 1.4; }
#balaoNotificacao small { color: var(--texto-fraco); font-size: .7rem; }

/* ---- rodapé da versão de demonstração ---- */
.rodape-demo {
  border-top: 1px solid var(--linha);
  background: #101014;
  padding: 16px 16px calc(20px + var(--base-segura));
  text-align: center;
  font-size: .78rem;
  color: var(--texto-fraco);
  line-height: 1.6;
}
.rodape-demo .acoes { display: flex; justify-content: center; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
.rodape-demo a, .rodape-demo button {
  border: 1px solid var(--linha);
  background: none;
  color: var(--texto-fraco);
  border-radius: 9px;
  padding: 8px 12px;
  font-size: .78rem;
  font-weight: 600;
  cursor: pointer;
  text-decoration: none;
}
.senha-demo {
  margin-top: 14px;
  font-size: .78rem;
  color: var(--dourado);
  background: rgba(212, 175, 55, .1);
  border: 1px solid rgba(212, 175, 55, .3);
  border-radius: 9px;
  padding: 9px 12px;
}
`;

const AVISOS_DEMO = `
async function registrarSW() {
  if (!('serviceWorker' in navigator)) return null;
  try { return await navigator.serviceWorker.register(SW_AQUI); } catch { return null; }
}
const pushLigado = () => localStorage.getItem('gl_demo_push') === '1';
async function ativarNotificacoes() {
  try {
    if (window.Notification && Notification.permission === 'default') await Notification.requestPermission();
  } catch { /* alguns navegadores bloqueiam o pedido */ }
  localStorage.setItem('gl_demo_push', '1');
  mostrarBalao('Avisos ligados ✅', 'É assim que o aviso vai chegar quando a sua vez estiver chegando.');
  return { ok: true };
}
function ligarBotaoReiniciar() {
  const botao = document.getElementById('btnReiniciar');
  if (botao) botao.addEventListener('click', () => {
    if (confirm('Apagar os agendamentos de teste e voltar ao começo?')) zerarDemo();
  });
}
`;

/** Monta uma página completa (HTML + CSS + JS num arquivo só). */
function montarPagina({ titulo, descricao, corpo, telaJS, subindo, rodape, manifest }) {
  const bundle = [
    ler(path.join(__dirname, 'demo-api.js')),
    comumParaSite(),
    AVISOS_DEMO.replace('SW_AQUI', JSON.stringify(`${subindo}sw.js`)),
    '(function () {',
    telaJS,
    '})();',
    'ligarBotaoReiniciar();',
    `window.GL_LOGO = ${JSON.stringify(`${subindo}img/logo.jpg`)};`,
  ].join('\n\n');

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${titulo}</title>
<meta name="description" content="${descricao}">
<meta name="theme-color" content="#0b0b0d">
<link rel="manifest" href="${manifest}">
<link rel="icon" href="${subindo}img/favicon-32.png" sizes="32x32">
<link rel="apple-touch-icon" href="${subindo}img/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="${titulo}">
<meta name="mobile-web-app-capable" content="yes">
<style>
${ler(publico('css', 'estilo.css'))}
${ESTILO_SITE}
</style>
</head>
<body>

${corpo}

<div id="balaoNotificacao"></div>

<div class="rodape-demo">
${rodape}
</div>

<script>
${bundle}
</script>
</body>
</html>
`;
}

// --------------------------------- páginas ---------------------------------
const paginaCliente = montarPagina({
  titulo: 'GL Barbearia',
  descricao: 'Agende seu corte na GL Barbearia: marque os serviços, veja o total e acompanhe a fila.',
  corpo: corpoDe(publico('index.html'), ''),
  telaJS: semImports(ler(publico('js', 'app.js'))),
  subindo: '',
  manifest: 'app.webmanifest',
  rodape: `  Versão de demonstração · os agendamentos ficam guardados neste aparelho.
  <div class="acoes">
    <a href="dono/">Ver o painel do dono</a>
    <button id="btnReiniciar">Reiniciar a demonstração</button>
  </div>`,
});

const paginaDono = montarPagina({
  titulo: 'GL Barbearia — painel do dono',
  descricao: 'Painel da GL Barbearia: fila do dia, serviços, preços e horários.',
  // numa demonstração a senha tem de estar à mão, senão a pessoa trava no login
  corpo: corpoDe(publico('admin.html'), '../').replace(
    '<button class="btn ouro largo" id="btnEntrar">Entrar</button>',
    '<button class="btn ouro largo" id="btnEntrar">Entrar</button>\n'
    + '    <div class="senha-demo">Senha desta demonstração: <b>gl@2026</b></div>',
  ),
  telaJS: semImports(ler(publico('js', 'admin.js'))),
  subindo: '../',
  manifest: 'painel.webmanifest',
  rodape: `  Versão de demonstração · o que você fizer aqui fica neste aparelho.
  <div class="acoes">
    <a href="../">Ver a tela do cliente</a>
    <button id="btnReiniciar">Reiniciar a demonstração</button>
  </div>`,
});

// ------------------------------- manifestos --------------------------------
const manifesto = (nome, curto, inicio, icones) => JSON.stringify({
  name: nome,
  short_name: curto,
  start_url: inicio,
  scope: inicio,
  display: 'standalone',
  orientation: 'portrait',
  background_color: '#0b0b0d',
  theme_color: '#0b0b0d',
  lang: 'pt-BR',
  icons: [
    { src: `${icones}img/icone-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: `${icones}img/icone-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: `${icones}img/icone-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}, null, 2);

// service worker: deixa o app abrir instalado e sem internet
const SW = `const VERSAO = 'gl-site-v1';
self.addEventListener('install', (e) => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((c) => Promise.all(c.filter((n) => n !== VERSAO).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()),
));
self.addEventListener('fetch', (evento) => {
  if (evento.request.method !== 'GET') return;
  evento.respondWith(
    fetch(evento.request)
      .then((resposta) => {
        const copia = resposta.clone();
        caches.open(VERSAO).then((cache) => cache.put(evento.request, copia));
        return resposta;
      })
      .catch(() => caches.match(evento.request).then((r) => r || caches.match('./'))),
  );
});
`;

// -------------------------------- gravação ---------------------------------
fs.rmSync(DOCS, { recursive: true, force: true });
fs.mkdirSync(path.join(DOCS, 'dono'), { recursive: true });
fs.mkdirSync(path.join(DOCS, 'img'), { recursive: true });

fs.writeFileSync(path.join(DOCS, 'index.html'), paginaCliente, 'utf8');
fs.writeFileSync(path.join(DOCS, 'dono', 'index.html'), paginaDono, 'utf8');
fs.writeFileSync(path.join(DOCS, 'app.webmanifest'), manifesto('GL Barbearia', 'GL Barbearia', './', ''), 'utf8');
fs.writeFileSync(path.join(DOCS, 'dono', 'painel.webmanifest'), manifesto('GL Painel do dono', 'GL Painel', './', '../'), 'utf8');
fs.writeFileSync(path.join(DOCS, 'sw.js'), SW, 'utf8');
fs.writeFileSync(path.join(DOCS, '.nojekyll'), '', 'utf8'); // o GitHub Pages não precisa processar nada

for (const arquivo of fs.readdirSync(publico('img'))) {
  fs.copyFileSync(publico('img', arquivo), path.join(DOCS, 'img', arquivo));
}

const tamanho = (p) => (fs.statSync(p).size / 1024).toFixed(0);
console.log('\n  site gerado em docs/');
console.log(`    index.html        ${tamanho(path.join(DOCS, 'index.html'))} KB   (tela do cliente)`);
console.log(`    dono/index.html   ${tamanho(path.join(DOCS, 'dono', 'index.html'))} KB   (painel do dono)`);
console.log(`    img/              ${fs.readdirSync(path.join(DOCS, 'img')).length} arquivos\n`);
