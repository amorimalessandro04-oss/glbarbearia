// ---------------------------------------------------------------------------
// Regras da agenda: grade de horarios, disponibilidade e fila de atendimento
// ---------------------------------------------------------------------------
import { paraMinutos, paraHora, diaDaSemana, hojeISO, agoraHHMM } from './db.js';

export const ATIVOS = ['agendado', 'em_atendimento'];

/** Horarios que a barbearia abre nesse dia (dia especial tem prioridade). */
export function gradeDoDia(dados, dataISO) {
  if (dados.bloqueios.some((b) => b.data === dataISO)) return [];
  const especial = dados.horariosEspeciais?.[dataISO];
  const lista = Array.isArray(especial) ? especial : (dados.horarios[String(diaDaSemana(dataISO))] || []);
  return [...lista].sort((a, b) => paraMinutos(a) - paraMinutos(b));
}

/** Intervalos ja tomados por agendamentos ativos. */
export function ocupacao(dados, dataISO, profissionalId) {
  return dados.agendamentos
    .filter((a) => a.data === dataISO && ATIVOS.includes(a.status))
    .filter((a) => !profissionalId || a.profissionalId === profissionalId)
    .map((a) => ({
      id: a.id,
      inicio: paraMinutos(a.hora),
      fim: paraMinutos(a.hora) + (a.duracao || 30),
    }));
}

/**
 * Horarios em que cabe um atendimento de `duracao` minutos.
 * Um horario so entra na lista se TODAS as faixas que ele consome existem na
 * grade do dia - assim um combo de 50min nunca invade o horario de almoco.
 */
export function horariosLivres(dados, { data, profissionalId, duracao = 30, ignorarId = null }) {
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

    for (let t = inicio; t < fim; t += intervalo) {
      if (!naGrade.has(paraHora(t))) return false;
    }
    return !tomados.some((o) => inicio < o.fim && o.inicio < fim);
  });
}

/** Agendamentos do dia em ordem de horario (a fila do barbeiro). */
export function filaDoDia(dados, dataISO, profissionalId = null) {
  return dados.agendamentos
    .filter((a) => a.data === dataISO)
    .filter((a) => !profissionalId || a.profissionalId === profissionalId)
    .sort((a, b) => paraMinutos(a.hora) - paraMinutos(b.hora));
}

/**
 * Quem vem depois de `atual` na fila do dia (proximos ainda nao atendidos).
 * E daqui que sai a notificacao "voce e o proximo".
 */
export function proximosDaFila(dados, atual, quantidade = 2) {
  return filaDoDia(dados, atual.data, atual.profissionalId)
    .filter((a) => a.status === 'agendado' && paraMinutos(a.hora) > paraMinutos(atual.hora))
    .slice(0, quantidade);
}

/** Quantas pessoas ainda estao na frente de um agendamento. */
export function posicaoNaFila(dados, agendamento) {
  const fila = filaDoDia(dados, agendamento.data, agendamento.profissionalId)
    .filter((a) => ATIVOS.includes(a.status));
  const indice = fila.findIndex((a) => a.id === agendamento.id);
  return indice < 0 ? null : { posicao: indice + 1, total: fila.length };
}

/** Datas seguintes que ainda tem pelo menos um horario livre. */
export function proximasDatas(dados, { profissionalId, duracao, quantidade = 14 }) {
  const saida = [];
  const [a, m, d] = hojeISO().split('-').map(Number);
  const base = new Date(Date.UTC(a, m - 1, d));
  const limite = dados.config.diasFuturos || 30;

  for (let i = 0; i <= limite && saida.length < quantidade; i++) {
    const dia = new Date(base.getTime() + i * 86400000);
    const data = dia.toISOString().slice(0, 10);
    const livres = horariosLivres(dados, { data, profissionalId, duracao });
    if (livres.length) saida.push({ data, livres: livres.length });
  }
  return saida;
}
