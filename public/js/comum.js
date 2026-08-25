// ---------------------------------------------------------------------------
// Funcoes usadas pelas duas telas (cliente e admin)
// ---------------------------------------------------------------------------

/** Identificador do aparelho: liga os agendamentos e as notificacoes a ele. */
export function dispositivo() {
  let id = localStorage.getItem('gl_dispositivo');
  if (!id) {
    id = 'ap_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('gl_dispositivo', id);
  }
  return id;
}

// <<<demo:api>>>
export async function api(caminho, opcoes = {}) {
  const cabecalhos = { 'Content-Type': 'application/json', ...(opcoes.headers || {}) };
  const token = localStorage.getItem('gl_token');
  if (token && caminho.startsWith('/api/admin')) cabecalhos.Authorization = `Bearer ${token}`;

  const resposta = await fetch(caminho, {
    ...opcoes,
    headers: cabecalhos,
    body: opcoes.corpo ? JSON.stringify(opcoes.corpo) : opcoes.body,
  });

  let dados = null;
  try { dados = await resposta.json(); } catch { dados = {}; }

  if (!resposta.ok) {
    const erro = new Error(dados?.erro || 'Não deu para completar. Tente de novo.');
    erro.status = resposta.status;
    erro.dados = dados;
    throw erro;
  }
  return dados;
}
// <<</demo:api>>>

// -------------------------------- formatacao -------------------------------
export const moeda = (valor) =>
  Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const dataBR = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

const SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const SEMANA_CURTA = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB'];
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export function pedacosData(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  const data = new Date(Date.UTC(a, m - 1, d));
  return {
    dia: String(d).padStart(2, '0'),
    mes: MESES[m - 1],
    semana: SEMANA[data.getUTCDay()],
    semanaCurta: SEMANA_CURTA[data.getUTCDay()],
    numeroSemana: data.getUTCDay(),
  };
}

export function somarDias(iso, dias) {
  const [a, m, d] = iso.split('-').map(Number);
  const data = new Date(Date.UTC(a, m - 1, d) + dias * 86400000);
  return data.toISOString().slice(0, 10);
}

export const minutosParaTexto = (min) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m}min`;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
};

export const telefoneBonito = (tel) => {
  const d = String(tel || '').replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return tel || '';
};

export const ROTULOS = {
  agendado: 'Agendado',
  em_atendimento: 'Na cadeira',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
  faltou: 'Não veio',
};

// ---------------------------------- toast ----------------------------------
let temporizadorToast = null;
export function toast(mensagem, tipo = '') {
  let caixa = document.getElementById('toast');
  if (!caixa) {
    caixa = document.createElement('div');
    caixa.id = 'toast';
    document.body.appendChild(caixa);
  }
  caixa.textContent = mensagem;
  caixa.className = `mostra ${tipo}`;
  clearTimeout(temporizadorToast);
  temporizadorToast = setTimeout(() => { caixa.className = tipo; }, 3600);
}

// ------------------------------ service worker -----------------------------
// <<<demo:sw>>>
export async function registrarSW() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch (erro) {
    console.warn('Service worker não registrou:', erro);
    return null;
  }
}

// ------------------------------- notificacoes ------------------------------
function base64ParaBytes(base64) {
  const preenchido = (base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, '+').replace(/_/g, '/');
  const bruto = atob(preenchido);
  return Uint8Array.from([...bruto].map((c) => c.charCodeAt(0)));
}

/** Pede permissao e registra o aparelho no servidor. */
export async function ativarNotificacoes(chavePublica, papel = 'cliente') {
  if (!('Notification' in window)) {
    return { ok: false, motivo: 'Este navegador não trabalha com notificações.' };
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return {
      ok: false,
      motivo: 'No iPhone é preciso adicionar o app à tela de início primeiro (botão Compartilhar → Adicionar à Tela de Início).',
    };
  }

  const permissao = await Notification.requestPermission();
  if (permissao !== 'granted') {
    return { ok: false, motivo: 'Você não permitiu as notificações. Dá para liberar nos ajustes do navegador.' };
  }

  const registro = await navigator.serviceWorker.ready;
  let inscricao = await registro.pushManager.getSubscription();

  if (!inscricao && chavePublica) {
    inscricao = await registro.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64ParaBytes(chavePublica),
    });
  }
  if (!inscricao) return { ok: false, motivo: 'Não foi possível ligar as notificações agora.' };

  await api('/api/push/inscrever', {
    method: 'POST',
    corpo: { dispositivo: dispositivo(), sub: inscricao.toJSON(), papel },
  });

  localStorage.setItem('gl_push', '1');
  return { ok: true };
}

export const pushLigado = () =>
  localStorage.getItem('gl_push') === '1' && window.Notification?.permission === 'granted';
// <<</demo:sw>>>

/** Aviso mostrado enquanto o app esta aberto (nao depende do push). */
export function avisoLocal(titulo, corpo) {
  try {
    navigator.vibrate?.([200, 100, 200, 100, 400]);
    if (window.Notification?.permission === 'granted') {
      navigator.serviceWorker?.ready?.then((r) => r.showNotification(titulo, {
        body: corpo,
        icon: '/img/icone-192.png',
        badge: '/img/icone-192.png',
        vibrate: [200, 100, 200],
        tag: 'aviso-local',
      })).catch(() => {});
    }
  } catch { /* silencioso */ }
  toast(`${titulo} — ${corpo}`, 'ok');
}

/** Aplica o nome/logo da barbearia no cabeçalho. */
export function pintarMarca(barbearia) {
  document.querySelectorAll('[data-nome-barbearia]').forEach((e) => { e.textContent = barbearia.nome; });
  document.querySelectorAll('[data-recado]').forEach((e) => { e.textContent = barbearia.recado || ''; });
  if (barbearia.nome) document.title = `${barbearia.nome} — agendamento`;
}

