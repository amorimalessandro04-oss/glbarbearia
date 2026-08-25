// Teste de ponta a ponta: agendar 3 clientes, entrar no admin, iniciar o
// primeiro atendimento e conferir se o proximo da fila e avisado.
const BASE = process.argv[2] || 'http://localhost:3000';

const chamar = async (caminho, opcoes = {}) => {
  const r = await fetch(BASE + caminho, {
    ...opcoes,
    headers: { 'Content-Type': 'application/json', ...(opcoes.headers || {}) },
    body: opcoes.corpo ? JSON.stringify(opcoes.corpo) : undefined,
  });
  const dados = await r.json().catch(() => ({}));
  return { status: r.status, dados };
};

const ok = (condicao, texto) => console.log(`  ${condicao ? '[OK]  ' : '[FALHA]'} ${texto}`);

const config = (await chamar('/api/config')).dados;
const servico = (nome) => config.servicos.find((s) => s.nome === nome).id;
const amanha = new Date(Date.parse(config.hoje + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);

console.log('\n=== 1. HORARIOS LIVRES ===');
const corte = config.servicos.find((s) => s.nome === 'Corte');
const barba = config.servicos.find((s) => s.nome === 'Barba');
console.log(`  Data do teste: ${amanha}`);
const livres = (await chamar(`/api/horarios?data=${amanha}&duracao=30`)).dados;
console.log(`  Grade do dia: ${livres.grade.join(' ')}`);
ok(livres.livres.length === 16, `16 horarios livres (achou ${livres.livres.length})`);

console.log('\n=== 2. SOMA DOS SERVICOS (Corte + Barba) ===');
console.log(`  ${corte.nome} R$${corte.preco} + ${barba.nome} R$${barba.preco} = R$${corte.preco + barba.preco} / ${corte.duracao + barba.duracao}min`);

console.log('\n=== 3. TRES CLIENTES AGENDANDO ===');
const clientes = [
  { nome: 'João da Silva', telefone: '75988880001', hora: '09:00', servicos: [corte.id] },
  { nome: 'Pedro Souza', telefone: '75988880002', hora: '09:30', servicos: [corte.id, barba.id] },
  { nome: 'Lucas Lima', telefone: '75988880003', hora: '10:30', servicos: [servico('Pezinho')] },
];
const marcados = [];
for (const c of clientes) {
  const r = await chamar('/api/agendar', {
    method: 'POST',
    corpo: { ...c, data: amanha, dispositivo: 'teste_' + c.telefone },
  });
  ok(r.status === 201, `${c.nome} às ${c.hora} -> R$ ${r.dados.agendamento?.total} (código ${r.dados.agendamento?.codigo})`);
  marcados.push(r.dados.agendamento);
}

console.log('\n=== 4. REGRAS DE CONFLITO ===');
const repetido = await chamar('/api/agendar', {
  method: 'POST',
  corpo: { nome: 'João da Silva', telefone: '75988880001', data: amanha, hora: '11:00', servicos: [corte.id], dispositivo: 'x' },
});
ok(repetido.status === 409, `mesmo telefone no mesmo dia foi barrado: "${repetido.dados.erro}"`);

const ocupado = await chamar('/api/agendar', {
  method: 'POST',
  corpo: { nome: 'Outro', telefone: '75988889999', data: amanha, hora: '09:30', servicos: [corte.id], dispositivo: 'y' },
});
ok(ocupado.status === 409, `horario ja tomado foi barrado: "${ocupado.dados.erro}"`);

const semServico = await chamar('/api/agendar', {
  method: 'POST',
  corpo: { nome: 'Outro', telefone: '75988889998', data: amanha, hora: '11:00', servicos: [], dispositivo: 'z' },
});
ok(semServico.status === 400, `sem marcar servico foi barrado: "${semServico.dados.erro}"`);

console.log('\n=== 5. DURACAO LONGA NAO INVADE O ALMOCO ===');
const longo = (await chamar(`/api/horarios?data=${amanha}&duracao=90`)).dados;
ok(!longo.livres.includes('11:00') && !longo.livres.includes('11:30'),
  `servico de 1h30 nao cabe as 11:00/11:30 (livres: ${longo.livres.join(' ')})`);
ok(!longo.livres.includes('18:00'), 'servico de 1h30 nao cabe as 18:00 (fecharia 19:30)');

console.log('\n=== 6. PAINEL DO DONO ===');
const login = await chamar('/api/admin/login', { method: 'POST', corpo: { senha: 'gl@2026' } });
ok(!!login.dados.token, 'login com a senha inicial');
const cabecalho = { Authorization: `Bearer ${login.dados.token}` };
ok((await chamar('/api/admin/login', { method: 'POST', corpo: { senha: 'errada' } })).status === 401, 'senha errada recusada');
ok((await chamar('/api/admin/resumo')).status === 401, 'painel bloqueado sem token');

console.log('\n=== 7. FILA + NOTIFICACAO DO PROXIMO ===');
const agenda = (await chamar(`/api/admin/agenda?data=${amanha}`, { headers: cabecalho })).dados;
console.log('  Fila:', agenda.agendamentos.map((a) => `${a.hora} ${a.cliente.nome}`).join(' | '));

const iniciar = await chamar(`/api/admin/agendamentos/${marcados[0].id}/iniciar`, { method: 'POST', headers: cabecalho, corpo: {} });
ok(iniciar.dados.agendamento.status === 'em_atendimento', 'primeiro cliente entrou na cadeira');
console.log('  Avisados:', JSON.stringify(iniciar.dados.avisados));
ok(iniciar.dados.avisados[0]?.nome === 'Pedro Souza', 'o 2o da fila (Pedro) foi notificado como PROXIMO');
ok(iniciar.dados.avisados[1]?.nome === 'Lucas Lima', 'o 3o da fila (Lucas) recebeu o aviso de "falta 1"');

const pedro = (await chamar('/api/meus?dispositivo=teste_75988880002')).dados.agendamentos[0];
ok(pedro.fila.posicao === 2, `Pedro ve a posicao ${pedro.fila.posicao} na fila (e o proximo)`);

const iniciar2 = await chamar(`/api/admin/agendamentos/${marcados[1].id}/iniciar`, { method: 'POST', headers: cabecalho, corpo: {} });
ok(iniciar2.dados.avisados[0]?.nome === 'Lucas Lima', 'ao iniciar o 2o, o 3o (Lucas) virou o proximo notificado');
const joao = (await chamar('/api/meus?dispositivo=teste_75988880001')).dados.agendamentos[0];
ok(joao.status === 'concluido', 'o atendimento anterior foi fechado sozinho');

console.log('\n=== 8. EDICOES DO DONO ===');
const novo = await chamar('/api/admin/servicos', {
  method: 'POST', headers: cabecalho,
  corpo: { nome: 'Relaxamento', preco: 45, duracao: 40, descricao: 'Alisamento capilar' },
});
ok(novo.status === 201, `novo servico criado: ${novo.dados.servico?.nome} R$${novo.dados.servico?.preco}`);
const alterado = await chamar(`/api/admin/servicos/${corte.id}`, { method: 'PUT', headers: cabecalho, corpo: { preco: 35 } });
ok(alterado.dados.servico.preco === 35, 'preco do corte alterado para R$ 35');
await chamar(`/api/admin/servicos/${corte.id}`, { method: 'PUT', headers: cabecalho, corpo: { preco: 30 } });
await chamar(`/api/admin/servicos/${novo.dados.servico.id}`, { method: 'DELETE', headers: cabecalho });

const horarios = await chamar('/api/admin/horarios', {
  method: 'PUT', headers: cabecalho,
  corpo: { dia: 2, horarios: ['09:00', '09:30', '19:00', '19:30'] },
});
ok(horarios.dados.horarios.join(' ') === '09:00 09:30 19:00 19:30', 'horarios da terca trocados (com 19h novo)');

console.log('\n=== 9. CANCELAMENTO PELO CLIENTE ===');
const cancelar = await chamar('/api/cancelar', {
  method: 'POST', corpo: { codigo: marcados[2].codigo, dispositivo: 'teste_75988880003' },
});
ok(cancelar.status === 200, 'Lucas desmarcou o proprio horario');
const roubo = await chamar('/api/cancelar', { method: 'POST', corpo: { codigo: marcados[1].codigo, dispositivo: 'aparelho_estranho' } });
ok(roubo.status === 403, 'outro aparelho nao consegue cancelar horario alheio');

console.log('\n=== 10. RELATORIO ===');
const relatorio = (await chamar(`/api/admin/relatorio?de=${amanha}&ate=${amanha}`, { headers: cabecalho })).dados;
console.log(`  Atendimentos: ${relatorio.atendimentos} | Faturamento: R$ ${relatorio.faturamento} | Ticket: R$ ${relatorio.ticketMedio}`);
ok(relatorio.faturamento > 0, 'relatorio somou o faturamento');

console.log('\n=== LIMPANDO OS DADOS DE TESTE ===');
for (const m of marcados) {
  await chamar(`/api/admin/agendamentos/${m.id}/cancelar`, { method: 'POST', headers: cabecalho, corpo: { motivo: 'teste' } });
}
await chamar('/api/admin/horarios', {
  method: 'PUT', headers: cabecalho,
  corpo: { dia: 2, horarios: ['09:00','09:30','10:00','10:30','11:00','11:30','14:00','14:30','15:00','15:30','16:00','16:30','17:00','17:30','18:00','18:30'] },
});
console.log('  pronto.\n');
