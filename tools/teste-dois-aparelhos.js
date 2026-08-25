// ---------------------------------------------------------------------------
// Reproduz o que aconteceu no teste com o cliente de verdade:
//   - dois celulares diferentes agendam
//   - o painel do dono tem de enxergar os DOIS
//   - o botão "Chamar" tem de avisar o celular do cliente certo, não o do dono
//
//   node tools/teste-dois-aparelhos.js http://localhost:8788
// ---------------------------------------------------------------------------
const BASE = process.argv[2] || 'http://localhost:8788';

const chamar = async (caminho, opcoes = {}) => {
  const r = await fetch(BASE + caminho, {
    ...opcoes,
    headers: { 'Content-Type': 'application/json', ...(opcoes.headers || {}) },
    body: opcoes.corpo ? JSON.stringify(opcoes.corpo) : undefined,
  });
  return { status: r.status, dados: await r.json().catch(() => ({})) };
};
const ok = (c, t) => console.log(`  ${c ? '[OK]  ' : '[FALHA]'} ${t}`);

const config = (await chamar('/api/config')).dados;
const corte = config.servicos.find((s) => s.nome === 'Corte');
const barba = config.servicos.find((s) => s.nome === 'Barba');
const dia = new Date(Date.parse(`${config.hoje}T12:00:00Z`) + 2 * 86400000).toISOString().slice(0, 10);

// cada celular tem o seu identificador, como acontece de verdade
const CELULAR_ALESSANDRO = 'aparelho_alessandro_teste';
const CELULAR_TIOPACH = 'aparelho_tiopach_teste';

console.log(`\n=== DOIS CELULARES AGENDANDO (${dia}) ===`);

const marcado1 = await chamar('/api/agendar', {
  method: 'POST',
  corpo: {
    nome: 'Alessandro', telefone: '75988887001', data: dia, hora: '09:00',
    servicos: [corte.id, barba.id], dispositivo: CELULAR_ALESSANDRO,
  },
});
ok(marcado1.status === 201, `celular 1 (Alessandro) agendou 09:00 — código ${marcado1.dados.agendamento?.codigo}`);

const marcado2 = await chamar('/api/agendar', {
  method: 'POST',
  corpo: {
    nome: 'tiopach', telefone: '75988887002', data: dia, hora: '10:00',
    servicos: [corte.id], dispositivo: CELULAR_TIOPACH,
  },
});
ok(marcado2.status === 201, `celular 2 (tiopach) agendou 10:00 — código ${marcado2.dados.agendamento?.codigo}`);

console.log('\n=== O PAINEL DO DONO VÊ OS DOIS? ===');
const { token } = (await chamar('/api/admin/login', { method: 'POST', corpo: { senha: 'gl@2026' } })).dados;
const cabecalho = { Authorization: `Bearer ${token}` };

const agenda = (await chamar(`/api/admin/agenda?data=${dia}`, { headers: cabecalho })).dados;
const nomes = agenda.agendamentos.map((a) => a.cliente.nome);
console.log(`  Fila do dia: ${agenda.agendamentos.map((a) => `${a.hora} ${a.cliente.nome}`).join(' | ')}`);
ok(nomes.includes('Alessandro') && nomes.includes('tiopach'),
  'os agendamentos dos DOIS celulares aparecem no painel');

console.log('\n=== O "CHAMAR" VAI PARA O CELULAR CERTO? ===');
await chamar(`/api/admin/agendamentos/${marcado2.dados.agendamento.id}/avisar`, {
  method: 'POST', headers: cabecalho, corpo: {},
});

const doTiopach = (await chamar(`/api/meus?dispositivo=${CELULAR_TIOPACH}`)).dados;
const doAlessandro = (await chamar(`/api/meus?dispositivo=${CELULAR_ALESSANDRO}`)).dados;

ok(doTiopach.avisos?.length === 1, `o celular do tiopach recebeu o aviso: "${doTiopach.avisos?.[0]?.texto || '(nenhum)'}"`);
ok(!doAlessandro.avisos?.length, 'o celular do Alessandro NÃO recebeu esse aviso');

// o app marca como visto assim que mostra, para não repetir
await chamar('/api/avisos/visto', { method: 'POST', corpo: { ids: doTiopach.avisos.map((a) => a.id) } });
const depois = (await chamar(`/api/meus?dispositivo=${CELULAR_TIOPACH}`)).dados;
ok(!depois.avisos?.length, 'depois de mostrado, o aviso não aparece de novo');

console.log('\n=== INICIAR ATENDIMENTO AVISA O PRÓXIMO ===');
await chamar(`/api/admin/agendamentos/${marcado1.dados.agendamento.id}/iniciar`, {
  method: 'POST', headers: cabecalho, corpo: {},
});
const proximo = (await chamar(`/api/meus?dispositivo=${CELULAR_TIOPACH}`)).dados;
ok(proximo.avisos?.some((a) => a.tipo === 'proximo'),
  `o tiopach foi avisado que é o próximo: "${proximo.avisos?.[0]?.texto?.slice(0, 70) || '(nenhum)'}..."`);

const donoNaCadeira = (await chamar(`/api/meus?dispositivo=${CELULAR_ALESSANDRO}`)).dados;
ok(donoNaCadeira.agendamentos[0]?.status === 'em_atendimento',
  'o Alessandro aparece como "na cadeira" no celular dele');

console.log('\n=== LIMPANDO ===');
for (const m of [marcado1, marcado2]) {
  await chamar(`/api/admin/agendamentos/${m.dados.agendamento.id}/cancelar`, {
    method: 'POST', headers: cabecalho, corpo: { motivo: 'teste' },
  });
}
console.log('  pronto.\n');
