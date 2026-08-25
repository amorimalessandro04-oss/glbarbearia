// ---------------------------------------------------------------------------
// Versao de demonstracao: as mesmas rotas do servidor, s— que rodando dentro
// do navegador de quem abre o link. Os dados ficam no proprio aparelho.
// Este arquivo e injetado no demo.html por tools/gerar-demo.js.
// ---------------------------------------------------------------------------
const CHAVE = 'gl_demo_banco';
const SENHA_DEMO = 'gl@2026';

// ------------------------------ datas e ids --------------------------------
function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function agoraHHMM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function diaDaSemana(dataISO) {
  const [a, m, d] = dataISO.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d)).getUTCDay();
}
const paraMinutos = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
};
const paraHora = (min) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

const novoId = () => Math.random().toString(36).slice(2, 11);
function novoCodigo() {
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let saida = '';
  for (let i = 0; i < 6; i++) saida += letras[Math.floor(Math.random() * letras.length)];
  return saida;
}
const somarDiasISO = (iso, dias) => {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d) + dias * 86400000).toISOString().slice(0, 10);
};

// -------------------------------- o banco ----------------------------------
const GRADE_PADRAO = [
  '09:00', '09:30', '10:00', '10:30', '11:00', '11:30',
  '14:00', '14:30', '15:00', '15:30', '16:00', '16:30',
  '17:00', '17:30', '18:00', '18:30',
];

function bancoInicial() {
  const servicos = [
    ['Corte', 30, 30, 'Máquina, tesoura e acabamento na régua.'],
    ['Barba', 15, 20, 'Toalha quente, navalha e finalização.'],
    ['Cavanhaque', 12, 15, 'Desenho e acabamento do cavanhaque.'],
    ['Sobrancelha', 10, 10, 'Limpeza e design na navalha.'],
    ['Pezinho', 10, 10, 'Acabamento da nuca e das costeletas.'],
    ['Pigmentação', 20, 20, 'Preenchimento de falhas no cabelo ou barba.'],
    ['Luzes', 80, 60, 'Mechas descoloridas com touca ou papel.'],
    ['Nevou (global)', 100, 60, 'Descoloração total do cabelo.'],
  ].map(([nome, preco, duracao, descricao], i) => ({
    id: novoId(), nome, preco, duracao, descricao, ativo: true, ordem: i + 1,
  }));

  const profissional = { id: novoId(), nome: 'Gustavo L.', apelido: 'Gustavo', ativo: true, ordem: 1 };
  const hoje = hojeISO();
  const acha = (nome) => servicos.find((s) => s.nome === nome);

  // fila de exemplo, para quem abrir o link já ver o painel funcionando
  const exemplos = [
    ['Marcos Andrade', '75988880001', '09:00', ['Corte']],
    ['Rafael Nunes', '75988880002', '09:30', ['Corte', 'Barba']],
    ['Diego Alves', '75988880003', '10:30', ['Corte', 'Sobrancelha', 'Pigmentação']],
  ].map(([nome, telefone, hora, nomes]) => {
    const escolhidos = nomes.map(acha).map((s) => ({ id: s.id, nome: s.nome, preco: s.preco, duracao: s.duracao }));
    return {
      id: novoId(),
      codigo: novoCodigo(),
      data: hoje,
      hora,
      profissionalId: profissional.id,
      cliente: { nome, telefone, dispositivo: 'exemplo' },
      servicos: escolhidos,
      total: escolhidos.reduce((s, x) => s + x.preco, 0),
      duracao: escolhidos.reduce((s, x) => s + x.duracao, 0),
      observacao: '',
      status: 'agendado',
      criadoEm: new Date().toISOString(),
      exemplo: true,
      avisadoProximo: false,
    };
  });

  return {
    config: {
      nome: 'GL Barbearia',
      barbeiro: 'Gustavo L.',
      telefone: '',
      whatsapp: '',
      endereco: '',
      instagram: '',
      recado: 'Cortes na régua, do clássico ao moderno.',
      intervalo: 30,
      diasFuturos: 30,
      antecedenciaMin: 30,
      senha: SENHA_DEMO,
    },
    servicos,
    profissionais: [profissional],
    horarios: { 0: [], 1: [...GRADE_PADRAO], 2: [...GRADE_PADRAO], 3: [...GRADE_PADRAO], 4: [...GRADE_PADRAO], 5: [...GRADE_PADRAO], 6: [...GRADE_PADRAO] },
    horariosEspeciais: {},
    bloqueios: [],
    agendamentos: exemplos,
    diaDosExemplos: hoje,
  };
}

let banco = null;

function ler() {
  if (banco) return banco;
  try {
    const guardado = localStorage.getItem(CHAVE);
    banco = guardado ? JSON.parse(guardado) : bancoInicial();
    // os exemplos acompanham o dia de hoje, senao a fila abre sempre vazia
    if (banco.diaDosExemplos && banco.diaDosExemplos !== hojeISO()) {
      const novoDia = hojeISO();
      banco.agendamentos.forEach((a) => {
        if (a.exemplo && a.data === banco.diaDosExemplos) {
          a.data = novoDia;
          a.status = 'agendado';
        }
      });
      banco.diaDosExemplos = novoDia;
    }
  } catch {
    banco = bancoInicial();
  }
  return banco;
}

function gravar() {
  try { localStorage.setItem(CHAVE, JSON.stringify(banco)); } catch { /* aba anônima */ }
}

function zerarDemo() {
  localStorage.removeItem(CHAVE);
  localStorage.removeItem('gl_token');
  banco = null;
  location.reload();
}

// ------------------------------ regras da agenda ---------------------------
// (mesma lógica do servidor - ver server/agenda.js)
const ATIVOS = ['agendado', 'em_atendimento'];

function gradeDoDia(dados, dataISO) {
  if (dados.bloqueios.some((b) => b.data === dataISO)) return [];
  const especial = dados.horariosEspeciais?.[dataISO];
  const lista = Array.isArray(especial) ? especial : (dados.horarios[String(diaDaSemana(dataISO))] || []);
  return [...lista].sort((a, b) => paraMinutos(a) - paraMinutos(b));
}

function ocupacao(dados, dataISO, profissionalId) {
  return dados.agendamentos
    .filter((a) => a.data === dataISO && ATIVOS.includes(a.status))
    .filter((a) => !profissionalId || a.profissionalId === profissionalId)
    .map((a) => ({ id: a.id, inicio: paraMinutos(a.hora), fim: paraMinutos(a.hora) + (a.duracao || 30) }));
}

function horariosLivres(dados, { data, profissionalId, duracao = 30, ignorarId = null }) {
  const grade = gradeDoDia(dados, data);
  if (!grade.length) return [];
  const intervalo = dados.config.intervalo || 30;
  const tomados = ocupacao(dados, data, profissionalId).filter((o) => o.id !== ignorarId);
  const ehHoje = data === hojeISO();
  const limiteHoje = paraMinutos(agoraHHMM()) + (dados.config.antecedenciaMin ?? 0);
  const naGrade = new Set(grade);

  return grade.filter((hora) => {
    const inicio = paraMinutos(hora);
    const fim = inicio + duracao;
    if (ehHoje && inicio < limiteHoje) return false;
    for (let t = inicio; t < fim; t += intervalo) if (!naGrade.has(paraHora(t))) return false;
    return !tomados.some((o) => inicio < o.fim && o.inicio < fim);
  });
}

function filaDoDia(dados, dataISO, profissionalId = null) {
  return dados.agendamentos
    .filter((a) => a.data === dataISO)
    .filter((a) => !profissionalId || a.profissionalId === profissionalId)
    .sort((a, b) => paraMinutos(a.hora) - paraMinutos(b.hora));
}

function proximosDaFila(dados, atual, quantidade = 2) {
  return filaDoDia(dados, atual.data, atual.profissionalId)
    .filter((a) => a.status === 'agendado' && paraMinutos(a.hora) > paraMinutos(atual.hora))
    .slice(0, quantidade);
}

function posicaoNaFila(dados, agendamento) {
  const fila = filaDoDia(dados, agendamento.data, agendamento.profissionalId).filter((a) => ATIVOS.includes(a.status));
  const indice = fila.findIndex((a) => a.id === agendamento.id);
  return indice < 0 ? null : { posicao: indice + 1, total: fila.length };
}

// -------------------------------- utilidades -------------------------------
const dinheiro = (v) => Math.round(Number(v) * 100) / 100;
const limpar = (t, max = 120) => String(t ?? '').trim().slice(0, max);
const soDigitos = (t) => String(t ?? '').replace(/\D/g, '');
const ehData = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v));
const ehHora = (v) => /^\d{2}:\d{2}$/.test(String(v));

function falhar(mensagem, status = 400) {
  const erro = new Error(mensagem);
  erro.status = status;
  throw erro;
}

function servicosPorId(dados, ids) {
  const mapa = new Map(dados.servicos.map((s) => [s.id, s]));
  return (Array.isArray(ids) ? ids : [])
    .map((id) => mapa.get(id))
    .filter((s) => s && s.ativo)
    .map((s) => ({ id: s.id, nome: s.nome, preco: dinheiro(s.preco), duracao: Number(s.duracao) || 30 }));
}

function publico(a, dados) {
  const prof = dados.profissionais.find((p) => p.id === a.profissionalId);
  return { ...a, profissional: prof?.nome || dados.config.barbeiro, fila: posicaoNaFila(dados, a) };
}

// ---------------------- a notificação, mostrada na tela --------------------
// Numa demonstração não dá para enviar push de verdade (isso precisa do
// servidor e de um endereço https próprio). Então o aviso aparece como um
// balão igual ao que o cliente veria no celular dele.
function mostrarBalao(titulo, corpo) {
  const caixa = document.getElementById('balaoNotificacao');
  if (!caixa) return;
  caixa.innerHTML = `
    <div class="balao">
      <img src="${window.GL_LOGO || ''}" alt="">
      <div class="texto">
        <b>${titulo}</b>
        <p>${corpo}</p>
        <small>GL Barbearia · agora</small>
      </div>
    </div>`;
  caixa.classList.add('mostra');
  navigator.vibrate?.([200, 100, 200]);
  clearTimeout(mostrarBalao.tempo);
  mostrarBalao.tempo = setTimeout(() => caixa.classList.remove('mostra'), 7000);
  caixa.onclick = () => caixa.classList.remove('mostra');
}

// ---------------------------------- rotas ----------------------------------
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(caminho, opcoes = {}) {
  const metodo = (opcoes.method || 'GET').toUpperCase();
  const corpo = opcoes.corpo || (opcoes.body ? JSON.parse(opcoes.body) : {});
  const [rota, textoConsulta] = String(caminho).split('?');
  const q = Object.fromEntries(new URLSearchParams(textoConsulta || ''));
  const dados = ler();

  await espera(90); // um respiro, para as telas de carregamento aparecerem

  const resposta = rotear(metodo, rota, q, corpo || {}, dados);
  gravar();
  return resposta;
}

function rotear(metodo, rota, q, corpo, dados) {
  const partes = rota.split('/').filter(Boolean); // ['api', 'admin', ...]

  // ------------------------------- público ---------------------------------
  if (rota === '/api/config') {
    const { nome, barbeiro, telefone, whatsapp, endereco, instagram, recado, diasFuturos, intervalo } = dados.config;
    return {
      barbearia: { nome, barbeiro, telefone, whatsapp, endereco, instagram, recado, diasFuturos, intervalo },
      servicos: dados.servicos.filter((s) => s.ativo).sort((a, b) => (a.ordem || 99) - (b.ordem || 99))
        .map(({ id, nome: n, preco, duracao, descricao }) => ({ id, nome: n, preco, duracao, descricao })),
      profissionais: dados.profissionais.filter((p) => p.ativo)
        .map(({ id, nome: n, apelido }) => ({ id, nome: n, apelido })),
      chavePush: null,
      hoje: hojeISO(),
    };
  }

  if (rota === '/api/horarios') {
    if (!ehData(q.data)) falhar('Data inválida.');
    const duracao = Math.max(10, Number(q.duracao) || dados.config.intervalo);
    const grade = gradeDoDia(dados, q.data);
    return { data: q.data, grade, livres: horariosLivres(dados, { data: q.data, profissionalId: q.profissionalId, duracao }), fechado: !grade.length };
  }

  if (rota === '/api/agendar') {
    const nome = limpar(corpo.nome, 60);
    const telefone = soDigitos(corpo.telefone).slice(0, 15);
    if (nome.length < 2) falhar('Informe seu nome.');
    if (telefone.length < 10) falhar('Informe um telefone válido com DDD.');
    if (!ehData(corpo.data) || !ehHora(corpo.hora)) falhar('Escolha a data e o horário.');

    const escolhidos = servicosPorId(dados, corpo.servicos);
    if (!escolhidos.length) falhar('Marque pelo menos um serviço.');

    const prof = dados.profissionais.find((p) => p.id === corpo.profissionalId && p.ativo) || dados.profissionais.find((p) => p.ativo);
    const total = dinheiro(escolhidos.reduce((s, x) => s + x.preco, 0));
    const duracao = escolhidos.reduce((s, x) => s + x.duracao, 0);

    if (!horariosLivres(dados, { data: corpo.data, profissionalId: prof.id, duracao }).includes(corpo.hora)) {
      falhar('Esse horário acabou de ser ocupado. Escolha outro.', 409);
    }
    const repetido = dados.agendamentos.find((a) => a.data === corpo.data && a.cliente?.telefone === telefone && ATIVOS.includes(a.status));
    if (repetido) falhar(`Você já tem um horário nesse dia às ${repetido.hora} (código ${repetido.codigo}).`, 409);

    const novo = {
      id: novoId(),
      codigo: novoCodigo(),
      data: corpo.data,
      hora: corpo.hora,
      profissionalId: prof.id,
      cliente: { nome, telefone, dispositivo: limpar(corpo.dispositivo, 60) },
      servicos: escolhidos,
      total,
      duracao,
      observacao: limpar(corpo.observacao, 200),
      status: 'agendado',
      criadoEm: new Date().toISOString(),
      avisadoProximo: false,
    };
    dados.agendamentos.push(novo);
    return { ok: true, agendamento: publico(novo, dados) };
  }

  if (rota === '/api/meus') {
    const dispositivo = limpar(q.dispositivo, 60);
    const telefone = soDigitos(q.telefone);
    const lista = dados.agendamentos
      .filter((a) => (dispositivo && a.cliente?.dispositivo === dispositivo) || (telefone && a.cliente?.telefone === telefone))
      .sort((a, b) => (b.data + b.hora).localeCompare(a.data + a.hora))
      .map((a) => publico(a, dados));
    return { agendamentos: lista, hoje: hojeISO(), agora: agoraHHMM() };
  }

  if (partes[1] === 'agendamento' && partes[2]) {
    const alvo = dados.agendamentos.find((a) => a.codigo === String(partes[2]).toUpperCase());
    if (!alvo) falhar('Código não encontrado.', 404);
    return { agendamento: publico(alvo, dados) };
  }

  if (rota === '/api/cancelar') {
    const alvo = dados.agendamentos.find((a) => a.codigo === String(corpo.codigo || '').toUpperCase());
    if (!alvo) falhar('Agendamento não encontrado.', 404);
    if (alvo.cliente?.dispositivo && corpo.dispositivo && alvo.cliente.dispositivo !== corpo.dispositivo) {
      falhar('Esse agendamento é de outro aparelho.', 403);
    }
    if (!ATIVOS.includes(alvo.status)) falhar('Esse horário já foi encerrado.');
    alvo.status = 'cancelado';
    return { ok: true };
  }

  if (rota.startsWith('/api/push/')) return { ok: true, enviados: 0 };

  // -------------------------------- admin ----------------------------------
  if (rota === '/api/admin/login') {
    if (String(corpo.senha) !== dados.config.senha) falhar('Senha incorreta.', 401);
    return { token: 'demo-' + novoId() };
  }

  if (rota === '/api/admin/resumo') {
    const hoje = hojeISO();
    const doDia = filaDoDia(dados, hoje);
    const mes = hoje.slice(0, 7);
    const doMes = dados.agendamentos.filter((a) => a.data.startsWith(mes) && a.status === 'concluido');
    return {
      hoje,
      agora: agoraHHMM(),
      fila: doDia.map((a) => publico(a, dados)),
      numeros: {
        agendadosHoje: doDia.filter((a) => ATIVOS.includes(a.status)).length,
        concluidosHoje: doDia.filter((a) => a.status === 'concluido').length,
        faturadoHoje: dinheiro(doDia.filter((a) => a.status === 'concluido').reduce((s, a) => s + a.total, 0)),
        previstoHoje: dinheiro(doDia.filter((a) => ATIVOS.includes(a.status)).reduce((s, a) => s + a.total, 0)),
        atendimentosMes: doMes.length,
        faturadoMes: dinheiro(doMes.reduce((s, a) => s + a.total, 0)),
      },
      emAtendimento: doDia.find((a) => a.status === 'em_atendimento') || null,
    };
  }

  if (rota === '/api/admin/agenda') {
    const data = ehData(q.data) ? q.data : hojeISO();
    const grade = gradeDoDia(dados, data);
    return { data, grade, fechado: !grade.length, agendamentos: filaDoDia(dados, data).map((a) => publico(a, dados)) };
  }

  if (rota === '/api/admin/agendamentos' && metodo === 'POST') {
    const escolhidos = servicosPorId(dados, corpo.servicos);
    if (!escolhidos.length) falhar('Escolha os serviços.');
    if (!ehData(corpo.data) || !ehHora(corpo.hora)) falhar('Data ou horário inválido.');
    const prof = dados.profissionais.find((p) => p.ativo);
    const novo = {
      id: novoId(),
      codigo: novoCodigo(),
      data: corpo.data,
      hora: corpo.hora,
      profissionalId: prof?.id,
      cliente: { nome: limpar(corpo.nome, 60) || 'Cliente', telefone: soDigitos(corpo.telefone), dispositivo: '' },
      servicos: escolhidos,
      total: dinheiro(escolhidos.reduce((s, x) => s + x.preco, 0)),
      duracao: escolhidos.reduce((s, x) => s + x.duracao, 0),
      observacao: limpar(corpo.observacao, 200),
      status: 'agendado',
      criadoEm: new Date().toISOString(),
      origem: 'balcao',
    };
    dados.agendamentos.push(novo);
    return { ok: true, agendamento: publico(novo, dados) };
  }

  // /api/admin/agendamentos/:id/:acao
  if (partes[2] === 'agendamentos' && partes[3] && partes[4]) {
    const alvo = dados.agendamentos.find((a) => a.id === partes[3]);
    if (!alvo) falhar('Agendamento não encontrado.', 404);
    const acao = partes[4];

    if (acao === 'iniciar') {
      dados.agendamentos
        .filter((a) => a.data === alvo.data && a.status === 'em_atendimento')
        .forEach((a) => { a.status = 'concluido'; a.concluidoEm = new Date().toISOString(); });
      alvo.status = 'em_atendimento';
      alvo.iniciadoEm = new Date().toISOString();

      const proximos = proximosDaFila(dados, alvo, 2);
      const avisados = [];
      if (proximos[0]) {
        proximos[0].avisadoProximo = true;
        mostrarBalao('Você é o próximo! 💈',
          `Chegou a sua vez, ${proximos[0].cliente.nome.split(' ')[0]}! O ${dados.config.barbeiro} está finalizando o cliente anterior. Seu horário é ${proximos[0].hora}.`);
        avisados.push({ nome: proximos[0].cliente?.nome, hora: proximos[0].hora, push: 1 });
      }
      if (proximos[1]) avisados.push({ nome: proximos[1].cliente?.nome, hora: proximos[1].hora, push: 1 });
      return { ok: true, agendamento: publico(alvo, dados), avisados };
    }

    if (acao === 'concluir') { alvo.status = 'concluido'; alvo.concluidoEm = new Date().toISOString(); return { ok: true }; }
    if (acao === 'faltou') { alvo.status = 'faltou'; return { ok: true }; }
    if (acao === 'cancelar') {
      alvo.status = 'cancelado';
      mostrarBalao('Horário cancelado',
        `${alvo.cliente.nome.split(' ')[0]}, seu horário de ${alvo.data.split('-').reverse().join('/')} às ${alvo.hora} foi cancelado pela barbearia.`);
      return { ok: true };
    }
    if (acao === 'avisar') {
      mostrarBalao('GL Barbearia te chamou 💈',
        `${alvo.cliente.nome.split(' ')[0]}, a barbearia está te chamando! Seu horário é ${alvo.hora}.`);
      return { ok: true, enviados: 1 };
    }
    if (acao === 'mover') {
      if (!ehData(corpo.data) || !ehHora(corpo.hora)) falhar('Data ou horário inválido.');
      alvo.data = corpo.data;
      alvo.hora = corpo.hora;
      return { ok: true, agendamento: publico(alvo, dados) };
    }
  }

  // ----------------------------- serviços ----------------------------------
  if (rota === '/api/admin/servicos' && metodo === 'GET') {
    return { servicos: [...dados.servicos].sort((a, b) => (a.ordem || 99) - (b.ordem || 99)) };
  }
  if (rota === '/api/admin/servicos' && metodo === 'POST') {
    const nome = limpar(corpo.nome, 60);
    if (!nome) falhar('Dê um nome ao serviço.');
    const servico = {
      id: novoId(), nome,
      preco: Math.max(0, dinheiro(corpo.preco) || 0),
      duracao: Math.max(5, Number(corpo.duracao) || 30),
      descricao: limpar(corpo.descricao, 140),
      ativo: corpo.ativo !== false,
      ordem: dados.servicos.length + 1,
    };
    dados.servicos.push(servico);
    return { ok: true, servico };
  }
  if (partes[2] === 'servicos' && partes[3]) {
    const alvo = dados.servicos.find((s) => s.id === partes[3]);
    if (metodo === 'DELETE') {
      dados.servicos = dados.servicos.filter((s) => s.id !== partes[3]);
      return { ok: true };
    }
    if (!alvo) falhar('Serviço não encontrado.', 404);
    if (corpo.nome !== undefined) alvo.nome = limpar(corpo.nome, 60) || alvo.nome;
    if (corpo.preco !== undefined) alvo.preco = Math.max(0, dinheiro(corpo.preco) || 0);
    if (corpo.duracao !== undefined) alvo.duracao = Math.max(5, Number(corpo.duracao) || 30);
    if (corpo.descricao !== undefined) alvo.descricao = limpar(corpo.descricao, 140);
    if (corpo.ativo !== undefined) alvo.ativo = !!corpo.ativo;
    return { ok: true, servico: alvo };
  }

  // --------------------------- profissionais -------------------------------
  if (rota === '/api/admin/profissionais' && metodo === 'GET') return { profissionais: dados.profissionais };
  if (rota === '/api/admin/profissionais' && metodo === 'POST') {
    const nome = limpar(corpo.nome, 60);
    if (!nome) falhar('Informe o nome.');
    const prof = { id: novoId(), nome, apelido: nome.split(' ')[0], ativo: true, ordem: dados.profissionais.length + 1 };
    dados.profissionais.push(prof);
    return { ok: true, profissional: prof };
  }
  if (partes[2] === 'profissionais' && partes[3]) {
    const alvo = dados.profissionais.find((p) => p.id === partes[3]);
    if (metodo === 'DELETE') {
      if (dados.profissionais.length <= 1) falhar('Deixe pelo menos um profissional.');
      dados.profissionais = dados.profissionais.filter((p) => p.id !== partes[3]);
      return { ok: true };
    }
    if (!alvo) falhar('Profissional não encontrado.', 404);
    if (corpo.nome !== undefined) alvo.nome = limpar(corpo.nome, 60) || alvo.nome;
    if (corpo.ativo !== undefined) alvo.ativo = !!corpo.ativo;
    return { ok: true, profissional: alvo };
  }

  // ------------------------------ horários ---------------------------------
  if (rota === '/api/admin/horarios' && metodo === 'GET') {
    return { horarios: dados.horarios, especiais: dados.horariosEspeciais, bloqueios: dados.bloqueios };
  }
  if (rota === '/api/admin/horarios' && metodo === 'PUT') {
    const dia = String(Number(corpo.dia));
    if (!/^[0-6]$/.test(dia)) falhar('Dia da semana inválido.');
    const lista = [...new Set((corpo.horarios || []).filter(ehHora))].sort((a, b) => paraMinutos(a) - paraMinutos(b));
    dados.horarios[dia] = lista;
    return { ok: true, dia, horarios: lista };
  }
  if (rota === '/api/admin/horarios/dia' && metodo === 'PUT') {
    if (!ehData(corpo.data)) falhar('Data inválida.');
    if (corpo.remover) delete dados.horariosEspeciais[corpo.data];
    else dados.horariosEspeciais[corpo.data] = [...new Set((corpo.horarios || []).filter(ehHora))].sort();
    return { ok: true };
  }

  if (rota === '/api/admin/bloqueios' && metodo === 'GET') return { bloqueios: dados.bloqueios };
  if (rota === '/api/admin/bloqueios' && metodo === 'POST') {
    if (!ehData(corpo.data)) falhar('Data inválida.');
    const bloqueio = { id: novoId(), data: corpo.data, motivo: limpar(corpo.motivo, 80) || 'Fechado' };
    dados.bloqueios = dados.bloqueios.filter((b) => b.data !== corpo.data);
    dados.bloqueios.push(bloqueio);
    return { ok: true, bloqueio };
  }
  if (partes[2] === 'bloqueios' && partes[3] && metodo === 'DELETE') {
    dados.bloqueios = dados.bloqueios.filter((b) => b.id !== partes[3]);
    return { ok: true };
  }

  // ----------------------------- configuração ------------------------------
  if (rota === '/api/admin/config' && metodo === 'GET') {
    const { senha, ...resto } = dados.config;
    return { config: resto };
  }
  if (rota === '/api/admin/config' && metodo === 'PUT') {
    for (const campo of ['nome', 'barbeiro', 'telefone', 'whatsapp', 'endereco', 'instagram', 'recado']) {
      if (corpo[campo] !== undefined) dados.config[campo] = limpar(corpo[campo], 160);
    }
    if (corpo.antecedenciaMin !== undefined) dados.config.antecedenciaMin = Math.max(0, Number(corpo.antecedenciaMin) || 0);
    if (corpo.diasFuturos !== undefined) dados.config.diasFuturos = Math.min(180, Math.max(1, Number(corpo.diasFuturos) || 30));
    const { senha, ...resto } = dados.config;
    document.querySelectorAll('[data-recado]').forEach((e) => { e.textContent = dados.config.recado || ''; });
    return { ok: true, config: resto };
  }
  if (rota === '/api/admin/senha') {
    if (String(corpo.atual) !== dados.config.senha) falhar('Senha atual incorreta.', 401);
    if (String(corpo.nova || '').length < 4) falhar('A nova senha precisa de pelo menos 4 caracteres.');
    dados.config.senha = String(corpo.nova);
    return { ok: true };
  }

  if (rota === '/api/admin/relatorio') {
    const de = ehData(q.de) ? q.de : hojeISO().slice(0, 8) + '01';
    const ate = ehData(q.ate) ? q.ate : hojeISO();
    const lista = dados.agendamentos.filter((a) => a.data >= de && a.data <= ate && a.status === 'concluido');
    const porServico = new Map();
    for (const ag of lista) {
      for (const s of ag.servicos) {
        const atual = porServico.get(s.nome) || { nome: s.nome, quantidade: 0, valor: 0 };
        atual.quantidade++;
        atual.valor = dinheiro(atual.valor + s.preco);
        porServico.set(s.nome, atual);
      }
    }
    const faturamento = dinheiro(lista.reduce((s, a) => s + a.total, 0));
    return {
      de, ate,
      atendimentos: lista.length,
      faturamento,
      ticketMedio: lista.length ? dinheiro(faturamento / lista.length) : 0,
      porServico: [...porServico.values()].sort((a, b) => b.valor - a.valor),
    };
  }

  if (rota === '/api/datas') return { datas: [] };

  falhar(`Rota não encontrada: ${rota}`, 404);
  return null;
}
