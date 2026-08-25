// ---------------------------------------------------------------------------
// API da GL Barbearia na nuvem (Cloudflare Pages Functions + D1).
// Responde a tudo que começa com /api/ — as mesmas rotas de server/server.js,
// só que agora com o banco compartilhado entre todos os aparelhos.
// ---------------------------------------------------------------------------
import {
  hojeISO, agoraHHMM, paraMinutos, novoId, novoCodigo, criarHash, conferirSenha,
  criarToken, validarToken, garantirInicial, lerAjustes, gravarAjuste,
  paraAgendamento, agendamentosDoDia,
} from '../_lib/dados.js';
import { horariosLivres, gradeDoDia, posicaoNaFila, proximosDaFila, ATIVOS } from '../_lib/agenda.js';

// -------------------------------- respostas --------------------------------
const json = (dados, status = 200) => new Response(JSON.stringify(dados), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

class Falha extends Error {
  constructor(mensagem, status = 400) {
    super(mensagem);
    this.status = status;
  }
}
const falhar = (mensagem, status = 400) => { throw new Falha(mensagem, status); };

// -------------------------------- utilidades -------------------------------
const limpar = (t, max = 120) => String(t ?? '').trim().slice(0, max);
const soDigitos = (t) => String(t ?? '').replace(/\D/g, '');
const ehData = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v));
const ehHora = (v) => /^\d{2}:\d{2}$/.test(String(v));
const dinheiro = (v) => Math.round(Number(v) * 100) / 100;
const agora = () => new Date().toISOString();

function servicosPorId(ajustes, ids) {
  const mapa = new Map((ajustes.servicos || []).map((s) => [s.id, s]));
  return (Array.isArray(ids) ? ids : [])
    .map((id) => mapa.get(id))
    .filter((s) => s && s.ativo)
    .map((s) => ({ id: s.id, nome: s.nome, preco: dinheiro(s.preco), duracao: Number(s.duracao) || 30 }));
}

function comFila(agendamento, doDia, ajustes) {
  const prof = (ajustes.profissionais || []).find((p) => p.id === agendamento.profissionalId);
  return {
    ...agendamento,
    profissional: prof?.nome || ajustes.config?.barbeiro || '',
    fila: posicaoNaFila(doDia, agendamento),
  };
}

/** Guarda o aviso para o app do cliente mostrar no aparelho dele. */
async function registrarAviso(db, agendamento, tipo, titulo, texto) {
  await db.prepare(
    `INSERT INTO avisos (id, agendamento_id, dispositivo, telefone, tipo, titulo, texto, quando, visto)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
  ).bind(novoId(), agendamento.id, agendamento.cliente?.dispositivo || '',
    agendamento.cliente?.telefone || '', tipo, titulo, texto, agora()).run();
}

// ================================= entrada =================================
export async function onRequest(context) {
  const { request, env, params } = context;
  const db = env.DB;

  if (!db) return json({ erro: 'Banco não configurado neste ambiente.' }, 500);

  const partes = [].concat(params.rota || []);       // pedaços depois de /api/
  const rota = '/' + partes.join('/');
  const metodo = request.method.toUpperCase();
  const url = new URL(request.url);
  const q = Object.fromEntries(url.searchParams);

  let corpo = {};
  if (metodo === 'POST' || metodo === 'PUT' || metodo === 'DELETE') {
    try { corpo = await request.json(); } catch { corpo = {}; }
  }

  try {
    const ajustes = await garantirInicial(db);
    const resposta = await atender({ db, rota, partes, metodo, q, corpo, request, ajustes });
    // _status deixa uma rota pedir 201 (criou algo) sem carregar o Response
    const { _status, ...dados } = resposta ?? { ok: true };
    return json(dados, _status || 200);
  } catch (erro) {
    if (erro instanceof Falha) return json({ erro: erro.message }, erro.status);
    console.error('falha na API:', erro?.stack || erro);
    return json({ erro: 'Deu problema no servidor. Tente de novo.' }, 500);
  }
}

// ================================== rotas ==================================
async function atender({ db, rota, partes, metodo, q, corpo, request, ajustes }) {
  const config = ajustes.config;

  // ------------------------------ público ----------------------------------
  if (rota === '/config') {
    const { nome, barbeiro, telefone, whatsapp, endereco, instagram, recado, diasFuturos, intervalo } = config;
    return {
      barbearia: { nome, barbeiro, telefone, whatsapp, endereco, instagram, recado, diasFuturos, intervalo },
      servicos: (ajustes.servicos || []).filter((s) => s.ativo)
        .sort((a, b) => (a.ordem || 99) - (b.ordem || 99))
        .map(({ id, nome: n, preco, duracao, descricao }) => ({ id, nome: n, preco, duracao, descricao })),
      profissionais: (ajustes.profissionais || []).filter((p) => p.ativo)
        .map(({ id, nome: n, apelido }) => ({ id, nome: n, apelido })),
      chavePush: null,
      hoje: hojeISO(),
    };
  }

  if (rota === '/horarios') {
    if (!ehData(q.data)) falhar('Data inválida.');
    const duracao = Math.max(10, Number(q.duracao) || config.intervalo);
    const doDia = await agendamentosDoDia(db, q.data);
    const grade = gradeDoDia(ajustes, q.data);
    return {
      data: q.data,
      grade,
      livres: horariosLivres(ajustes, { data: q.data, duracao, agendamentos: doDia, profissionalId: q.profissionalId }),
      fechado: grade.length === 0,
    };
  }

  if (rota === '/agendar' && metodo === 'POST') {
    const nome = limpar(corpo.nome, 60);
    const telefone = soDigitos(corpo.telefone).slice(0, 15);
    if (nome.length < 2) falhar('Informe seu nome.');
    if (telefone.length < 10) falhar('Informe um telefone válido com DDD.');
    if (!ehData(corpo.data) || !ehHora(corpo.hora)) falhar('Escolha a data e o horário.');

    const escolhidos = servicosPorId(ajustes, corpo.servicos);
    if (!escolhidos.length) falhar('Marque pelo menos um serviço.');

    const prof = (ajustes.profissionais || []).find((p) => p.id === corpo.profissionalId && p.ativo)
      || (ajustes.profissionais || []).find((p) => p.ativo);
    if (!prof) falhar('Nenhum profissional disponível.');

    const total = dinheiro(escolhidos.reduce((s, x) => s + x.preco, 0));
    const duracao = escolhidos.reduce((s, x) => s + x.duracao, 0);
    const doDia = await agendamentosDoDia(db, corpo.data);

    if (!horariosLivres(ajustes, { data: corpo.data, duracao, agendamentos: doDia, profissionalId: prof.id }).includes(corpo.hora)) {
      falhar('Esse horário acabou de ser ocupado. Escolha outro.', 409);
    }
    const repetido = doDia.find((a) => a.cliente.telefone === telefone && ATIVOS.includes(a.status));
    if (repetido) falhar(`Você já tem um horário nesse dia às ${repetido.hora} (código ${repetido.codigo}).`, 409);

    const id = novoId();
    const codigo = novoCodigo();
    await db.prepare(
      `INSERT INTO agendamentos
        (id, codigo, data, hora, profissional_id, cliente_nome, cliente_telefone, dispositivo,
         servicos, total, duracao, observacao, status, origem, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'agendado', 'app', ?)`,
    ).bind(id, codigo, corpo.data, corpo.hora, prof.id, nome, telefone, limpar(corpo.dispositivo, 60),
      JSON.stringify(escolhidos), total, duracao, limpar(corpo.observacao, 200), agora()).run();

    const depois = await agendamentosDoDia(db, corpo.data);
    return { _status: 201, ok: true, agendamento: comFila(depois.find((a) => a.id === id), depois, ajustes) };
  }

  if (rota === '/meus') {
    const dispositivo = limpar(q.dispositivo, 60);
    const telefone = soDigitos(q.telefone);
    if (!dispositivo && !telefone) return { agendamentos: [], avisos: [], hoje: hojeISO(), agora: agoraHHMM() };

    const { results } = await db.prepare(
      `SELECT * FROM agendamentos
        WHERE (dispositivo = ? AND dispositivo <> '') OR (cliente_telefone = ? AND ? <> '')
        ORDER BY data DESC, hora DESC LIMIT 40`,
    ).bind(dispositivo, telefone, telefone).all();

    const meus = results.map(paraAgendamento);
    const porDia = new Map();
    for (const data of new Set(meus.map((a) => a.data))) porDia.set(data, await agendamentosDoDia(db, data));

    // avisos que o aparelho ainda não mostrou (é o que faz o "Chamar" chegar)
    const avisos = dispositivo || telefone
      ? (await db.prepare(
        `SELECT * FROM avisos WHERE visto = 0 AND ((dispositivo = ? AND dispositivo <> '') OR (telefone = ? AND ? <> ''))
          ORDER BY quando LIMIT 5`,
      ).bind(dispositivo, telefone, telefone).all()).results
      : [];

    return {
      agendamentos: meus.map((a) => comFila(a, porDia.get(a.data) || [], ajustes)),
      avisos: avisos.map((a) => ({ id: a.id, tipo: a.tipo, titulo: a.titulo, texto: a.texto, quando: a.quando })),
      hoje: hojeISO(),
      agora: agoraHHMM(),
    };
  }

  if (rota === '/avisos/visto' && metodo === 'POST') {
    const ids = (Array.isArray(corpo.ids) ? corpo.ids : []).slice(0, 20);
    if (ids.length) {
      await db.batch(ids.map((id) => db.prepare('UPDATE avisos SET visto = 1 WHERE id = ?').bind(String(id))));
    }
    return { ok: true };
  }

  if (partes[0] === 'agendamento' && partes[1]) {
    const linha = await db.prepare('SELECT * FROM agendamentos WHERE codigo = ?')
      .bind(String(partes[1]).toUpperCase()).first();
    if (!linha) falhar('Código não encontrado.', 404);
    const alvo = paraAgendamento(linha);
    return { agendamento: comFila(alvo, await agendamentosDoDia(db, alvo.data), ajustes) };
  }

  if (rota === '/cancelar' && metodo === 'POST') {
    const linha = await db.prepare('SELECT * FROM agendamentos WHERE codigo = ?')
      .bind(String(corpo.codigo || '').toUpperCase()).first();
    if (!linha) falhar('Agendamento não encontrado.', 404);
    const alvo = paraAgendamento(linha);
    if (alvo.cliente.dispositivo && corpo.dispositivo && alvo.cliente.dispositivo !== corpo.dispositivo) {
      falhar('Esse agendamento é de outro aparelho.', 403);
    }
    if (!ATIVOS.includes(alvo.status)) falhar('Esse horário já foi encerrado.');
    await db.prepare("UPDATE agendamentos SET status = 'cancelado', cancelado_em = ?, cancelado_por = 'cliente' WHERE id = ?")
      .bind(agora(), alvo.id).run();
    return { ok: true };
  }

  // push ainda não funciona sem servidor dedicado: o app usa os avisos acima
  if (partes[0] === 'push') return { ok: true, enviados: 0 };

  // ------------------------------- admin -----------------------------------
  if (rota === '/admin/login' && metodo === 'POST') {
    if (!await conferirSenha(corpo.senha || '', config.senhaAdmin)) falhar('Senha incorreta.', 401);
    return { token: await criarToken(config.segredoSessao) };
  }

  if (partes[0] === 'admin') {
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!await validarToken(token, config.segredoSessao)) falhar('Sessão expirada. Entre de novo.', 401);
    return atenderAdmin({ db, rota: rota.replace('/admin', ''), partes: partes.slice(1), metodo, q, corpo, ajustes });
  }

  falhar(`Rota não encontrada: ${rota}`, 404);
  return null;
}

// ================================== admin ==================================
async function atenderAdmin({ db, rota, partes, metodo, q, corpo, ajustes }) {
  const config = ajustes.config;

  if (rota === '/resumo') {
    const hoje = hojeISO();
    const doDia = await agendamentosDoDia(db, hoje);
    const mes = hoje.slice(0, 7);
    const { results: doMes } = await db.prepare(
      "SELECT total FROM agendamentos WHERE data LIKE ? AND status = 'concluido'",
    ).bind(`${mes}%`).all();

    return {
      hoje,
      agora: agoraHHMM(),
      fila: doDia.map((a) => comFila(a, doDia, ajustes)),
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

  if (rota === '/agenda') {
    const data = ehData(q.data) ? q.data : hojeISO();
    const doDia = await agendamentosDoDia(db, data);
    const grade = gradeDoDia(ajustes, data);
    return { data, grade, fechado: grade.length === 0, agendamentos: doDia.map((a) => comFila(a, doDia, ajustes)) };
  }

  if (rota === '/agendamentos' && metodo === 'GET') {
    const de = ehData(q.de) ? q.de : '0000-00-00';
    const ate = ehData(q.ate) ? q.ate : '9999-99-99';
    const busca = `%${limpar(q.busca, 40).toLowerCase()}%`;
    const { results } = await db.prepare(
      `SELECT * FROM agendamentos
        WHERE data BETWEEN ? AND ?
          AND (? = 'todos' OR ? = '' OR status = ?)
          AND (? = '%%' OR lower(cliente_nome) LIKE ? OR cliente_telefone LIKE ? OR lower(codigo) LIKE ?)
        ORDER BY data DESC, hora DESC LIMIT 300`,
    ).bind(de, ate, q.status || '', q.status || '', q.status || '', busca, busca, busca, busca).all();

    const lista = results.map(paraAgendamento);
    const porDia = new Map();
    for (const data of new Set(lista.map((a) => a.data))) porDia.set(data, await agendamentosDoDia(db, data));
    return { agendamentos: lista.map((a) => comFila(a, porDia.get(a.data) || [], ajustes)) };
  }

  if (rota === '/agendamentos' && metodo === 'POST') {
    const escolhidos = servicosPorId(ajustes, corpo.servicos);
    if (!escolhidos.length) falhar('Escolha os serviços.');
    if (!ehData(corpo.data) || !ehHora(corpo.hora)) falhar('Data ou horário inválido.');

    const prof = (ajustes.profissionais || []).find((p) => p.id === corpo.profissionalId)
      || (ajustes.profissionais || []).find((p) => p.ativo);
    const id = novoId();
    await db.prepare(
      `INSERT INTO agendamentos
        (id, codigo, data, hora, profissional_id, cliente_nome, cliente_telefone, dispositivo,
         servicos, total, duracao, observacao, status, origem, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, 'agendado', 'balcao', ?)`,
    ).bind(id, novoCodigo(), corpo.data, corpo.hora, prof?.id || null,
      limpar(corpo.nome, 60) || 'Cliente', soDigitos(corpo.telefone),
      JSON.stringify(escolhidos), dinheiro(escolhidos.reduce((s, x) => s + x.preco, 0)),
      escolhidos.reduce((s, x) => s + x.duracao, 0), limpar(corpo.observacao, 200), agora()).run();

    const doDia = await agendamentosDoDia(db, corpo.data);
    return { _status: 201, ok: true, agendamento: comFila(doDia.find((a) => a.id === id), doDia, ajustes) };
  }

  // /admin/agendamentos/:id/:acao
  if (partes[0] === 'agendamentos' && partes[1] && partes[2]) {
    const linha = await db.prepare('SELECT * FROM agendamentos WHERE id = ?').bind(partes[1]).first();
    if (!linha) falhar('Agendamento não encontrado.', 404);
    const alvo = paraAgendamento(linha);
    const acao = partes[2];

    if (acao === 'iniciar') {
      // só pode existir um cliente na cadeira por vez
      await db.prepare(
        `UPDATE agendamentos SET status = 'concluido', concluido_em = ?
          WHERE data = ? AND status = 'em_atendimento'`,
      ).bind(agora(), alvo.data).run();
      await db.prepare("UPDATE agendamentos SET status = 'em_atendimento', iniciado_em = ? WHERE id = ?")
        .bind(agora(), alvo.id).run();

      const doDia = await agendamentosDoDia(db, alvo.data);
      const proximos = proximosDaFila(doDia, alvo, 2);
      const avisados = [];

      if (proximos[0]) {
        const texto = `Chegou a sua vez! O ${config.barbeiro} está finalizando o cliente anterior. `
          + `Seu horário é ${proximos[0].hora} — já pode vir para a ${config.nome}.`;
        await registrarAviso(db, proximos[0], 'proximo', 'Você é o próximo! 💈', texto);
        avisados.push({ nome: proximos[0].cliente.nome, hora: proximos[0].hora, push: 1 });
      }
      if (proximos[1] && config.avisarSegundo !== false) {
        const texto = `Falta 1 cliente para a sua vez na ${config.nome}. Seu horário é ${proximos[1].hora}.`;
        await registrarAviso(db, proximos[1], 'quase', 'Sua vez está chegando', texto);
        avisados.push({ nome: proximos[1].cliente.nome, hora: proximos[1].hora, push: 1 });
      }

      return { ok: true, agendamento: comFila(doDia.find((a) => a.id === alvo.id) || alvo, doDia, ajustes), avisados };
    }

    if (acao === 'concluir') {
      await db.prepare("UPDATE agendamentos SET status = 'concluido', concluido_em = ? WHERE id = ?")
        .bind(agora(), alvo.id).run();
      return { ok: true };
    }

    if (acao === 'faltou') {
      await db.prepare("UPDATE agendamentos SET status = 'faltou', concluido_em = ? WHERE id = ?")
        .bind(agora(), alvo.id).run();
      return { ok: true };
    }

    if (acao === 'cancelar') {
      const motivo = limpar(corpo.motivo, 120);
      await db.prepare(
        "UPDATE agendamentos SET status = 'cancelado', cancelado_em = ?, cancelado_por = 'barbearia', motivo_cancelamento = ? WHERE id = ?",
      ).bind(agora(), motivo, alvo.id).run();

      const dataBR = alvo.data.split('-').reverse().join('/');
      await registrarAviso(db, alvo, 'cancelado', 'Horário cancelado',
        motivo
          ? `Seu horário de ${dataBR} às ${alvo.hora} foi cancelado. Motivo: ${motivo}`
          : `Seu horário de ${dataBR} às ${alvo.hora} foi cancelado pela barbearia. Fale com a gente para remarcar.`);
      return { ok: true };
    }

    if (acao === 'avisar') {
      const texto = limpar(corpo.texto, 160)
        || `${alvo.cliente.nome}, a ${config.nome} está te chamando! Seu horário é ${alvo.hora}.`;
      await registrarAviso(db, alvo, 'chamada', `${config.nome} te chamou 💈`, texto);
      return { ok: true, enviados: alvo.cliente.dispositivo ? 1 : 0 };
    }

    if (acao === 'mover') {
      if (!ehData(corpo.data) || !ehHora(corpo.hora)) falhar('Data ou horário inválido.');
      const doDia = await agendamentosDoDia(db, corpo.data);
      const livres = horariosLivres(ajustes, {
        data: corpo.data, duracao: alvo.duracao, agendamentos: doDia,
        profissionalId: alvo.profissionalId, ignorarId: alvo.id,
      });
      if (!livres.includes(corpo.hora)) falhar('Esse horário não está livre.', 409);
      await db.prepare('UPDATE agendamentos SET data = ?, hora = ? WHERE id = ?')
        .bind(corpo.data, corpo.hora, alvo.id).run();
      return { ok: true };
    }
  }

  // ------------------------------ serviços ---------------------------------
  if (rota === '/servicos' && metodo === 'GET') {
    return { servicos: [...(ajustes.servicos || [])].sort((a, b) => (a.ordem || 99) - (b.ordem || 99)) };
  }

  if (rota === '/servicos' && metodo === 'POST') {
    const nome = limpar(corpo.nome, 60);
    if (!nome) falhar('Dê um nome ao serviço.');
    const servico = {
      id: novoId(),
      nome,
      preco: Math.max(0, dinheiro(corpo.preco) || 0),
      duracao: Math.max(5, Number(corpo.duracao) || 30),
      descricao: limpar(corpo.descricao, 140),
      ativo: corpo.ativo !== false,
      ordem: (ajustes.servicos || []).length + 1,
    };
    await gravarAjuste(db, 'servicos', [...(ajustes.servicos || []), servico]);
    return { _status: 201, ok: true, servico };
  }

  if (partes[0] === 'servicos' && partes[1]) {
    let lista = [...(ajustes.servicos || [])];
    if (metodo === 'DELETE') {
      await gravarAjuste(db, 'servicos', lista.filter((s) => s.id !== partes[1]));
      return { ok: true };
    }
    const alvo = lista.find((s) => s.id === partes[1]);
    if (!alvo) falhar('Serviço não encontrado.', 404);
    if (corpo.nome !== undefined) alvo.nome = limpar(corpo.nome, 60) || alvo.nome;
    if (corpo.preco !== undefined) alvo.preco = Math.max(0, dinheiro(corpo.preco) || 0);
    if (corpo.duracao !== undefined) alvo.duracao = Math.max(5, Number(corpo.duracao) || 30);
    if (corpo.descricao !== undefined) alvo.descricao = limpar(corpo.descricao, 140);
    if (corpo.ativo !== undefined) alvo.ativo = !!corpo.ativo;
    await gravarAjuste(db, 'servicos', lista);
    return { ok: true, servico: alvo };
  }

  // --------------------------- profissionais -------------------------------
  if (rota === '/profissionais' && metodo === 'GET') return { profissionais: ajustes.profissionais || [] };

  if (rota === '/profissionais' && metodo === 'POST') {
    const nome = limpar(corpo.nome, 60);
    if (!nome) falhar('Informe o nome.');
    const prof = { id: novoId(), nome, apelido: nome.split(' ')[0], ativo: true, ordem: (ajustes.profissionais || []).length + 1 };
    await gravarAjuste(db, 'profissionais', [...(ajustes.profissionais || []), prof]);
    return { _status: 201, ok: true, profissional: prof };
  }

  if (partes[0] === 'profissionais' && partes[1]) {
    const lista = [...(ajustes.profissionais || [])];
    if (metodo === 'DELETE') {
      if (lista.length <= 1) falhar('Deixe pelo menos um profissional.');
      await gravarAjuste(db, 'profissionais', lista.filter((p) => p.id !== partes[1]));
      return { ok: true };
    }
    const alvo = lista.find((p) => p.id === partes[1]);
    if (!alvo) falhar('Profissional não encontrado.', 404);
    if (corpo.nome !== undefined) alvo.nome = limpar(corpo.nome, 60) || alvo.nome;
    if (corpo.ativo !== undefined) alvo.ativo = !!corpo.ativo;
    await gravarAjuste(db, 'profissionais', lista);
    return { ok: true, profissional: alvo };
  }

  // ------------------------------ horários ---------------------------------
  if (rota === '/horarios' && metodo === 'GET') {
    return { horarios: ajustes.horarios || {}, especiais: ajustes.horariosEspeciais || {}, bloqueios: ajustes.bloqueios || [] };
  }

  if (rota === '/horarios' && metodo === 'PUT') {
    const dia = String(Number(corpo.dia));
    if (!/^[0-6]$/.test(dia)) falhar('Dia da semana inválido.');
    const lista = [...new Set((corpo.horarios || []).filter(ehHora))].sort((a, b) => paraMinutos(a) - paraMinutos(b));
    await gravarAjuste(db, 'horarios', { ...(ajustes.horarios || {}), [dia]: lista });
    return { ok: true, dia, horarios: lista };
  }

  if (rota === '/horarios/dia' && metodo === 'PUT') {
    if (!ehData(corpo.data)) falhar('Data inválida.');
    const especiais = { ...(ajustes.horariosEspeciais || {}) };
    if (corpo.remover) delete especiais[corpo.data];
    else especiais[corpo.data] = [...new Set((corpo.horarios || []).filter(ehHora))].sort();
    await gravarAjuste(db, 'horariosEspeciais', especiais);
    return { ok: true };
  }

  if (rota === '/bloqueios' && metodo === 'GET') return { bloqueios: ajustes.bloqueios || [] };

  if (rota === '/bloqueios' && metodo === 'POST') {
    if (!ehData(corpo.data)) falhar('Data inválida.');
    const bloqueio = { id: novoId(), data: corpo.data, motivo: limpar(corpo.motivo, 80) || 'Fechado' };
    const lista = (ajustes.bloqueios || []).filter((b) => b.data !== corpo.data);
    await gravarAjuste(db, 'bloqueios', [...lista, bloqueio]);
    return { _status: 201, ok: true, bloqueio };
  }

  if (partes[0] === 'bloqueios' && partes[1] && metodo === 'DELETE') {
    await gravarAjuste(db, 'bloqueios', (ajustes.bloqueios || []).filter((b) => b.id !== partes[1]));
    return { ok: true };
  }

  // ---------------------------- configuração -------------------------------
  if (rota === '/config' && metodo === 'GET') {
    const { senhaAdmin, segredoSessao, ...resto } = config;
    return { config: resto };
  }

  if (rota === '/config' && metodo === 'PUT') {
    const novo = { ...config };
    for (const campo of ['nome', 'barbeiro', 'telefone', 'whatsapp', 'endereco', 'instagram', 'recado']) {
      if (corpo[campo] !== undefined) novo[campo] = limpar(corpo[campo], 160);
    }
    if (corpo.intervalo !== undefined) novo.intervalo = Math.max(5, Number(corpo.intervalo) || 30);
    if (corpo.diasFuturos !== undefined) novo.diasFuturos = Math.min(180, Math.max(1, Number(corpo.diasFuturos) || 30));
    if (corpo.antecedenciaMin !== undefined) novo.antecedenciaMin = Math.max(0, Number(corpo.antecedenciaMin) || 0);
    if (corpo.avisarSegundo !== undefined) novo.avisarSegundo = !!corpo.avisarSegundo;
    await gravarAjuste(db, 'config', novo);
    const { senhaAdmin, segredoSessao, ...resto } = novo;
    return { ok: true, config: resto };
  }

  if (rota === '/senha' && metodo === 'POST') {
    if (!await conferirSenha(corpo.atual || '', config.senhaAdmin)) falhar('Senha atual incorreta.', 401);
    if (String(corpo.nova || '').length < 4) falhar('A nova senha precisa de pelo menos 4 caracteres.');
    await gravarAjuste(db, 'config', { ...config, senhaAdmin: await criarHash(corpo.nova) });
    return { ok: true };
  }

  if (rota === '/relatorio') {
    const de = ehData(q.de) ? q.de : `${hojeISO().slice(0, 8)}01`;
    const ate = ehData(q.ate) ? q.ate : hojeISO();
    const { results } = await db.prepare(
      "SELECT servicos, total FROM agendamentos WHERE data BETWEEN ? AND ? AND status = 'concluido'",
    ).bind(de, ate).all();

    const porServico = new Map();
    for (const linha of results) {
      for (const s of JSON.parse(linha.servicos || '[]')) {
        const atual = porServico.get(s.nome) || { nome: s.nome, quantidade: 0, valor: 0 };
        atual.quantidade++;
        atual.valor = dinheiro(atual.valor + s.preco);
        porServico.set(s.nome, atual);
      }
    }
    const faturamento = dinheiro(results.reduce((s, a) => s + a.total, 0));
    return {
      de, ate,
      atendimentos: results.length,
      faturamento,
      ticketMedio: results.length ? dinheiro(faturamento / results.length) : 0,
      porServico: [...porServico.values()].sort((a, b) => b.valor - a.valor),
    };
  }

  falhar(`Rota do painel não encontrada: ${rota}`, 404);
  return null;
}
