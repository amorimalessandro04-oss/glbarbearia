// ---------------------------------------------------------------------------
// Painel do dono: fila do dia, agenda, serviços, horários e ajustes.
// ---------------------------------------------------------------------------
import {
  api, moeda, dataBR, pedacosData, somarDias, minutosParaTexto, telefoneBonito,
  toast, registrarSW, ativarNotificacoes, pushLigado, pintarMarca,
  dispositivo, ROTULOS,
} from './comum.js';

const $ = (id) => document.getElementById(id);

const estado = {
  config: {},
  servicos: [],
  profissionais: [],
  chavePush: null,
  hoje: null,
  dataAgenda: null,
  diaSemana: '1',
  horariosDoDia: [],
  editandoServico: null,
  encaixeMarcados: new Set(),
  atualizador: null,
};

// ================================= entrada =================================
async function entrar(senha) {
  const { token } = await api('/api/admin/login', { method: 'POST', corpo: { senha } });
  localStorage.setItem('gl_token', token);
  await abrirPainel();
}

$('btnEntrar').addEventListener('click', async () => {
  const botao = $('btnEntrar');
  botao.disabled = true;
  botao.innerHTML = '<span class="carregando"></span>';
  try {
    await entrar($('campoSenha').value);
  } catch (erro) {
    toast(erro.message, 'erro');
  } finally {
    botao.disabled = false;
    botao.textContent = 'Entrar';
  }
});

$('campoSenha').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnEntrar').click(); });

$('btnSair').addEventListener('click', () => {
  localStorage.removeItem('gl_token');
  clearInterval(estado.atualizador);
  $('telaPainel').classList.add('escondido');
  $('telaEntrada').classList.remove('escondido');
});

async function abrirPainel() {
  $('telaEntrada').classList.add('escondido');
  $('telaPainel').classList.remove('escondido');

  const publico = await api('/api/config');
  estado.chavePush = publico.chavePush;
  estado.hoje = publico.hoje;
  estado.dataAgenda = publico.hoje;
  pintarMarca(publico.barbearia);

  await Promise.all([carregarServicos(), carregarProfissionais(), carregarConfig()]);
  carregarHoje();
  carregarHorarios();
  carregarBloqueios();
  carregarRelatorio();

  $('campoDataAgenda').value = estado.hoje;
  atualizarSinoAdmin();

  clearInterval(estado.atualizador);
  estado.atualizador = setInterval(() => {
    if (!$('pgHoje').classList.contains('escondido')) carregarHoje();
  }, 20000);
}

// ================================ navegacao ================================
document.querySelectorAll('.menu-baixo button').forEach((botao) => {
  botao.addEventListener('click', () => {
    const pagina = botao.dataset.pagina;
    document.querySelectorAll('.menu-baixo button').forEach((b) => b.classList.toggle('ativo', b === botao));
    ['Hoje', 'Agenda', 'Servicos', 'Horarios', 'Ajustes'].forEach((nome) => {
      $(`pg${nome}`).classList.toggle('escondido', nome !== pagina);
    });
    window.scrollTo({ top: 0 });
    if (pagina === 'Hoje') carregarHoje();
    if (pagina === 'Agenda') carregarAgenda();
    if (pagina === 'Ajustes') carregarRelatorio();
  });
});

// ================================== hoje ===================================
async function carregarHoje() {
  try {
    const resumo = await api('/api/admin/resumo');
    estado.hoje = resumo.hoje;
    $('subTopo').textContent = `${pedacosData(resumo.hoje).semana}, ${dataBR(resumo.hoje)} · ${resumo.agora}`;

    const n = resumo.numeros;
    $('numeros').innerHTML = `
      <div class="numero"><small>Na fila hoje</small><b>${n.agendadosHoje}</b></div>
      <div class="numero"><small>Já atendidos</small><b>${n.concluidosHoje}</b></div>
      <div class="numero"><small>Entrou hoje</small><b>${moeda(n.faturadoHoje)}</b></div>
      <div class="numero"><small>Falta entrar</small><b>${moeda(n.previstoHoje)}</b></div>`;

    desenharFila($('filaHoje'), resumo.fila, true);
  } catch (erro) {
    if (erro.status === 401) return $('btnSair').click();
    toast(erro.message, 'erro');
  }
}

function desenharFila(caixa, lista, ehHoje) {
  if (!lista.length) {
    caixa.innerHTML = '<div class="vazio">Nenhum cliente marcado nesse dia.</div>';
    return;
  }

  caixa.innerHTML = lista.map((a) => {
    const ativo = a.status === 'agendado' || a.status === 'em_atendimento';
    const atendendo = a.status === 'em_atendimento';
    const servicos = a.servicos.map((s) => escapar(s.nome)).join(' + ');
    const telefone = a.cliente?.telefone;

    return `
      <div class="agendamento ${atendendo ? 'atendendo' : ''}">
        <div class="cabeca">
          <div class="horario">${a.hora}</div>
          <div style="flex:1;min-width:0">
            <div class="nome">${escapar(a.cliente?.nome || 'Cliente')}</div>
            <div class="detalhe">${telefoneBonito(telefone)} · ${a.codigo}</div>
          </div>
          <span class="etiqueta ${a.status}">${ROTULOS[a.status] || a.status}</span>
        </div>
        <div class="detalhe">
          ${servicos} · ${minutosParaTexto(a.duracao)}
          <b style="color:var(--dourado)"> · ${moeda(a.total)}</b>
          ${a.observacao ? `<br><i>“${escapar(a.observacao)}”</i>` : ''}
        </div>
        <div class="acoes">
          ${ativo && !atendendo ? `<button class="btn pequeno ouro" data-acao="iniciar" data-id="${a.id}">▶ Iniciar</button>` : ''}
          ${atendendo ? `<button class="btn pequeno verde" data-acao="concluir" data-id="${a.id}">✓ Terminei</button>` : ''}
          ${ativo ? `<button class="btn pequeno" data-acao="avisar" data-id="${a.id}">🔔 Chamar</button>` : ''}
          ${telefone ? `<a class="btn pequeno" target="_blank" rel="noopener"
              href="https://wa.me/55${telefone}?text=${encodeURIComponent(mensagemWhats(a))}">WhatsApp</a>` : ''}
          ${ativo ? `<button class="btn pequeno" data-acao="faltou" data-id="${a.id}">Não veio</button>` : ''}
          ${ativo ? `<button class="btn pequeno vermelho" data-acao="cancelar" data-id="${a.id}">Cancelar</button>` : ''}
        </div>
      </div>`;
  }).join('');

  caixa.querySelectorAll('[data-acao]').forEach((botao) => {
    botao.addEventListener('click', () => executar(botao.dataset.acao, botao.dataset.id, ehHoje));
  });
}

function mensagemWhats(a) {
  return `Olá ${a.cliente?.nome}! Aqui é da ${estado.config.nome || 'GL Barbearia'}. `
    + `Seu horário é ${dataBR(a.data)} às ${a.hora} (${a.servicos.map((s) => s.nome).join(' + ')}).`;
}

async function executar(acao, id, ehHoje) {
  const perguntas = {
    cancelar: 'Cancelar esse horário? O cliente será avisado.',
    faltou: 'Marcar que o cliente não apareceu?',
    iniciar: null,
    concluir: null,
    avisar: null,
  };
  if (perguntas[acao] && !confirm(perguntas[acao])) return;

  try {
    const resposta = await api(`/api/admin/agendamentos/${id}/${acao}`, { method: 'POST', corpo: {} });

    if (acao === 'iniciar') {
      const avisados = resposta.avisados || [];
      if (!avisados.length) toast('Atendimento iniciado. Não há próximo cliente na fila.', 'ok');
      else {
        const primeiro = avisados[0];
        toast(primeiro.push
          ? `Atendimento iniciado. ${primeiro.nome} foi avisado que é o próximo.`
          : `Atendimento iniciado. ${primeiro.nome} é o próximo (o aparelho dele não tem notificação ligada).`,
        'ok');
      }
    }
    if (acao === 'avisar') {
      toast(resposta.enviados ? 'Cliente chamado!' : 'O cliente não ligou as notificações no aparelho dele.',
        resposta.enviados ? 'ok' : 'erro');
    }
    if (acao === 'concluir') toast('Atendimento concluído.', 'ok');
    if (acao === 'cancelar') toast('Horário cancelado.', 'ok');

    if (ehHoje) carregarHoje(); else carregarAgenda();
  } catch (erro) {
    toast(erro.message, 'erro');
  }
}

// ================================= agenda ==================================
async function carregarAgenda() {
  const data = $('campoDataAgenda').value || estado.hoje;
  estado.dataAgenda = data;
  const caixa = $('listaAgenda');
  caixa.innerHTML = '<div class="vazio"><span class="carregando"></span></div>';
  try {
    const resposta = await api(`/api/admin/agenda?data=${data}`);
    const p = pedacosData(data);
    if (resposta.fechado) {
      caixa.innerHTML = `<div class="aviso" style="margin-bottom:12px">
          ${p.semana}, ${dataBR(data)}: a barbearia está fechada nesse dia.</div>`;
      if (resposta.agendamentos.length) desenharFila(document.createElement('div'), [], false);
    }
    const destino = document.createElement('div');
    desenharFila(destino, resposta.agendamentos, false);
    caixa.innerHTML = (resposta.fechado
      ? `<div class="aviso" style="margin-bottom:12px">${p.semana}, ${dataBR(data)}: fechado.</div>` : '')
      + destino.innerHTML;

    caixa.querySelectorAll('[data-acao]').forEach((botao) => {
      botao.addEventListener('click', () => executar(botao.dataset.acao, botao.dataset.id, false));
    });
  } catch (erro) {
    caixa.innerHTML = `<div class="vazio">${escapar(erro.message)}</div>`;
  }
}

$('campoDataAgenda').addEventListener('change', carregarAgenda);
$('diaAntes').addEventListener('click', () => {
  $('campoDataAgenda').value = somarDias($('campoDataAgenda').value || estado.hoje, -1);
  carregarAgenda();
});
$('diaDepois').addEventListener('click', () => {
  $('campoDataAgenda').value = somarDias($('campoDataAgenda').value || estado.hoje, 1);
  carregarAgenda();
});

// ================================ encaixe ==================================
$('btnEncaixe').addEventListener('click', () => {
  estado.encaixeMarcados.clear();
  $('encNome').value = '';
  $('encTelefone').value = '';
  $('encData').value = estado.dataAgenda || estado.hoje;
  $('encHora').value = '';
  $('encServicos').innerHTML = estado.servicos.filter((s) => s.ativo).map((s) => `
    <div class="servico" data-id="${s.id}">
      <div class="caixinha"></div>
      <div class="info"><b>${escapar(s.nome)}</b><small>${minutosParaTexto(s.duracao)}</small></div>
      <div class="preco">${moeda(s.preco)}</div>
    </div>`).join('');

  $('encServicos').querySelectorAll('.servico').forEach((elemento) => {
    elemento.addEventListener('click', () => {
      const id = elemento.dataset.id;
      if (estado.encaixeMarcados.has(id)) estado.encaixeMarcados.delete(id);
      else estado.encaixeMarcados.add(id);
      elemento.classList.toggle('marcado', estado.encaixeMarcados.has(id));
      const total = estado.servicos
        .filter((s) => estado.encaixeMarcados.has(s.id))
        .reduce((soma, s) => soma + s.preco, 0);
      $('encTotal').textContent = moeda(total);
    });
  });

  $('encTotal').textContent = moeda(0);
  $('modalEncaixe').classList.add('aberto');
});

$('btnFechaEncaixe').addEventListener('click', () => $('modalEncaixe').classList.remove('aberto'));

$('btnSalvarEncaixe').addEventListener('click', async () => {
  if (!estado.encaixeMarcados.size) return toast('Marque os serviços.', 'erro');
  if (!$('encData').value || !$('encHora').value) return toast('Informe a data e a hora.', 'erro');
  try {
    await api('/api/admin/agendamentos', {
      method: 'POST',
      corpo: {
        nome: $('encNome').value.trim() || 'Cliente',
        telefone: $('encTelefone').value,
        data: $('encData').value,
        hora: $('encHora').value,
        servicos: [...estado.encaixeMarcados],
      },
    });
    $('modalEncaixe').classList.remove('aberto');
    toast('Cliente encaixado.', 'ok');
    $('campoDataAgenda').value = $('encData').value;
    carregarAgenda();
    carregarHoje();
  } catch (erro) {
    toast(erro.message, 'erro');
  }
});

// ================================ servicos =================================
async function carregarServicos() {
  const { servicos } = await api('/api/admin/servicos');
  estado.servicos = servicos;
  $('listaServicosAdmin').innerHTML = servicos.map((s) => `
    <div class="agendamento" style="border-left-color:${s.ativo ? 'var(--dourado)' : 'var(--linha)'}">
      <div class="cabeca">
        <div style="flex:1;min-width:0">
          <div class="nome">${escapar(s.nome)} ${s.ativo ? '' : '<span class="etiqueta faltou">Escondido</span>'}</div>
          <div class="detalhe">${minutosParaTexto(s.duracao)} · ${escapar(s.descricao || '')}</div>
        </div>
        <div class="horario">${moeda(s.preco)}</div>
      </div>
      <div class="acoes">
        <button class="btn pequeno" data-editar="${s.id}">✏️ Editar</button>
        <button class="btn pequeno" data-alternar="${s.id}">${s.ativo ? '🙈 Esconder' : '👁 Mostrar'}</button>
        <button class="btn pequeno vermelho" data-apagar="${s.id}">Excluir</button>
      </div>
    </div>`).join('');

  $('listaServicosAdmin').querySelectorAll('[data-editar]').forEach((b) =>
    b.addEventListener('click', () => abrirServico(b.dataset.editar)));
  $('listaServicosAdmin').querySelectorAll('[data-alternar]').forEach((b) =>
    b.addEventListener('click', async () => {
      const servico = estado.servicos.find((s) => s.id === b.dataset.alternar);
      await api(`/api/admin/servicos/${servico.id}`, { method: 'PUT', corpo: { ativo: !servico.ativo } });
      carregarServicos();
    }));
  $('listaServicosAdmin').querySelectorAll('[data-apagar]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('Excluir esse serviço? Os agendamentos antigos continuam guardados.')) return;
      await api(`/api/admin/servicos/${b.dataset.apagar}`, { method: 'DELETE' });
      toast('Serviço excluído.', 'ok');
      carregarServicos();
    }));
}

function abrirServico(id) {
  const servico = estado.servicos.find((s) => s.id === id);
  estado.editandoServico = id || null;
  $('tituloServico').textContent = servico ? 'Editar serviço' : 'Novo serviço';
  $('servNome').value = servico?.nome || '';
  $('servPreco').value = servico?.preco ?? '';
  $('servDuracao').value = servico?.duracao ?? 30;
  $('servDescricao').value = servico?.descricao || '';
  $('servAtivo').checked = servico ? !!servico.ativo : true;
  $('modalServico').classList.add('aberto');
}

$('btnNovoServico').addEventListener('click', () => abrirServico(null));
$('btnFechaServico').addEventListener('click', () => $('modalServico').classList.remove('aberto'));

$('btnSalvarServico').addEventListener('click', async () => {
  const corpo = {
    nome: $('servNome').value.trim(),
    preco: Number($('servPreco').value) || 0,
    duracao: Number($('servDuracao').value) || 30,
    descricao: $('servDescricao').value.trim(),
    ativo: $('servAtivo').checked,
  };
  if (!corpo.nome) return toast('Dê um nome ao serviço.', 'erro');

  try {
    if (estado.editandoServico) {
      await api(`/api/admin/servicos/${estado.editandoServico}`, { method: 'PUT', corpo });
    } else {
      await api('/api/admin/servicos', { method: 'POST', corpo });
    }
    $('modalServico').classList.remove('aberto');
    toast('Serviço salvo.', 'ok');
    carregarServicos();
  } catch (erro) {
    toast(erro.message, 'erro');
  }
});

// ================================ horarios =================================
async function carregarHorarios() {
  const { horarios } = await api('/api/admin/horarios');
  estado.todosHorarios = horarios;
  estado.horariosDoDia = [...(horarios[estado.diaSemana] || [])];
  desenharGradeAdmin();
}

function desenharGradeAdmin() {
  const grade = $('gradeAdmin');
  if (!estado.horariosDoDia.length) {
    grade.innerHTML = '<div class="vazio" style="grid-column:1/-1">Fechado nesse dia da semana.</div>';
    return;
  }
  grade.innerHTML = estado.horariosDoDia
    .map((hora) => `<div class="hora ativo" data-hora="${hora}">${hora}<div style="font-size:.6rem;opacity:.7">tocar p/ tirar</div></div>`)
    .join('');

  grade.querySelectorAll('.hora').forEach((elemento) => {
    elemento.addEventListener('click', () => {
      estado.horariosDoDia = estado.horariosDoDia.filter((h) => h !== elemento.dataset.hora);
      desenharGradeAdmin();
    });
  });
}

$('selDiaSemana').addEventListener('change', (e) => {
  estado.diaSemana = e.target.value;
  estado.horariosDoDia = [...(estado.todosHorarios?.[estado.diaSemana] || [])];
  desenharGradeAdmin();
});

$('btnAddHorario').addEventListener('click', () => {
  const digitado = prompt('Qual horário quer adicionar? (formato 24h, ex.: 19:00)');
  if (!digitado) return;
  const hora = digitado.trim().replace('h', ':').padStart(5, '0');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return toast('Formato inválido. Use HH:MM, ex.: 19:30.', 'erro');
  if (estado.horariosDoDia.includes(hora)) return toast('Esse horário já está na lista.', 'erro');
  estado.horariosDoDia = [...estado.horariosDoDia, hora].sort();
  desenharGradeAdmin();
});

$('btnSalvarHorarios').addEventListener('click', async () => {
  try {
    await api('/api/admin/horarios', {
      method: 'PUT',
      corpo: { dia: Number(estado.diaSemana), horarios: estado.horariosDoDia },
    });
    estado.todosHorarios[estado.diaSemana] = [...estado.horariosDoDia];
    toast('Horários salvos.', 'ok');
  } catch (erro) {
    toast(erro.message, 'erro');
  }
});

$('btnCopiarDia').addEventListener('click', async () => {
  if (!confirm('Copiar esses horários para segunda a sábado?')) return;
  try {
    for (const dia of [1, 2, 3, 4, 5, 6]) {
      await api('/api/admin/horarios', { method: 'PUT', corpo: { dia, horarios: estado.horariosDoDia } });
      estado.todosHorarios[dia] = [...estado.horariosDoDia];
    }
    toast('Copiado para a semana inteira.', 'ok');
  } catch (erro) {
    toast(erro.message, 'erro');
  }
});

// ------------------------------- bloqueios ---------------------------------
async function carregarBloqueios() {
  const { bloqueios } = await api('/api/admin/bloqueios');
  const caixa = $('listaBloqueios');
  if (!bloqueios.length) {
    caixa.innerHTML = '<div class="vazio">Nenhum dia fechado marcado.</div>';
    return;
  }
  caixa.innerHTML = bloqueios
    .sort((a, b) => a.data.localeCompare(b.data))
    .map((b) => `
      <div class="cartao linha-flex" style="margin-bottom:8px">
        <div>
          <b>${dataBR(b.data)}</b>
          <div class="detalhe" style="font-size:.8rem;color:var(--texto-fraco)">${escapar(b.motivo)}</div>
        </div>
        <span class="espaco"></span>
        <button class="btn pequeno vermelho" data-abrir="${b.id}">Reabrir</button>
      </div>`).join('');

  caixa.querySelectorAll('[data-abrir]').forEach((botao) =>
    botao.addEventListener('click', async () => {
      await api(`/api/admin/bloqueios/${botao.dataset.abrir}`, { method: 'DELETE' });
      toast('Dia reaberto.', 'ok');
      carregarBloqueios();
    }));
}

$('btnBloquear').addEventListener('click', async () => {
  const data = $('campoBloqueio').value;
  if (!data) return toast('Escolha a data.', 'erro');
  const motivo = prompt('Motivo (aparece só para você):', 'Fechado') || 'Fechado';
  try {
    await api('/api/admin/bloqueios', { method: 'POST', corpo: { data, motivo } });
    toast('Dia fechado para agendamento.', 'ok');
    carregarBloqueios();
  } catch (erro) {
    toast(erro.message, 'erro');
  }
});

// ================================= ajustes =================================
async function carregarConfig() {
  const { config } = await api('/api/admin/config');
  estado.config = config;
  $('cfgNome').value = config.nome || '';
  $('cfgBarbeiro').value = config.barbeiro || '';
  $('cfgRecado').value = config.recado || '';
  $('cfgWhatsapp').value = config.whatsapp || '';
  $('cfgInstagram').value = config.instagram || '';
  $('cfgEndereco').value = config.endereco || '';
  $('cfgAntecedencia').value = config.antecedenciaMin ?? 30;
  $('cfgDias').value = config.diasFuturos ?? 30;
}

$('btnSalvarConfig').addEventListener('click', async () => {
  try {
    await api('/api/admin/config', {
      method: 'PUT',
      corpo: {
        nome: $('cfgNome').value,
        barbeiro: $('cfgBarbeiro').value,
        recado: $('cfgRecado').value,
        whatsapp: $('cfgWhatsapp').value,
        instagram: $('cfgInstagram').value,
        endereco: $('cfgEndereco').value,
        antecedenciaMin: Number($('cfgAntecedencia').value),
        diasFuturos: Number($('cfgDias').value),
      },
    });
    toast('Dados salvos.', 'ok');
    carregarConfig();
  } catch (erro) {
    toast(erro.message, 'erro');
  }
});

async function carregarProfissionais() {
  const { profissionais } = await api('/api/admin/profissionais');
  estado.profissionais = profissionais;
  $('listaProfissionais').innerHTML = profissionais.map((p) => `
    <div class="cartao linha-flex" style="margin-bottom:8px">
      <div>
        <b>${escapar(p.nome)}</b>
        <div style="font-size:.8rem;color:var(--texto-fraco)">${p.ativo ? 'Atendendo' : 'Fora da agenda'}</div>
      </div>
      <span class="espaco"></span>
      <button class="btn pequeno" data-renomear="${p.id}">Renomear</button>
      <button class="btn pequeno" data-ativar="${p.id}">${p.ativo ? 'Desativar' : 'Ativar'}</button>
    </div>`).join('');

  $('listaProfissionais').querySelectorAll('[data-renomear]').forEach((b) =>
    b.addEventListener('click', async () => {
      const prof = profissionais.find((p) => p.id === b.dataset.renomear);
      const nome = prompt('Nome do profissional:', prof.nome);
      if (!nome) return;
      await api(`/api/admin/profissionais/${prof.id}`, { method: 'PUT', corpo: { nome } });
      carregarProfissionais();
    }));
  $('listaProfissionais').querySelectorAll('[data-ativar]').forEach((b) =>
    b.addEventListener('click', async () => {
      const prof = profissionais.find((p) => p.id === b.dataset.ativar);
      await api(`/api/admin/profissionais/${prof.id}`, { method: 'PUT', corpo: { ativo: !prof.ativo } });
      carregarProfissionais();
    }));
}

$('btnNovoProfissional').addEventListener('click', async () => {
  const nome = prompt('Nome do novo profissional:');
  if (!nome) return;
  await api('/api/admin/profissionais', { method: 'POST', corpo: { nome } });
  toast('Profissional adicionado.', 'ok');
  carregarProfissionais();
});

async function carregarRelatorio() {
  try {
    const inicio = (estado.hoje || '').slice(0, 8) + '01';
    const r = await api(`/api/admin/relatorio?de=${inicio}&ate=${estado.hoje}`);
    $('relatorio').innerHTML = `
      <div class="numeros" style="margin-bottom:12px">
        <div class="numero"><small>Atendimentos</small><b>${r.atendimentos}</b></div>
        <div class="numero"><small>Faturamento</small><b>${moeda(r.faturamento)}</b></div>
      </div>
      <div style="font-size:.8rem;color:var(--texto-fraco);margin-bottom:8px">
        Ticket médio: <b style="color:var(--dourado)">${moeda(r.ticketMedio)}</b>
      </div>
      ${r.porServico.map((s) => `
        <div class="linha-flex" style="padding:6px 0;border-top:1px solid var(--linha)">
          <span>${escapar(s.nome)} <small style="color:var(--texto-fraco)">×${s.quantidade}</small></span>
          <span class="espaco"></span><b style="color:var(--dourado)">${moeda(s.valor)}</b>
        </div>`).join('') || '<div class="vazio">Nenhum atendimento concluído neste mês ainda.</div>'}`;
  } catch (erro) {
    $('relatorio').innerHTML = `<div class="vazio">${escapar(erro.message)}</div>`;
  }
}

$('btnTrocarSenha').addEventListener('click', async () => {
  try {
    await api('/api/admin/senha', {
      method: 'POST',
      corpo: { atual: $('senhaAtual').value, nova: $('senhaNova').value },
    });
    $('senhaAtual').value = '';
    $('senhaNova').value = '';
    toast('Senha trocada.', 'ok');
  } catch (erro) {
    toast(erro.message, 'erro');
  }
});

// ============================== notificacoes ===============================
$('btnSinoAdmin').addEventListener('click', async () => {
  if (pushLigado()) return toast('Notificações já ligadas neste aparelho.', 'ok');
  const resultado = await ativarNotificacoes(estado.chavePush, 'admin');
  toast(resultado.ok ? 'Pronto! Você será avisado de cada novo agendamento.' : resultado.motivo,
    resultado.ok ? 'ok' : 'erro');
  atualizarSinoAdmin();
});

function atualizarSinoAdmin() {
  $('btnSinoAdmin').textContent = pushLigado() ? '🔔' : '🔕';
}

// ================================== apoio ==================================
function escapar(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

document.querySelectorAll('.fundo-modal').forEach((fundo) => {
  fundo.addEventListener('click', (evento) => {
    if (evento.target === fundo) fundo.classList.remove('aberto');
  });
});

// ============================== inicializacao ==============================
registrarSW();
if (localStorage.getItem('gl_token')) {
  abrirPainel().catch(() => {
    localStorage.removeItem('gl_token');
    $('telaEntrada').classList.remove('escondido');
    $('telaPainel').classList.add('escondido');
  });
}
