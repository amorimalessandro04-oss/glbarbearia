// Enche a fila de hoje, fotografa o painel do dono em acao e depois limpa tudo.
import puppeteer from 'puppeteer-core';

const BASE = 'http://localhost:3000';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PASTA = 'D:\\GLBarbearia\\_telas';
const LARGURA = Number(process.argv[2]) || 360;

const chamar = async (caminho, opcoes = {}) => {
  const r = await fetch(BASE + caminho, {
    ...opcoes,
    headers: { 'Content-Type': 'application/json', ...(opcoes.headers || {}) },
    body: opcoes.corpo ? JSON.stringify(opcoes.corpo) : undefined,
  });
  return { status: r.status, dados: await r.json().catch(() => ({})) };
};

const config = (await chamar('/api/config')).dados;
const id = (nome) => config.servicos.find((s) => s.nome === nome).id;
const { token } = (await chamar('/api/admin/login', { method: 'POST', corpo: { senha: 'gl@2026' } })).dados;
const cabecalho = { Authorization: `Bearer ${token}` };

const fila = [
  { nome: 'Marcos Andrade', telefone: '75988881111', hora: '09:00', servicos: [id('Corte')] },
  { nome: 'Rafael Nunes', telefone: '75988882222', hora: '09:30', servicos: [id('Corte'), id('Barba')] },
  { nome: 'Diego Alves', telefone: '75988883333', hora: '10:30', servicos: [id('Corte'), id('Sobrancelha'), id('Pigmentação')] },
  { nome: 'Wesley Cruz', telefone: '75988884444', hora: '11:00', servicos: [id('Pezinho')] },
];

const criados = [];
for (const cliente of fila) {
  const r = await chamar('/api/admin/agendamentos', {
    method: 'POST', headers: cabecalho,
    corpo: { ...cliente, data: config.hoje, observacao: cliente.nome === 'Rafael Nunes' ? 'máquina 2 nas laterais' : '' },
  });
  criados.push(r.dados.agendamento);
}
// coloca o primeiro na cadeira para a tela mostrar os dois estados
await chamar(`/api/admin/agendamentos/${criados[0].id}/iniciar`, { method: 'POST', headers: cabecalho, corpo: {} });

const navegador = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
  defaultViewport: { width: LARGURA, height: 800, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
});
const pagina = await navegador.newPage();
const erros = [];
pagina.on('pageerror', (e) => erros.push(e.message));

await pagina.goto(BASE + '/admin.html', { waitUntil: 'networkidle2' });
await pagina.evaluate((t) => localStorage.setItem('gl_token', t), token);
await pagina.reload({ waitUntil: 'networkidle2' });
await pagina.waitForSelector('.agendamento', { timeout: 8000 });
await new Promise((r) => setTimeout(r, 700));

const largura = await pagina.evaluate(() => ({ d: document.documentElement.scrollWidth, j: window.innerWidth }));
console.log(`  largura ${largura.d}px / ${largura.j}px ${largura.d > largura.j ? '<<< ESTOURA' : 'ok'}`);
await pagina.screenshot({ path: `${PASTA}\\14-admin-fila-${LARGURA}.png`, fullPage: true });

// tela do cliente que esta na fila (2o lugar = o proximo)
await pagina.goto(BASE + '/?ver=meus', { waitUntil: 'networkidle2' });
await pagina.evaluate(() => localStorage.setItem('gl_dispositivo', 'teste_fila'));
await chamar('/api/admin/agendamentos', {
  method: 'POST', headers: cabecalho,
  corpo: { nome: 'Você', telefone: '75999990000', data: config.hoje, hora: '10:00', servicos: [id('Corte'), id('Barba')] },
});
// liga o agendamento ao aparelho de teste
const agenda = (await chamar(`/api/admin/agenda?data=${config.hoje}`, { headers: cabecalho })).dados;
const meu = agenda.agendamentos.find((a) => a.cliente.nome === 'Você');
criados.push(meu);
await pagina.evaluate(() => localStorage.setItem('gl_dispositivo', 'teste_fila'));

console.log(`  fila de hoje: ${agenda.agendamentos.map((a) => a.hora + ' ' + a.cliente.nome).join(' | ')}`);
console.log('  erros de JS:', erros.length ? erros.join(' / ') : 'nenhum');

await navegador.close();

// limpa
for (const c of criados) {
  if (c?.id) await chamar(`/api/admin/agendamentos/${c.id}/cancelar`, { method: 'POST', headers: cabecalho, corpo: { motivo: 'teste' } });
}
console.log('  dados de teste removidos.\n');
