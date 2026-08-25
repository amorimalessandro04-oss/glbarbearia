// ---------------------------------------------------------------------------
// GL Barbearia - camada de dados (arquivo JSON com escrita atomica)
// Sem banco nativo: nao exige compilador, roda em qualquer maquina com Node.
// ---------------------------------------------------------------------------
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const RAIZ = path.join(__dirname, '..');
const PASTA_DADOS = path.join(RAIZ, 'data');
const ARQUIVO = path.join(PASTA_DADOS, 'banco.json');
const FUSO = 'America/Bahia';

// --------------------------------- datas ----------------------------------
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
  return new Date(Date.UTC(a, m - 1, d)).getUTCDay(); // 0 = domingo
}

export const paraMinutos = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
};

export const paraHora = (min) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

// --------------------------------- senhas ---------------------------------
export function criarHash(senha) {
  const sal = crypto.randomBytes(16).toString('hex');
  const derivada = crypto.scryptSync(String(senha), sal, 64).toString('hex');
  return `${sal}:${derivada}`;
}

export function conferirSenha(senha, hash) {
  try {
    const [sal, derivada] = String(hash).split(':');
    const teste = crypto.scryptSync(String(senha), sal, 64);
    const guardada = Buffer.from(derivada, 'hex');
    return teste.length === guardada.length && crypto.timingSafeEqual(teste, guardada);
  } catch { return false; }
}

export const novoId = () => crypto.randomBytes(9).toString('base64url');

export function novoCodigo() {
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let saida = '';
  for (let i = 0; i < 6; i++) saida += letras[crypto.randomInt(letras.length)];
  return saida;
}

// ------------------------------ dados iniciais ----------------------------
// Servicos AVULSOS: os combos do sistema antigo foram desmembrados para que o
// cliente monte o proprio atendimento marcando as caixinhas.
const GRADE_PADRAO = [
  '09:00', '09:30', '10:00', '10:30', '11:00', '11:30',
  '14:00', '14:30', '15:00', '15:30', '16:00', '16:30',
  '17:00', '17:30', '18:00', '18:30',
];

function estadoInicial() {
  return {
    versao: 1,
    config: {
      nome: 'GL Barbearia',
      barbeiro: 'Gustavo L.',
      telefone: '',
      whatsapp: '',
      endereco: '',
      instagram: '',
      recado: 'Cortes na régua, do clássico ao moderno.',
      intervalo: 30,          // minutos de cada faixa da agenda
      diasFuturos: 30,        // ate quantos dias o cliente pode agendar
      antecedenciaMin: 30,    // minutos minimos de antecedencia
      senhaAdmin: criarHash('gl@2026'),
      criadoEm: new Date().toISOString(),
    },
    servicos: [
      { id: novoId(), nome: 'Corte', preco: 30, duracao: 30, ativo: true, ordem: 1, descricao: 'Máquina, tesoura e acabamento na régua.' },
      { id: novoId(), nome: 'Barba', preco: 15, duracao: 20, ativo: true, ordem: 2, descricao: 'Toalha quente, navalha e finalização.' },
      { id: novoId(), nome: 'Cavanhaque', preco: 12, duracao: 15, ativo: true, ordem: 3, descricao: 'Desenho e acabamento do cavanhaque.' },
      { id: novoId(), nome: 'Sobrancelha', preco: 10, duracao: 10, ativo: true, ordem: 4, descricao: 'Limpeza e design na navalha.' },
      { id: novoId(), nome: 'Pezinho', preco: 10, duracao: 10, ativo: true, ordem: 5, descricao: 'Acabamento da nuca e das costeletas.' },
      { id: novoId(), nome: 'Pigmentação', preco: 20, duracao: 20, ativo: true, ordem: 6, descricao: 'Preenchimento de falhas no cabelo ou barba.' },
      { id: novoId(), nome: 'Luzes', preco: 80, duracao: 60, ativo: true, ordem: 7, descricao: 'Mechas descoloridas com touca ou papel.' },
      { id: novoId(), nome: 'Nevou (global)', preco: 100, duracao: 60, ativo: true, ordem: 8, descricao: 'Descoloração total do cabelo.' },
    ],
    profissionais: [
      { id: novoId(), nome: 'Gustavo L.', apelido: 'Gustavo', ativo: true, ordem: 1 },
    ],
    // grade de horarios por dia da semana (0 = domingo ... 6 = sabado)
    horarios: {
      0: [],
      1: [...GRADE_PADRAO],
      2: [...GRADE_PADRAO],
      3: [...GRADE_PADRAO],
      4: [...GRADE_PADRAO],
      5: [...GRADE_PADRAO],
      6: [...GRADE_PADRAO],
    },
    horariosEspeciais: {}, // { 'YYYY-MM-DD': ['09:00', ...] } sobrescreve o dia
    bloqueios: [],         // { id, data, motivo } -> dia inteiro fechado
    agendamentos: [],
    inscricoes: [],        // push: { id, dispositivo, sub, criadoEm }
    avisos: [],            // historico de notificacoes enviadas
  };
}

// ------------------------------- leitura/escrita ---------------------------
let cache = null;

export function ler() {
  if (cache) return cache;
  try {
    fs.mkdirSync(PASTA_DADOS, { recursive: true });
    if (fs.existsSync(ARQUIVO)) {
      cache = JSON.parse(fs.readFileSync(ARQUIVO, 'utf8'));
      // completa campos novos em bancos antigos
      const base = estadoInicial();
      cache.config = {
        ...base.config,
        ...cache.config,
        senhaAdmin: cache.config?.senhaAdmin || base.config.senhaAdmin,
      };
      for (const chave of ['servicos', 'profissionais', 'bloqueios', 'agendamentos', 'inscricoes', 'avisos']) {
        if (!Array.isArray(cache[chave])) cache[chave] = base[chave];
      }
      cache.horarios = cache.horarios || base.horarios;
      cache.horariosEspeciais = cache.horariosEspeciais || {};
    } else {
      cache = estadoInicial();
      gravar();
      console.log('  Banco criado em', ARQUIVO);
    }
  } catch (erro) {
    console.error('  Falha ao ler o banco, iniciando um novo:', erro.message);
    cache = estadoInicial();
  }
  return cache;
}

export function gravar() {
  if (!cache) return;
  fs.mkdirSync(PASTA_DADOS, { recursive: true });
  const temporario = `${ARQUIVO}.tmp`;
  fs.writeFileSync(temporario, JSON.stringify(cache, null, 2), 'utf8');
  fs.renameSync(temporario, ARQUIVO); // troca atomica: nunca deixa arquivo pela metade
}

export function salvar(mutacao) {
  const dados = ler();
  const retorno = mutacao(dados);
  gravar();
  return retorno;
}

// backup diario simples (guarda as 14 copias mais recentes)
export function backup() {
  try {
    if (!fs.existsSync(ARQUIVO)) return;
    const pasta = path.join(PASTA_DADOS, 'backups');
    fs.mkdirSync(pasta, { recursive: true });
    fs.copyFileSync(ARQUIVO, path.join(pasta, `banco-${hojeISO()}.json`));
    const copias = fs.readdirSync(pasta).filter((n) => n.endsWith('.json')).sort();
    for (const velha of copias.slice(0, Math.max(0, copias.length - 14))) {
      fs.unlinkSync(path.join(pasta, velha));
    }
  } catch (erro) {
    console.error('  Backup falhou:', erro.message);
  }
}

export { GRADE_PADRAO, ARQUIVO, FUSO };
