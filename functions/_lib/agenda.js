// ---------------------------------------------------------------------------
// Regras da agenda (as mesmas de server/agenda.js), escritas para receber os
// dados já carregados do banco.
// ---------------------------------------------------------------------------
import { paraMinutos, paraHora, diaDaSemana, hojeISO, agoraHHMM } from './dados.js';

export const ATIVOS = ['agendado', 'em_atendimento'];

/** Horários que a barbearia abre nesse dia. Dia fechado devolve lista vazia. */
export function gradeDoDia(ajustes, dataISO) {
  const bloqueios = ajustes.bloqueios || [];
  if (bloqueios.some((b) => b.data === dataISO)) return [];
  const especial = (ajustes.horariosEspeciais || {})[dataISO];
  const lista = Array.isArray(especial) ? especial : ((ajustes.horarios || {})[String(diaDaSemana(dataISO))] || []);
  return [...lista].sort((a, b) => paraMinutos(a) - paraMinutos(b));
}

/**
 * Horários em que cabe um atendimento de `duracao` minutos.
 * Um horário só entra se TODAS as faixas que ele consome existem na grade —
 * assim um combo de 1h30 nunca invade o horário de almoço.
 */
export function horariosLivres(ajustes, { data, duracao = 30, agendamentos = [], profissionalId = null, ignorarId = null }) {
  const grade = gradeDoDia(ajustes, data);
  if (!grade.length) return [];

  const intervalo = ajustes.config?.intervalo || 30;
  const naGrade = new Set(grade);
  const ehHoje = data === hojeISO();
  const limiteHoje = paraMinutos(agoraHHMM()) + (ajustes.config?.antecedenciaMin ?? 0);

  const tomados = agendamentos
    .filter((a) => ATIVOS.includes(a.status))
    .filter((a) => a.id !== ignorarId)
    .filter((a) => !profissionalId || a.profissionalId === profissionalId)
    .map((a) => ({ inicio: paraMinutos(a.hora), fim: paraMinutos(a.hora) + (a.duracao || 30) }));

  return grade.filter((hora) => {
    const inicio = paraMinutos(hora);
    const fim = inicio + duracao;
    if (ehHoje && inicio < limiteHoje) return false;
    for (let t = inicio; t < fim; t += intervalo) if (!naGrade.has(paraHora(t))) return false;
    return !tomados.some((o) => inicio < o.fim && o.inicio < fim);
  });
}

/** Quantas pessoas ainda estão na frente. */
export function posicaoNaFila(agendamentosDoDia, agendamento) {
  const fila = agendamentosDoDia
    .filter((a) => ATIVOS.includes(a.status))
    .sort((a, b) => paraMinutos(a.hora) - paraMinutos(b.hora));
  const indice = fila.findIndex((a) => a.id === agendamento.id);
  return indice < 0 ? null : { posicao: indice + 1, total: fila.length };
}

/** Quem vem depois do cliente que acabou de sentar na cadeira. */
export function proximosDaFila(agendamentosDoDia, atual, quantidade = 2) {
  return agendamentosDoDia
    .filter((a) => a.status === 'agendado')
    .filter((a) => a.profissionalId === atual.profissionalId)
    .filter((a) => paraMinutos(a.hora) > paraMinutos(atual.hora))
    .sort((a, b) => paraMinutos(a.hora) - paraMinutos(b.hora))
    .slice(0, quantidade);
}
