-- ---------------------------------------------------------------------------
-- Banco da GL Barbearia na nuvem (Cloudflare D1 / SQLite)
--   npx wrangler d1 execute glbarbearia --file=schema.sql --remote
-- ---------------------------------------------------------------------------

-- Ajustes, serviços, profissionais e horários: pouca coisa e sempre lida
-- inteira, então cada uma mora numa linha, guardada como JSON.
CREATE TABLE IF NOT EXISTS ajustes (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agendamentos (
  id TEXT PRIMARY KEY,
  codigo TEXT NOT NULL UNIQUE,
  data TEXT NOT NULL,                 -- AAAA-MM-DD
  hora TEXT NOT NULL,                 -- HH:MM
  profissional_id TEXT,
  cliente_nome TEXT NOT NULL,
  cliente_telefone TEXT NOT NULL,
  dispositivo TEXT,                   -- liga o agendamento ao aparelho do cliente
  servicos TEXT NOT NULL,             -- JSON: nome, preço e duração de cada um
  total REAL NOT NULL,
  duracao INTEGER NOT NULL,
  observacao TEXT,
  status TEXT NOT NULL DEFAULT 'agendado',
  origem TEXT DEFAULT 'app',
  criado_em TEXT NOT NULL,
  iniciado_em TEXT,
  concluido_em TEXT,
  cancelado_em TEXT,
  cancelado_por TEXT,
  motivo_cancelamento TEXT
);

CREATE INDEX IF NOT EXISTS idx_agendamentos_dia ON agendamentos (data, hora);
CREATE INDEX IF NOT EXISTS idx_agendamentos_aparelho ON agendamentos (dispositivo);
CREATE INDEX IF NOT EXISTS idx_agendamentos_telefone ON agendamentos (cliente_telefone);

-- Avisos enviados ao cliente ("você é o próximo", "estou te chamando").
-- O app do cliente busca os que ainda não mostrou.
CREATE TABLE IF NOT EXISTS avisos (
  id TEXT PRIMARY KEY,
  agendamento_id TEXT NOT NULL,
  dispositivo TEXT,
  telefone TEXT,
  tipo TEXT NOT NULL,
  titulo TEXT NOT NULL,
  texto TEXT NOT NULL,
  quando TEXT NOT NULL,
  visto INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_avisos_aparelho ON avisos (dispositivo, visto);

-- Aparelhos inscritos para receber notificação com o app fechado.
CREATE TABLE IF NOT EXISTS inscricoes (
  endpoint TEXT PRIMARY KEY,
  dispositivo TEXT NOT NULL,
  papel TEXT NOT NULL DEFAULT 'cliente',
  dados TEXT NOT NULL,
  criado_em TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_inscricoes_aparelho ON inscricoes (dispositivo);
