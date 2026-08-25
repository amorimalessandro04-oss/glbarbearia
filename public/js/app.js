// ---------------------------------------------------------------------------
// Tela do cliente: escolher servicos, ver o total, marcar horario e
// acompanhar a fila.
// ---------------------------------------------------------------------------
import {
  api, dispositivo, moeda, dataBR, pedacosData, somarDias, minutosParaTexto,
  toast, registrarSW, ativarNotificacoes, pushLigado, avisoLocal, pintarMarca,
  ROTULOS,
} from './comum.js';

const $ = (id) => document.getElementById(id);

const estado = {
  barbearia: {},
  servicos: [],
  profissionais: [],
  chavePush: null,
  marcados: new Set(),
  profissionalId: null,
  data: null,
  hora: null,
  livres: [],
  inicioTira: null,
  hoje: null,
  meus: [],
  posicoes: new Map(),        // guarda a posicao anterior de cada agendamento
  avisosMostrados: new Set(), // para nao repetir o mesmo aviso na tela
};

// ============================== inicializacao ==============================
async function iniciar() {
  registrarSW();

  try {
    const config = await api('/api/config');
    estado.barbearia = config.barbearia;
    estado.servicos = config.servicos;
    estado.profissionais = config.profissionais;
    estado.chavePush = config.chavePush;
    estado.hoje = config.hoje;
    estado.inicioTira = config.hoje;
    estado.profissionalId = config.profissionais[0]?.id || null;

    pintarMarca(config.barbearia);
    montarServicos();
    montarProfissionais();
    montarTira();
    atualizarBarra();
  } catch (erro) {
    $('listaServicos').innerHTML =
      `<div class="vazio">Não consegui carregar os serviços.<br><small>${erro.message}</small></div>`;
  }

  carregarMeus();
  setInterval(carregarMeus, 25000);

  const parametros = new URLSearchParams(location.search);
  if (parametros.get('ver') === 'meus') trocarAba('meus');

  navigator.serviceWorker?.addEventListener?.('message', (evento) => {
    if (evento.data?.tipo === 'notificacao-clicada') {
      trocarAba('meus');
      carregarMeus();
    }
  });

  atualizarSino();
}

// ================================ servicos =================================
function montarServicos() {
  const lista = $('listaServicos');
  if (!estado.servicos.length) {
    lista.innerHTML = '<div class="vazio">A barbearia ainda não cadastrou os serviços.</div>';
    return;
  }

  lista.innerHTML = estado.servicos.map((s) => `
    <div class="servico" data-id="${s.id}">
      <div class="caixinha"></div>
      <div class="info">
        <b>${escapar(s.nome)}</b>
        <small>${escapar(s.descricao || '')} ${s.descricao ? '·' : ''} ${minutosParaTexto(s.duracao)}</small>
      </div>
      <div class="preco">${moeda(s.preco)}</div>
    </div>
  `).join('');

  lista.querySelectorAll('.servico').forEach((elemento) => {
    elemento.addEventListener('click', () => alternarServico(elemento.dataset.id, elemento));
  });
}

function alternarServico(id, elemento) {
  if (estado.marcados.has(id)) estado.marcados.delete(id);
  else estado.marcados.add(id);

  elemento.classList.toggle('marcado', estado.marcados.has(id));
  navigator.vibrate?.(12);

  // trocar de serviço muda a duração: os horários precisam ser recalculados
  estado.hora = null;
  atualizarBarra();
  if (estado.marcados.size && estado.data) carregarHorarios();
  if (!estado.marcados.size) {
    $('secaoQuando').classList.add('escondido');
    $('secaoHorario').classList.add('escondido');
    $('secaoResumo').classList.add('escondido');
  } else {
    $('secaoQuando').classList.remove('escondido');
  }
}

const escolhidos = () => estado.servicos.filter((s) => estado.marcados.has(s.id));
const totalGeral = () => escolhidos().reduce((soma, s) => soma + s.preco, 0);
const duracaoGeral = () => escolhidos().reduce((soma, s) => soma + s.duracao, 0);

// =============================== barra do total ============================
function atualizarBarra() {
  const lista = escolhidos();
  const barra = $('barraTotal');
  barra.classList.remove('escondido');

  $('valorTotal').textContent = moeda(totalGeral());
  $('resumoServicos').textContent = lista.length
    ? `${lista.length} ${lista.length === 1 ? 'serviço' : 'serviços'} · ${minutosParaTexto(duracaoGeral())}`
    : 'Nenhum serviço marcado';

  const botao = $('btnPrincipal');
  if (!lista.length) {
    botao.disabled = true;
    botao.textContent = 'Escolha um serviço';
  } else if (!estado.data) {
    botao.disabled = false;
    botao.textContent = 'Escolher o dia';
  } else if (!estado.hora) {
    botao.disabled = false;
    botao.textContent = 'Escolher a hora';
  } else {
    botao.disabled = false;
    botao.textContent = 'Confirmar horário';
  }

  const passos = $('passos').children;
  passos[0].classList.toggle('feito', lista.length > 0);
  passos[1].classList.toggle('feito', !!estado.data);
  passos[2].classList.toggle('feito', !!estado.hora);

  montarResumo();
}

$('btnPrincipal').addEventListener('click', () => {
  if (!estado.marcados.size) return;
  if (!estado.data) return rolarPara('secaoQuando');
  if (!estado.hora) return rolarPara('secaoHorario');
  abrirDados();
});

function rolarPara(id) {
  $(id).classList.remove('escondido');
  $(id).scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ============================== profissionais ==============================
function montarProfissionais() {
  if (estado.profissionais.length <= 1) return;
  $('caixaProfissionais').classList.remove('escondido');
  $('selProfissional').innerHTML = estado.profissionais
    .map((p) => `<option value="${p.id}">${escapar(p.nome)}</option>`).join('');
  $('selProfissional').addEventListener('change', (e) => {
    estado.profissionalId = e.target.value;
    estado.hora = null;
    if (estado.data) carregarHorarios();
    atualizarBarra();
  });
}

// ================================== datas ==================================
function montarTira() {
  const tira = $('tiraDatas');
  const dias = [];
  for (let i = 0; i < 7; i++) dias.push(somarDias(estado.inicioTira, i));

  const primeiro = pedacosData(dias[0]);
  const ultimo = pedacosData(dias[6]);
  $('rotuloMes').textContent = primeiro.mes === ultimo.mes
    ? `${primeiro.mes.toUpperCase()} · ${dias[0].slice(0, 4)}`
    : `${primeiro.mes.toUpperCase()} — ${ultimo.mes.toUpperCase()}`;

  tira.innerHTML = dias.map((data) => {
    const p = pedacosData(data);
    const passado = data < estado.hoje;
    return `<div class="dia ${data === estado.data ? 'ativo' : ''} ${passado ? 'fechado' : ''}"
                 data-data="${data}" ${passado ? 'data-bloqueado="1"' : ''}>
              <small>${p.semanaCurta}</small>
              <b>${p.dia}</b>
              <span class="mes">${p.mes}</span>
            </div>`;
  }).join('');

  tira.querySelectorAll('.dia').forEach((elemento) => {
    elemento.addEventListener('click', () => {
      if (elemento.dataset.bloqueado) return toast('Esse dia já passou.', 'erro');
      estado.data = elemento.dataset.data;
      estado.hora = null;
      tira.querySelectorAll('.dia').forEach((d) => d.classList.remove('ativo'));
      elemento.classList.add('ativo');
      carregarHorarios();
      atualizarBarra();
    });
  });

  $('semanaAntes').disabled = estado.inicioTira <= estado.hoje;
}

$('semanaAntes').addEventListener('click', () => {
  const novo = somarDias(estado.inicioTira, -7);
  estado.inicioTira = novo < estado.hoje ? estado.hoje : novo;
  montarTira();
});
$('semanaDepois').addEventListener('click', () => {
  estado.inicioTira = somarDias(estado.inicioTira, 7);
  montarTira();
});

// ================================= horarios ================================
async function carregarHorarios() {
  const secao = $('secaoHorario');
  const grade = $('gradeHorarios');
  secao.classList.remove('escondido');
  grade.innerHTML = '<div class="vazio"><span class="carregando"></span></div>';
  $('semHorario').classList.add('escondido');

  try {
    const resposta = await api(
      `/api/horarios?data=${estado.data}&duracao=${duracaoGeral()}`
      + (estado.profissionalId ? `&profissionalId=${estado.profissionalId}` : ''),
    );
    estado.livres = resposta.livres;

    if (!resposta.grade.length) {
      grade.innerHTML = '';
      $('semHorario').textContent = 'A barbearia não abre nesse dia.';
      $('semHorario').classList.remove('escondido');
      return;
    }
    if (!resposta.livres.length) {
      grade.innerHTML = '';
      $('semHorario').textContent = 'Todos os horários desse dia já foram preenchidos. Escolha outro dia.';
      $('semHorario').classList.remove('escondido');
      return;
    }

    // mostra a grade inteira: o que estiver ocupado aparece riscado
    grade.innerHTML = resposta.grade.map((hora) => {
      const livre = resposta.livres.includes(hora);
      return `<div class="hora ${livre ? '' : 'ocupado'}" data-hora="${hora}">${hora}</div>`;
    }).join('');

    grade.querySelectorAll('.hora:not(.ocupado)').forEach((elemento) => {
      elemento.addEventListener('click', () => {
        estado.hora = elemento.dataset.hora;
        grade.querySelectorAll('.hora').forEach((h) => h.classList.remove('ativo'));
        elemento.classList.add('ativo');
        navigator.vibrate?.(12);
        atualizarBarra();
        rolarPara('secaoResumo');
      });
    });
  } catch (erro) {
    grade.innerHTML = `<div class="vazio">${escapar(erro.message)}</div>`;
  }
}

// ================================== resumo =================================
function montarResumo() {
  const secao = $('secaoResumo');
  if (!estado.marcados.size || !estado.data || !estado.hora) {
    secao.classList.add('escondido');
    return;
  }
  secao.classList.remove('escondido');
  $('resumo').innerHTML = htmlResumo();
}

function htmlResumo() {
  const p = pedacosData(estado.data);
  const linhas = escolhidos()
    .map((s) => `<div class="linha-flex" style="padding:5px 0">
        <span>${escapar(s.nome)}</span><span class="espaco"></span>
        <b style="color:var(--dourado)">${moeda(s.preco)}</b></div>`)
    .join('');

  return `
    <div style="font-weight:800;font-size:1.05rem;margin-bottom:4px">
      ${p.semana}, ${p.dia} de ${p.mes} · ${estado.hora}
    </div>
    <div style="color:var(--texto-fraco);font-size:.84rem;margin-bottom:12px">
      Duração aproximada: ${minutosParaTexto(duracaoGeral())}
    </div>
    <div style="border-top:1px solid var(--linha);padding-top:10px">${linhas}</div>
    <div class="linha-flex" style="border-top:1px solid var(--linha);margin-top:10px;padding-top:10px">
      <b>Total</b><span class="espaco"></span>
      <b style="color:var(--dourado);font-size:1.3rem">${moeda(totalGeral())}</b>
    </div>`;
}

// ============================ confirmar horario ============================
function abrirDados() {
  $('confirmaResumo').innerHTML = htmlResumo();
  $('campoNome').value = localStorage.getItem('gl_nome') || '';
  $('campoTelefone').value = localStorage.getItem('gl_telefone') || '';
  $('modalDados').classList.add('aberto');
}

$('btnFechaDados').addEventListener('click', () => $('modalDados').classList.remove('aberto'));

$('campoTelefone').addEventListener('input', (e) => {
  const d = e.target.value.replace(/\D/g, '').slice(0, 11);
  e.target.value = d.length > 6
    ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
    : d.length > 2 ? `(${d.slice(0, 2)}) ${d.slice(2)}` : d;
});

$('btnConfirmar').addEventListener('click', async () => {
  const botao = $('btnConfirmar');
  const nome = $('campoNome').value.trim();
  const telefone = $('campoTelefone').value.replace(/\D/g, '');

  if (nome.length < 2) return toast('Escreva o seu nome.', 'erro');
  if (telefone.length < 10) return toast('Coloque o telefone com DDD.', 'erro');

  botao.disabled = true;
  botao.innerHTML = '<span class="carregando"></span> Enviando...';

  try {
    const resposta = await api('/api/agendar', {
      method: 'POST',
      corpo: {
        nome,
        telefone,
        observacao: $('campoObs').value.trim(),
        servicos: [...estado.marcados],
        profissionalId: estado.profissionalId,
        data: estado.data,
        hora: estado.hora,
        dispositivo: dispositivo(),
      },
    });

    localStorage.setItem('gl_nome', nome);
    localStorage.setItem('gl_telefone', telefone);

    const p = pedacosData(resposta.agendamento.data);
    $('modalDados').classList.remove('aberto');
    $('sucessoTexto').textContent =
      `${p.semana}, ${p.dia} de ${p.mes} às ${resposta.agendamento.hora} — ${moeda(resposta.agendamento.total)}`;
    $('sucessoCodigo').textContent = resposta.agendamento.codigo;
    $('modalSucesso').classList.add('aberto');
    $('btnLigarAvisos').classList.toggle('escondido', pushLigado());

    estado.marcados.clear();
    estado.data = null;
    estado.hora = null;
    document.querySelectorAll('.servico').forEach((s) => s.classList.remove('marcado'));
    $('secaoQuando').classList.add('escondido');
    $('secaoHorario').classList.add('escondido');
    atualizarBarra();
    carregarMeus();
  } catch (erro) {
    toast(erro.message, 'erro');
    if (erro.status === 409) carregarHorarios();
  } finally {
    botao.disabled = false;
    botao.textContent = 'Confirmar horário';
  }
});

$('btnFechaSucesso').addEventListener('click', () => {
  $('modalSucesso').classList.remove('aberto');
  trocarAba('meus');
});

$('btnLigarAvisos').addEventListener('click', () => ligarNotificacoes());

// ============================== meus horarios ==============================
async function carregarMeus() {
  try {
    const resposta = await api(`/api/meus?dispositivo=${encodeURIComponent(dispositivo())}`);
    estado.meus = resposta.agendamentos;
    await mostrarAvisos(resposta.avisos);
    conferirVez(resposta.agendamentos);
    desenharMeus(resposta);
  } catch {
    /* sem internet: mantem o que ja esta na tela */
  }
}

/**
 * Avisos que a barbearia mandou para ESTE cliente (o botão "Chamar" do painel
 * e o "você é o próximo"). Eles vêm pelo servidor, então aparecem no aparelho
 * do cliente — nunca na tela de quem apertou o botão.
 */
async function mostrarAvisos(avisos) {
  if (!Array.isArray(avisos) || !avisos.length) return;

  for (const aviso of avisos) {
    if (estado.avisosMostrados.has(aviso.id)) continue;
    estado.avisosMostrados.add(aviso.id);
    avisoLocal(aviso.titulo, aviso.texto);
  }

  try {
    await api('/api/avisos/visto', { method: 'POST', corpo: { ids: avisos.map((a) => a.id) } });
  } catch {
    /* se falhar, o aviso volta na próxima verificação — melhor repetir que sumir */
  }
}

/** Detecta a virada "agora e a sua vez" mesmo sem push (app aberto). */
function conferirVez(lista) {
  for (const agendamento of lista) {
    if (agendamento.status !== 'agendado' || !agendamento.fila) continue;
    const anterior = estado.posicoes.get(agendamento.id);
    const atual = agendamento.fila.posicao;
    estado.posicoes.set(agendamento.id, atual);

    if (anterior !== undefined && atual < anterior && atual <= 2 && agendamento.data === estado.hoje) {
      avisoLocal(
        atual <= 1 ? 'É a sua vez! 💈' : 'Você é o próximo! 💈',
        `Seu horário é ${agendamento.hora}. Já pode ir para a ${estado.barbearia.nome}.`,
      );
    }
  }
}

function desenharMeus(resposta) {
  const caixa = $('listaMeus');
  const lista = resposta.agendamentos || [];

  if (!lista.length) {
    caixa.innerHTML = `<div class="vazio">
        Você ainda não tem horário marcado.<br>
        <small>Marque na aba <b>Agendar</b>.</small>
      </div>`;
    return;
  }

  caixa.innerHTML = lista.map((a) => {
    const p = pedacosData(a.data);
    const ativo = a.status === 'agendado' || a.status === 'em_atendimento';
    const ehHoje = a.data === resposta.hoje;
    const proximo = ativo && ehHoje && a.fila && a.fila.posicao <= 2;

    let filaTexto = '';
    if (ativo && ehHoje && a.fila) {
      if (a.status === 'em_atendimento') filaTexto = '<span class="etiqueta em_atendimento">Você está na cadeira</span>';
      else if (a.fila.posicao <= 1) filaTexto = '<span class="etiqueta proximo">É a sua vez</span>';
      else if (a.fila.posicao === 2) filaTexto = '<span class="etiqueta proximo">Você é o próximo</span>';
      else filaTexto = `<span class="etiqueta agendado">${a.fila.posicao - 1} pessoas na frente</span>`;
    }

    return `
      <div class="agendamento ${proximo ? 'destaque' : ''} ${a.status === 'em_atendimento' ? 'atendendo' : ''}">
        <div class="cabeca">
          <div class="horario">${a.hora}</div>
          <div style="flex:1;min-width:0">
            <div class="nome">${p.semana}, ${p.dia} de ${p.mes}</div>
            <div class="detalhe">${escapar(a.profissional || '')} · código ${a.codigo}</div>
          </div>
          <span class="etiqueta ${a.status}">${ROTULOS[a.status] || a.status}</span>
        </div>
        <div class="detalhe">
          ${a.servicos.map((s) => escapar(s.nome)).join(' + ')}
          <b style="color:var(--dourado)"> · ${moeda(a.total)}</b>
        </div>
        ${filaTexto ? `<div style="margin-top:9px">${filaTexto}</div>` : ''}
        ${ativo ? `<div class="acoes">
            <button class="btn pequeno vermelho" data-cancelar="${a.codigo}">Desmarcar</button>
          </div>` : ''}
      </div>`;
  }).join('');

  caixa.querySelectorAll('[data-cancelar]').forEach((botao) => {
    botao.addEventListener('click', () => cancelar(botao.dataset.cancelar));
  });
}

async function cancelar(codigo) {
  if (!confirm('Quer mesmo desmarcar esse horário?')) return;
  try {
    await api('/api/cancelar', { method: 'POST', corpo: { codigo, dispositivo: dispositivo() } });
    toast('Horário desmarcado.', 'ok');
    carregarMeus();
  } catch (erro) {
    toast(erro.message, 'erro');
  }
}

$('btnBuscarCodigo').addEventListener('click', async () => {
  const codigo = $('campoCodigo').value.trim().toUpperCase();
  if (codigo.length !== 6) return toast('O código tem 6 letras e números.', 'erro');
  try {
    const { agendamento } = await api(`/api/agendamento/${codigo}`);
    const p = pedacosData(agendamento.data);
    toast(`${agendamento.cliente.nome} · ${p.dia}/${p.mes} às ${agendamento.hora} · ${ROTULOS[agendamento.status]}`, 'ok');
    desenharMeus({ agendamentos: [agendamento], hoje: estado.hoje });
  } catch (erro) {
    toast(erro.message, 'erro');
  }
});

// ================================== abas ===================================
function trocarAba(qual) {
  const agendar = qual === 'agendar';
  $('telaAgendar').classList.toggle('escondido', !agendar);
  $('telaMeus').classList.toggle('escondido', agendar);
  $('abaAgendar').classList.toggle('ativo', agendar);
  $('abaMeus').classList.toggle('ativo', !agendar);
  $('barraTotal').classList.toggle('escondido', !agendar);
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (!agendar) carregarMeus();
}

$('abaAgendar').addEventListener('click', () => trocarAba('agendar'));
$('abaMeus').addEventListener('click', () => trocarAba('meus'));

// ============================== notificacoes ===============================
async function ligarNotificacoes() {
  const resultado = await ativarNotificacoes(estado.chavePush, 'cliente');
  if (resultado.ok) {
    toast('Pronto! Vamos te avisar quando a sua vez estiver chegando.', 'ok');
    api('/api/push/teste', { method: 'POST', corpo: { dispositivo: dispositivo() } }).catch(() => {});
    $('btnLigarAvisos').classList.add('escondido');
  } else {
    toast(resultado.motivo, 'erro');
  }
  atualizarSino();
}

function atualizarSino() {
  const sino = $('btnSino');
  const ligado = pushLigado();
  sino.textContent = ligado ? '🔔' : '🔕';
  sino.style.borderColor = ligado ? 'var(--dourado)' : '';
  sino.title = ligado ? 'Notificações ligadas' : 'Ligar as notificações';
}

$('btnSino').addEventListener('click', () => {
  if (pushLigado()) {
    toast('As notificações já estão ligadas neste aparelho.', 'ok');
    return;
  }
  ligarNotificacoes();
});

// ================================= apoio ===================================
function escapar(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

document.querySelectorAll('.fundo-modal').forEach((fundo) => {
  fundo.addEventListener('click', (evento) => {
    if (evento.target === fundo) fundo.classList.remove('aberto');
  });
});

iniciar();
