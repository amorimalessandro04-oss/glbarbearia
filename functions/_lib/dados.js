// ---------------------------------------------------------------------------
// Acesso ao banco na nuvem (Cloudflare D1) + senhas e sessões.
// Roda dentro do Worker, então usa Web Crypto no lugar do crypto do Node.
// ---------------------------------------------------------------------------
const FUSO = 'America/Bahia';

// --------------------------------- datas -----------------------------------
export function hojeISO() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
}

export function agoraHHMM() {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: FUSO, hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date());
}

export function diaDaSemana(dataISO) {
  const [a, m, d] = dataISO.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d)).getUTCDay();
}

export const paraMinutos = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
};

export const paraHora = (min) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

// ------------------------------- identificadores ---------------------------
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function novoId() {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 18);
}

export function novoCodigo() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return [...bytes].map((b) => ALFABETO[b % ALFABETO.length]).join('');
}

// --------------------------------- senhas ----------------------------------
const paraHex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const deHex = (hex) => new Uint8Array((hex.match(/../g) || []).map((h) => parseInt(h, 16)));
const VOLTAS = 100000;

async function derivar(senha, sal) {
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', salt: sal, iterations: VOLTAS, hash: 'SHA-256' }, chave, 256);
}

export async function criarHash(senha) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const bits = await derivar(String(senha), sal);
  return `pbkdf2$${VOLTAS}$${paraHex(sal)}$${paraHex(bits)}`;
}

export async function conferirSenha(senha, guardado) {
  try {
    const [tipo, voltas, salHex, hashHex] = String(guardado).split('$');
    if (tipo !== 'pbkdf2') return false;
    const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(senha)), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: deHex(salHex), iterations: Number(voltas), hash: 'SHA-256' }, chave, 256,
    );
    const a = new Uint8Array(bits);
    const b = deHex(hashHex);
    if (a.length !== b.length) return false;
    let diferenca = 0;
    for (let i = 0; i < a.length; i++) diferenca |= a[i] ^ b[i];
    return diferenca === 0;   // comparação de tempo constante
  } catch {
    return false;
  }
}

// -------------------------------- sessões ----------------------------------
// Um Worker não guarda nada na memória entre uma chamada e outra, então o
// token carrega a própria validade, assinada com o segredo do banco.
const base64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function assinar(texto, segredo) {
  const chave = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  return base64url(await crypto.subtle.sign('HMAC', chave, new TextEncoder().encode(texto)));
}

export async function criarToken(segredo, horas = 12) {
  const corpo = base64url(new TextEncoder().encode(JSON.stringify({ exp: Date.now() + horas * 3600000 })));
  return `${corpo}.${await assinar(corpo, segredo)}`;
}

export async function validarToken(token, segredo) {
  try {
    const [corpo, assinatura] = String(token).split('.');
    if (!corpo || !assinatura) return false;
    if (await assinar(corpo, segredo) !== assinatura) return false;
    const { exp } = JSON.parse(new TextDecoder().decode(
      Uint8Array.from(atob(corpo.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
    ));
    return exp > Date.now();
  } catch {
    return false;
  }
}

// ------------------------------ dados iniciais -----------------------------
const GRADE_PADRAO = [
  '09:00', '09:30', '10:00', '10:30', '11:00', '11:30',
  '14:00', '14:30', '15:00', '15:30', '16:00', '16:30',
  '17:00', '17:30', '18:00', '18:30',
];

const SERVICOS_INICIAIS = [
  ['Corte', 30, 30, 'Máquina, tesoura e acabamento na régua.'],
  ['Barba', 15, 20, 'Toalha quente, navalha e finalização.'],
  ['Cavanhaque', 12, 15, 'Desenho e acabamento do cavanhaque.'],
  ['Sobrancelha', 10, 10, 'Limpeza e design na navalha.'],
  ['Pezinho', 10, 10, 'Acabamento da nuca e das costeletas.'],
  ['Pigmentação', 20, 20, 'Preenchimento de falhas no cabelo ou barba.'],
  ['Luzes', 80, 60, 'Mechas descoloridas com touca ou papel.'],
  ['Nevou (global)', 100, 60, 'Descoloração total do cabelo.'],
];

// --------------------------- leitura dos ajustes ---------------------------
export async function lerAjustes(db) {
  const { results } = await db.prepare('SELECT chave, valor FROM ajustes').all();
  const mapa = {};
  for (const linha of results) {
    try { mapa[linha.chave] = JSON.parse(linha.valor); } catch { mapa[linha.chave] = null; }
  }
  return mapa;
}

export async function gravarAjuste(db, chave, valor) {
  await db.prepare('INSERT INTO ajustes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor')
    .bind(chave, JSON.stringify(valor)).run();
}

/** Na primeira vez cria os serviços, os horários e a senha do dono. */
export async function garantirInicial(db) {
  const ajustes = await lerAjustes(db);
  if (ajustes.config) return ajustes;

  const profissional = { id: novoId(), nome: 'Gustavo L.', apelido: 'Gustavo', ativo: true, ordem: 1 };
  const servicos = SERVICOS_INICIAIS.map(([nome, preco, duracao, descricao], i) => ({
    id: novoId(), nome, preco, duracao, descricao, ativo: true, ordem: i + 1,
  }));

  const config = {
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
    avisarSegundo: true,
    senhaAdmin: await criarHash('gl@2026'),
    segredoSessao: paraHex(crypto.getRandomValues(new Uint8Array(32))),
    criadoEm: new Date().toISOString(),
  };

  const horarios = { 0: [], 1: GRADE_PADRAO, 2: GRADE_PADRAO, 3: GRADE_PADRAO, 4: GRADE_PADRAO, 5: GRADE_PADRAO, 6: GRADE_PADRAO };

  await db.batch([
    db.prepare('INSERT INTO ajustes (chave, valor) VALUES (?, ?)').bind('config', JSON.stringify(config)),
    db.prepare('INSERT INTO ajustes (chave, valor) VALUES (?, ?)').bind('servicos', JSON.stringify(servicos)),
    db.prepare('INSERT INTO ajustes (chave, valor) VALUES (?, ?)').bind('profissionais', JSON.stringify([profissional])),
    db.prepare('INSERT INTO ajustes (chave, valor) VALUES (?, ?)').bind('horarios', JSON.stringify(horarios)),
    db.prepare('INSERT INTO ajustes (chave, valor) VALUES (?, ?)').bind('horariosEspeciais', JSON.stringify({})),
    db.prepare('INSERT INTO ajustes (chave, valor) VALUES (?, ?)').bind('bloqueios', JSON.stringify([])),
  ]);

  return lerAjustes(db);
}

// ----------------------------- agendamentos --------------------------------
/** Transforma a linha do banco no formato que o app usa. */
export function paraAgendamento(linha) {
  if (!linha) return null;
  return {
    id: linha.id,
    codigo: linha.codigo,
    data: linha.data,
    hora: linha.hora,
    profissionalId: linha.profissional_id,
    cliente: { nome: linha.cliente_nome, telefone: linha.cliente_telefone, dispositivo: linha.dispositivo || '' },
    servicos: JSON.parse(linha.servicos || '[]'),
    total: linha.total,
    duracao: linha.duracao,
    observacao: linha.observacao || '',
    status: linha.status,
    origem: linha.origem,
    criadoEm: linha.criado_em,
    iniciadoEm: linha.iniciado_em,
    concluidoEm: linha.concluido_em,
    motivoCancelamento: linha.motivo_cancelamento || '',
  };
}

export async function agendamentosDoDia(db, data) {
  const { results } = await db.prepare(
    'SELECT * FROM agendamentos WHERE data = ? ORDER BY hora',
  ).bind(data).all();
  return results.map(paraAgendamento);
}

export { GRADE_PADRAO, FUSO, paraHex };
