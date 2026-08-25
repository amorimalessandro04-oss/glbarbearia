// ---------------------------------------------------------------------------
// GL Barbearia - servidor (API + PWA)
//   node server/server.js      ->  http://localhost:3000
// ---------------------------------------------------------------------------
import express from 'express';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  RAIZ, ler, salvar, novoId, novoCodigo, hojeISO, agoraHHMM,
  paraMinutos, criarHash, conferirSenha, backup,
} from './db.js';
import {
  horariosLivres, gradeDoDia, filaDoDia, proximosDaFila, posicaoNaFila,
  proximasDatas, ATIVOS,
} from './agenda.js';
import {
  iniciarPush, chavePublica, inscrever, desinscrever, avisar, avisarAdmin, registrarAviso,
  avisosPendentes, marcarAvisosVistos,
} from './push.js';

const app = express();
const PORTA = Number(process.env.PORT) || 3000;
const PUBLICO = path.join(RAIZ, 'public');

app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

// ------------------------------ autenticacao -------------------------------
const sessoes = new Map();           // token -> validade
const DURACAO_SESSAO = 12 * 60 * 60 * 1000;
const tentativas = new Map();        // ip -> { contador, ate }

function criarSessao() {
  const token = crypto.randomBytes(32).toString('base64url');
  sessoes.set(token, Date.now() + DURACAO_SESSAO);
  return token;
}

function exigirAdmin(req, res, prox) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const validade = sessoes.get(token);
  if (!validade || validade < Date.now()) {
    sessoes.delete(token);
    return res.status(401).json({ erro: 'Sessão expirada. Entre de novo.' });
  }
  sessoes.set(token, Date.now() + DURACAO_SESSAO); // renova a cada uso
  prox();
}

// -------------------------------- utilidades -------------------------------
const limpar = (texto, max = 120) => String(texto ?? '').trim().slice(0, max);
const soDigitos = (texto) => String(texto ?? '').replace(/\D/g, '');
const ehData = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v));
const ehHora = (v) => /^\d{2}:\d{2}$/.test(String(v));
const dinheiro = (v) => Math.round(Number(v) * 100) / 100;

function servicosPorId(dados, ids) {
  const mapa = new Map(dados.servicos.map((s) => [s.id, s]));
  return (Array.isArray(ids) ? ids : [])
    .map((id) => mapa.get(id))
    .filter((s) => s && s.ativo)
    .map((s) => ({ id: s.id, nome: s.nome, preco: dinheiro(s.preco), duracao: Number(s.duracao) || 30 }));
}

const somar = (lista) => ({
  total: dinheiro(lista.reduce((soma, s) => soma + s.preco, 0)),
  duracao: lista.reduce((soma, s) => soma + s.duracao, 0),
});

function publico(agendamento, dados) {
  const prof = dados.profissionais.find((p) => p.id === agendamento.profissionalId);
  return {
    ...agendamento,
    profissional: prof?.nome || dados.config.barbeiro,
    fila: posicaoNaFila(dados, agendamento),
  };
}

// ===========================================================================
//                              ROTAS PUBLICAS
// ===========================================================================

app.get('/api/config', (req, res) => {
  const dados = ler();
  const { nome, barbeiro, telefone, whatsapp, endereco, instagram, recado, diasFuturos, intervalo } = dados.config;
  res.json({
    barbearia: { nome, barbeiro, telefone, whatsapp, endereco, instagram, recado, diasFuturos, intervalo },
    servicos: dados.servicos
      .filter((s) => s.ativo)
      .sort((a, b) => (a.ordem || 99) - (b.ordem || 99))
      .map(({ id, nome: n, preco, duracao, descricao }) => ({ id, nome: n, preco, duracao, descricao })),
    profissionais: dados.profissionais
      .filter((p) => p.ativo)
      .sort((a, b) => (a.ordem || 99) - (b.ordem || 99))
      .map(({ id, nome: n, apelido }) => ({ id, nome: n, apelido })),
    chavePush: chavePublica(),
    hoje: hojeISO(),
  });
});

app.get('/api/horarios', (req, res) => {
  const dados = ler();
  const { data, profissionalId } = req.query;
  if (!ehData(data)) return res.status(400).json({ erro: 'Data inválida.' });
  const duracao = Math.max(10, Number(req.query.duracao) || dados.config.intervalo);
  res.json({
    data,
    grade: gradeDoDia(dados, data),
    livres: horariosLivres(dados, { data, profissionalId, duracao }),
    fechado: gradeDoDia(dados, data).length === 0,
  });
});

app.get('/api/datas', (req, res) => {
  const dados = ler();
  const duracao = Math.max(10, Number(req.query.duracao) || dados.config.intervalo);
  res.json({ datas: proximasDatas(dados, { profissionalId: req.query.profissionalId, duracao }) });
});

app.post('/api/agendar', async (req, res) => {
  const dados = ler();
  const nome = limpar(req.body?.nome, 60);
  const telefone = soDigitos(req.body?.telefone).slice(0, 15);
  const { data, hora, profissionalId, dispositivo } = req.body || {};
  const observacao = limpar(req.body?.observacao, 200);

  if (nome.length < 2) return res.status(400).json({ erro: 'Informe seu nome.' });
  if (telefone.length < 10) return res.status(400).json({ erro: 'Informe um telefone válido com DDD.' });
  if (!ehData(data) || !ehHora(hora)) return res.status(400).json({ erro: 'Escolha a data e o horário.' });

  const escolhidos = servicosPorId(dados, req.body?.servicos);
  if (!escolhidos.length) return res.status(400).json({ erro: 'Marque pelo menos um serviço.' });

  const prof = dados.profissionais.find((p) => p.id === profissionalId && p.ativo)
    || dados.profissionais.find((p) => p.ativo);
  if (!prof) return res.status(400).json({ erro: 'Nenhum profissional disponível.' });

  const { total, duracao } = somar(escolhidos);

  // confere de novo no servidor: o horario pode ter sido tomado nesse meio tempo
  const livres = horariosLivres(dados, { data, profissionalId: prof.id, duracao });
  if (!livres.includes(hora)) {
    return res.status(409).json({ erro: 'Esse horário acabou de ser ocupado. Escolha outro.', livres });
  }

  // trava anti-duplicata: mesmo telefone, mesmo dia, ainda ativo
  const repetido = dados.agendamentos.find(
    (a) => a.data === data && a.cliente?.telefone === telefone && ATIVOS.includes(a.status),
  );
  if (repetido) {
    return res.status(409).json({ erro: `Você já tem um horário nesse dia às ${repetido.hora} (código ${repetido.codigo}).` });
  }

  const agendamento = {
    id: novoId(),
    codigo: novoCodigo(),
    data,
    hora,
    profissionalId: prof.id,
    cliente: { nome, telefone, dispositivo: limpar(dispositivo, 60) },
    servicos: escolhidos,
    total,
    duracao,
    observacao,
    status: 'agendado',
    criadoEm: new Date().toISOString(),
    iniciadoEm: null,
    concluidoEm: null,
    avisadoProximo: false,
  };

  salvar((d) => { d.agendamentos.push(agendamento); });

  avisarAdmin({
    titulo: 'Novo agendamento',
    corpo: `${nome} - ${data.split('-').reverse().join('/')} às ${hora} - R$ ${total.toFixed(2)}`,
    url: '/admin.html',
    tag: 'novo-agendamento',
  }).catch(() => {});

  res.status(201).json({ ok: true, agendamento: publico(agendamento, ler()) });
});

app.get('/api/meus', (req, res) => {
  const dados = ler();
  const dispositivo = limpar(req.query.dispositivo, 60);
  const telefone = soDigitos(req.query.telefone);
  if (!dispositivo && !telefone) return res.json({ agendamentos: [] });

  const lista = dados.agendamentos
    .filter((a) => (dispositivo && a.cliente?.dispositivo === dispositivo) || (telefone && a.cliente?.telefone === telefone))
    .sort((a, b) => (b.data + b.hora).localeCompare(a.data + a.hora))
    .slice(0, 40)
    .map((a) => publico(a, dados));

  res.json({
    agendamentos: lista,
    avisos: avisosPendentes(dispositivo, telefone),
    hoje: hojeISO(),
    agora: agoraHHMM(),
  });
});

/** O app do cliente confirma que já mostrou os avisos. */
app.post('/api/avisos/visto', (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).slice(0, 20).map(String);
  if (ids.length) marcarAvisosVistos(ids);
  res.json({ ok: true });
});

app.get('/api/agendamento/:codigo', (req, res) => {
  const dados = ler();
  const alvo = dados.agendamentos.find((a) => a.codigo === String(req.params.codigo).toUpperCase());
  if (!alvo) return res.status(404).json({ erro: 'Código não encontrado.' });
  res.json({ agendamento: publico(alvo, dados) });
});

app.post('/api/cancelar', (req, res) => {
  const dados = ler();
  const { codigo, dispositivo } = req.body || {};
  const alvo = dados.agendamentos.find((a) => a.codigo === String(codigo || '').toUpperCase());

  if (!alvo) return res.status(404).json({ erro: 'Agendamento não encontrado.' });
  if (alvo.cliente?.dispositivo && dispositivo && alvo.cliente.dispositivo !== dispositivo) {
    return res.status(403).json({ erro: 'Esse agendamento é de outro aparelho.' });
  }
  if (!ATIVOS.includes(alvo.status)) return res.status(400).json({ erro: 'Esse horário já foi encerrado.' });

  salvar(() => {
    alvo.status = 'cancelado';
    alvo.canceladoEm = new Date().toISOString();
    alvo.canceladoPor = 'cliente';
  });

  avisarAdmin({
    titulo: 'Agendamento cancelado',
    corpo: `${alvo.cliente?.nome} desmarcou ${alvo.data.split('-').reverse().join('/')} às ${alvo.hora}.`,
    url: '/admin.html',
    tag: 'cancelado',
  }).catch(() => {});

  res.json({ ok: true });
});

// ------------------------------- push --------------------------------------
app.post('/api/push/inscrever', (req, res) => {
  const { dispositivo, sub, papel } = req.body || {};
  if (!sub?.endpoint) return res.status(400).json({ erro: 'Inscrição inválida.' });
  inscrever(limpar(dispositivo, 60), sub, papel === 'admin' ? 'admin' : 'cliente');
  res.json({ ok: true });
});

app.post('/api/push/sair', (req, res) => {
  if (req.body?.endpoint) desinscrever(req.body.endpoint);
  res.json({ ok: true });
});

app.post('/api/push/teste', (req, res) => {
  avisar(limpar(req.body?.dispositivo, 60), {
    titulo: 'GL Barbearia',
    corpo: 'Notificações ligadas! Vamos te avisar quando chegar a sua vez.',
    tag: 'teste',
  }).then((r) => res.json(r)).catch(() => res.json({ enviados: 0 }));
});

// ===========================================================================
//                                 ADMIN
// ===========================================================================

app.post('/api/admin/login', (req, res) => {
  const ip = req.ip || 'local';
  const registro = tentativas.get(ip);
  if (registro && registro.contador >= 6 && registro.ate > Date.now()) {
    return res.status(429).json({ erro: 'Muitas tentativas. Espere alguns minutos.' });
  }
  if (!conferirSenha(req.body?.senha || '', ler().config.senhaAdmin)) {
    tentativas.set(ip, {
      contador: (registro?.ate > Date.now() ? registro.contador : 0) + 1,
      ate: Date.now() + 10 * 60 * 1000,
    });
    return res.status(401).json({ erro: 'Senha incorreta.' });
  }
  tentativas.delete(ip);
  res.json({ token: criarSessao() });
});

app.use('/api/admin', exigirAdmin);

app.get('/api/admin/resumo', (req, res) => {
  const dados = ler();
  const hoje = hojeISO();
  const doDia = filaDoDia(dados, hoje);
  const faturado = doDia.filter((a) => a.status === 'concluido').reduce((s, a) => s + a.total, 0);
  const previsto = doDia.filter((a) => ATIVOS.includes(a.status)).reduce((s, a) => s + a.total, 0);

  const mes = hoje.slice(0, 7);
  const doMes = dados.agendamentos.filter((a) => a.data.startsWith(mes) && a.status === 'concluido');

  res.json({
    hoje,
    agora: agoraHHMM(),
    fila: doDia.map((a) => publico(a, dados)),
    numeros: {
      agendadosHoje: doDia.filter((a) => ATIVOS.includes(a.status)).length,
      concluidosHoje: doDia.filter((a) => a.status === 'concluido').length,
      faturadoHoje: dinheiro(faturado),
      previstoHoje: dinheiro(previsto),
      atendimentosMes: doMes.length,
      faturadoMes: dinheiro(doMes.reduce((s, a) => s + a.total, 0)),
    },
    emAtendimento: doDia.find((a) => a.status === 'em_atendimento') || null,
  });
});

app.get('/api/admin/agenda', (req, res) => {
  const dados = ler();
  const data = ehData(req.query.data) ? req.query.data : hojeISO();
  res.json({
    data,
    grade: gradeDoDia(dados, data),
    fechado: gradeDoDia(dados, data).length === 0,
    agendamentos: filaDoDia(dados, data, req.query.profissionalId || null).map((a) => publico(a, dados)),
  });
});

app.get('/api/admin/agendamentos', (req, res) => {
  const dados = ler();
  const de = ehData(req.query.de) ? req.query.de : '0000-00-00';
  const ate = ehData(req.query.ate) ? req.query.ate : '9999-99-99';
  const status = req.query.status;
  const busca = limpar(req.query.busca, 40).toLowerCase();

  const lista = dados.agendamentos
    .filter((a) => a.data >= de && a.data <= ate)
    .filter((a) => !status || status === 'todos' || a.status === status)
    .filter((a) => !busca
      || a.cliente?.nome?.toLowerCase().includes(busca)
      || a.cliente?.telefone?.includes(busca)
      || a.codigo?.toLowerCase().includes(busca))
    .sort((a, b) => (b.data + b.hora).localeCompare(a.data + a.hora))
    .slice(0, 300)
    .map((a) => publico(a, dados));

  res.json({ agendamentos: lista });
});

/** Encaixe feito pelo proprio barbeiro (cliente que chegou sem marcar). */
app.post('/api/admin/agendamentos', (req, res) => {
  const dados = ler();
  const nome = limpar(req.body?.nome, 60) || 'Cliente';
  const telefone = soDigitos(req.body?.telefone).slice(0, 15);
  const { data, hora } = req.body || {};
  if (!ehData(data) || !ehHora(hora)) return res.status(400).json({ erro: 'Data ou horário inválido.' });

  const escolhidos = servicosPorId(dados, req.body?.servicos);
  if (!escolhidos.length) return res.status(400).json({ erro: 'Escolha os serviços.' });

  const prof = dados.profissionais.find((p) => p.id === req.body?.profissionalId)
    || dados.profissionais.find((p) => p.ativo);
  const { total, duracao } = somar(escolhidos);

  const agendamento = {
    id: novoId(),
    codigo: novoCodigo(),
    data,
    hora,
    profissionalId: prof?.id || null,
    cliente: { nome, telefone, dispositivo: '' },
    servicos: escolhidos,
    total,
    duracao,
    observacao: limpar(req.body?.observacao, 200),
    status: 'agendado',
    criadoEm: new Date().toISOString(),
    origem: 'balcao',
    avisadoProximo: false,
  };

  salvar((d) => { d.agendamentos.push(agendamento); });
  res.status(201).json({ ok: true, agendamento: publico(agendamento, ler()) });
});

function acharAgendamento(req, res) {
  const dados = ler();
  const alvo = dados.agendamentos.find((a) => a.id === req.params.id);
  if (!alvo) { res.status(404).json({ erro: 'Agendamento não encontrado.' }); return null; }
  return alvo;
}

/**
 * INICIAR ATENDIMENTO -> o coracao da fila.
 * Ao chamar o cliente da vez, o proximo da fila recebe a notificacao.
 */
app.post('/api/admin/agendamentos/:id/iniciar', async (req, res) => {
  const alvo = acharAgendamento(req, res);
  if (!alvo) return;

  salvar((dados) => {
    // so pode existir um em atendimento por profissional
    dados.agendamentos
      .filter((a) => a.data === alvo.data && a.profissionalId === alvo.profissionalId && a.status === 'em_atendimento')
      .forEach((a) => { a.status = 'concluido'; a.concluidoEm = new Date().toISOString(); });
    alvo.status = 'em_atendimento';
    alvo.iniciadoEm = new Date().toISOString();
  });

  const dados = ler();
  const config = dados.config;
  const proximos = proximosDaFila(dados, alvo, 2);
  const enviados = [];

  if (proximos[0]) {
    const texto = `Chegou a sua vez! O ${config.barbeiro} está finalizando o cliente anterior. Seu horário é ${proximos[0].hora} - já pode vir para a ${config.nome}.`;
    const r = await avisar(proximos[0].cliente?.dispositivo, {
      titulo: 'Você é o próximo! 💈',
      corpo: texto,
      url: '/?ver=meus',
      tag: 'sua-vez',
      vibrar: true,
    });
    registrarAviso(proximos[0], 'proximo', 'Você é o próximo! 💈', texto);
    salvar(() => { proximos[0].avisadoProximo = true; });
    enviados.push({ nome: proximos[0].cliente?.nome, hora: proximos[0].hora, push: r.enviados });
  }

  if (proximos[1] && config.avisarSegundo !== false) {
    const texto = `Falta 1 cliente para a sua vez na ${config.nome}. Seu horário é ${proximos[1].hora}.`;
    const r = await avisar(proximos[1].cliente?.dispositivo, {
      titulo: 'Sua vez está chegando',
      corpo: texto,
      url: '/?ver=meus',
      tag: 'quase-la',
    });
    registrarAviso(proximos[1], 'quase', 'Sua vez está chegando', texto);
    enviados.push({ nome: proximos[1].cliente?.nome, hora: proximos[1].hora, push: r.enviados });
  }

  res.json({ ok: true, agendamento: publico(alvo, ler()), avisados: enviados });
});

app.post('/api/admin/agendamentos/:id/concluir', (req, res) => {
  const alvo = acharAgendamento(req, res);
  if (!alvo) return;
  salvar(() => {
    alvo.status = 'concluido';
    alvo.concluidoEm = new Date().toISOString();
  });
  res.json({ ok: true, agendamento: publico(alvo, ler()) });
});

app.post('/api/admin/agendamentos/:id/faltou', (req, res) => {
  const alvo = acharAgendamento(req, res);
  if (!alvo) return;
  salvar(() => { alvo.status = 'faltou'; alvo.concluidoEm = new Date().toISOString(); });
  res.json({ ok: true });
});

app.post('/api/admin/agendamentos/:id/cancelar', async (req, res) => {
  const alvo = acharAgendamento(req, res);
  if (!alvo) return;
  salvar(() => {
    alvo.status = 'cancelado';
    alvo.canceladoEm = new Date().toISOString();
    alvo.canceladoPor = 'barbearia';
    alvo.motivoCancelamento = limpar(req.body?.motivo, 120);
  });

  const texto = alvo.motivoCancelamento
    ? `Seu horário de ${alvo.data.split('-').reverse().join('/')} às ${alvo.hora} foi cancelado. Motivo: ${alvo.motivoCancelamento}`
    : `Seu horário de ${alvo.data.split('-').reverse().join('/')} às ${alvo.hora} foi cancelado pela barbearia. Fale com a gente para remarcar.`;
  await avisar(alvo.cliente?.dispositivo, { titulo: 'Horário cancelado', corpo: texto, url: '/?ver=meus', tag: 'cancelado' });
  registrarAviso(alvo, 'cancelado', 'Horário cancelado', texto);

  res.json({ ok: true });
});

/** Aviso manual: "estou te chamando agora". */
app.post('/api/admin/agendamentos/:id/avisar', async (req, res) => {
  const alvo = acharAgendamento(req, res);
  if (!alvo) return;
  const config = ler().config;
  const texto = limpar(req.body?.texto, 160)
    || `${alvo.cliente?.nome}, a ${config.nome} está te chamando! Seu horário é ${alvo.hora}.`;
  const r = await avisar(alvo.cliente?.dispositivo, {
    titulo: 'GL Barbearia te chamou 💈', corpo: texto, url: '/?ver=meus', tag: 'chamada', vibrar: true,
  });
  registrarAviso(alvo, 'chamada', `${config.nome} te chamou 💈`, texto);
  res.json({ ok: true, ...r });
});

app.post('/api/admin/agendamentos/:id/mover', (req, res) => {
  const alvo = acharAgendamento(req, res);
  if (!alvo) return;
  const { data, hora } = req.body || {};
  if (!ehData(data) || !ehHora(hora)) return res.status(400).json({ erro: 'Data ou horário inválido.' });

  const livres = horariosLivres(ler(), {
    data, profissionalId: alvo.profissionalId, duracao: alvo.duracao, ignorarId: alvo.id,
  });
  if (!livres.includes(hora)) return res.status(409).json({ erro: 'Esse horário não está livre.' });

  salvar(() => { alvo.data = data; alvo.hora = hora; });
  res.json({ ok: true, agendamento: publico(alvo, ler()) });
});

// ------------------------------- servicos ----------------------------------
app.get('/api/admin/servicos', (req, res) => {
  res.json({ servicos: ler().servicos.sort((a, b) => (a.ordem || 99) - (b.ordem || 99)) });
});

app.post('/api/admin/servicos', (req, res) => {
  const nome = limpar(req.body?.nome, 60);
  if (!nome) return res.status(400).json({ erro: 'Dê um nome ao serviço.' });
  const servico = {
    id: novoId(),
    nome,
    preco: Math.max(0, dinheiro(req.body?.preco) || 0),
    duracao: Math.max(5, Number(req.body?.duracao) || 30),
    descricao: limpar(req.body?.descricao, 140),
    ativo: req.body?.ativo !== false,
    ordem: Number(req.body?.ordem) || (ler().servicos.length + 1),
  };
  salvar((d) => { d.servicos.push(servico); });
  res.status(201).json({ ok: true, servico });
});

app.put('/api/admin/servicos/:id', (req, res) => {
  const dados = ler();
  const alvo = dados.servicos.find((s) => s.id === req.params.id);
  if (!alvo) return res.status(404).json({ erro: 'Serviço não encontrado.' });
  salvar(() => {
    if (req.body?.nome !== undefined) alvo.nome = limpar(req.body.nome, 60) || alvo.nome;
    if (req.body?.preco !== undefined) alvo.preco = Math.max(0, dinheiro(req.body.preco) || 0);
    if (req.body?.duracao !== undefined) alvo.duracao = Math.max(5, Number(req.body.duracao) || 30);
    if (req.body?.descricao !== undefined) alvo.descricao = limpar(req.body.descricao, 140);
    if (req.body?.ativo !== undefined) alvo.ativo = !!req.body.ativo;
    if (req.body?.ordem !== undefined) alvo.ordem = Number(req.body.ordem) || alvo.ordem;
  });
  res.json({ ok: true, servico: alvo });
});

app.delete('/api/admin/servicos/:id', (req, res) => {
  salvar((d) => { d.servicos = d.servicos.filter((s) => s.id !== req.params.id); });
  res.json({ ok: true });
});

// ----------------------------- profissionais -------------------------------
app.get('/api/admin/profissionais', (req, res) => res.json({ profissionais: ler().profissionais }));

app.post('/api/admin/profissionais', (req, res) => {
  const nome = limpar(req.body?.nome, 60);
  if (!nome) return res.status(400).json({ erro: 'Informe o nome.' });
  const prof = {
    id: novoId(), nome, apelido: limpar(req.body?.apelido, 30) || nome.split(' ')[0],
    ativo: req.body?.ativo !== false, ordem: ler().profissionais.length + 1,
  };
  salvar((d) => { d.profissionais.push(prof); });
  res.status(201).json({ ok: true, profissional: prof });
});

app.put('/api/admin/profissionais/:id', (req, res) => {
  const alvo = ler().profissionais.find((p) => p.id === req.params.id);
  if (!alvo) return res.status(404).json({ erro: 'Profissional não encontrado.' });
  salvar(() => {
    if (req.body?.nome !== undefined) alvo.nome = limpar(req.body.nome, 60) || alvo.nome;
    if (req.body?.apelido !== undefined) alvo.apelido = limpar(req.body.apelido, 30);
    if (req.body?.ativo !== undefined) alvo.ativo = !!req.body.ativo;
  });
  res.json({ ok: true, profissional: alvo });
});

app.delete('/api/admin/profissionais/:id', (req, res) => {
  const dados = ler();
  if (dados.profissionais.length <= 1) return res.status(400).json({ erro: 'Deixe pelo menos um profissional.' });
  salvar((d) => { d.profissionais = d.profissionais.filter((p) => p.id !== req.params.id); });
  res.json({ ok: true });
});

// -------------------------------- horarios ---------------------------------
app.get('/api/admin/horarios', (req, res) => {
  const dados = ler();
  res.json({ horarios: dados.horarios, especiais: dados.horariosEspeciais, bloqueios: dados.bloqueios });
});

/** Grade fixa de um dia da semana: { dia: 1, horarios: ['09:00', ...] } */
app.put('/api/admin/horarios', (req, res) => {
  const dia = String(Number(req.body?.dia));
  if (!/^[0-6]$/.test(dia)) return res.status(400).json({ erro: 'Dia da semana inválido.' });
  const lista = [...new Set((req.body?.horarios || []).filter(ehHora))]
    .sort((a, b) => paraMinutos(a) - paraMinutos(b));
  salvar((d) => { d.horarios[dia] = lista; });
  res.json({ ok: true, dia, horarios: lista });
});

/** Grade de uma data especifica (sobrescreve a do dia da semana). */
app.put('/api/admin/horarios/dia', (req, res) => {
  const { data } = req.body || {};
  if (!ehData(data)) return res.status(400).json({ erro: 'Data inválida.' });
  const lista = [...new Set((req.body?.horarios || []).filter(ehHora))]
    .sort((a, b) => paraMinutos(a) - paraMinutos(b));
  salvar((d) => {
    if (req.body?.remover) delete d.horariosEspeciais[data];
    else d.horariosEspeciais[data] = lista;
  });
  res.json({ ok: true });
});

app.get('/api/admin/bloqueios', (req, res) => res.json({ bloqueios: ler().bloqueios }));

app.post('/api/admin/bloqueios', (req, res) => {
  const { data } = req.body || {};
  if (!ehData(data)) return res.status(400).json({ erro: 'Data inválida.' });
  const bloqueio = { id: novoId(), data, motivo: limpar(req.body?.motivo, 80) || 'Fechado' };
  salvar((d) => {
    d.bloqueios = d.bloqueios.filter((b) => b.data !== data);
    d.bloqueios.push(bloqueio);
  });
  res.status(201).json({ ok: true, bloqueio });
});

app.delete('/api/admin/bloqueios/:id', (req, res) => {
  salvar((d) => { d.bloqueios = d.bloqueios.filter((b) => b.id !== req.params.id); });
  res.json({ ok: true });
});

// ------------------------------ configuracao -------------------------------
app.get('/api/admin/config', (req, res) => {
  const { senhaAdmin, ...resto } = ler().config;
  res.json({ config: resto });
});

app.put('/api/admin/config', (req, res) => {
  const campos = ['nome', 'barbeiro', 'telefone', 'whatsapp', 'endereco', 'instagram', 'recado'];
  salvar((d) => {
    for (const campo of campos) {
      if (req.body?.[campo] !== undefined) d.config[campo] = limpar(req.body[campo], 160);
    }
    if (req.body?.intervalo !== undefined) d.config.intervalo = Math.max(5, Number(req.body.intervalo) || 30);
    if (req.body?.diasFuturos !== undefined) d.config.diasFuturos = Math.min(180, Math.max(1, Number(req.body.diasFuturos) || 30));
    if (req.body?.antecedenciaMin !== undefined) d.config.antecedenciaMin = Math.max(0, Number(req.body.antecedenciaMin) || 0);
    if (req.body?.avisarSegundo !== undefined) d.config.avisarSegundo = !!req.body.avisarSegundo;
  });
  const { senhaAdmin, ...resto } = ler().config;
  res.json({ ok: true, config: resto });
});

app.post('/api/admin/senha', (req, res) => {
  const dados = ler();
  if (!conferirSenha(req.body?.atual || '', dados.config.senhaAdmin)) {
    return res.status(401).json({ erro: 'Senha atual incorreta.' });
  }
  const nova = String(req.body?.nova || '');
  if (nova.length < 4) return res.status(400).json({ erro: 'A nova senha precisa de pelo menos 4 caracteres.' });
  salvar((d) => { d.config.senhaAdmin = criarHash(nova); });
  res.json({ ok: true });
});

app.get('/api/admin/relatorio', (req, res) => {
  const dados = ler();
  const de = ehData(req.query.de) ? req.query.de : hojeISO().slice(0, 8) + '01';
  const ate = ehData(req.query.ate) ? req.query.ate : hojeISO();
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

  res.json({
    de, ate,
    atendimentos: lista.length,
    faturamento: dinheiro(lista.reduce((s, a) => s + a.total, 0)),
    ticketMedio: lista.length ? dinheiro(lista.reduce((s, a) => s + a.total, 0) / lista.length) : 0,
    porServico: [...porServico.values()].sort((a, b) => b.valor - a.valor),
  });
});

// ===========================================================================
//                          ARQUIVOS DO APP (PWA)
// ===========================================================================
app.get('/sw.js', (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(PUBLICO, 'sw.js'));
});
app.get('/admin', (req, res) => res.redirect('/admin.html'));
app.use(express.static(PUBLICO, { extensions: ['html'], maxAge: '1h' }));
app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ erro: 'Rota não encontrada.' });
  res.sendFile(path.join(PUBLICO, 'index.html'));
});

// ------------------------------- inicializacao -----------------------------
ler();
iniciarPush();
backup();
setInterval(backup, 6 * 60 * 60 * 1000);

app.listen(PORTA, () => {
  console.log('');
  console.log('  ===========================================');
  console.log('   GL BARBEARIA - servidor no ar');
  console.log('  ===========================================');
  console.log(`   Cliente:  http://localhost:${PORTA}/`);
  console.log(`   Admin:    http://localhost:${PORTA}/admin.html`);
  console.log('   Senha inicial do admin: gl@2026');
  console.log('');
});
