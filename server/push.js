// ---------------------------------------------------------------------------
// Notificacoes push (Web Push / VAPID)
// As chaves sao geradas sozinhas na primeira execucao e ficam em data/vapid.json
// ---------------------------------------------------------------------------
import fs from 'node:fs';
import path from 'node:path';
import webpush from 'web-push';
import { RAIZ, salvar, ler, novoId } from './db.js';

const ARQUIVO_CHAVES = path.join(RAIZ, 'data', 'vapid.json');
let chaves = null;

export function iniciarPush() {
  try {
    if (fs.existsSync(ARQUIVO_CHAVES)) {
      chaves = JSON.parse(fs.readFileSync(ARQUIVO_CHAVES, 'utf8'));
    } else {
      chaves = webpush.generateVAPIDKeys();
      fs.mkdirSync(path.dirname(ARQUIVO_CHAVES), { recursive: true });
      fs.writeFileSync(ARQUIVO_CHAVES, JSON.stringify(chaves, null, 2), 'utf8');
      console.log('  Chaves de notificação criadas em data/vapid.json');
    }
    const contato = process.env.GL_CONTATO || 'mailto:contato@glbarbearia.com.br';
    webpush.setVapidDetails(contato, chaves.publicKey, chaves.privateKey);
    return true;
  } catch (erro) {
    console.error('  Push indisponível:', erro.message);
    return false;
  }
}

export const chavePublica = () => chaves?.publicKey || null;

/** Guarda (ou atualiza) a inscricao de um aparelho. */
export function inscrever(dispositivo, sub, papel = 'cliente') {
  return salvar((dados) => {
    const igual = dados.inscricoes.find((i) => i.sub?.endpoint === sub.endpoint);
    if (igual) {
      igual.dispositivo = dispositivo;
      igual.papel = papel;
      igual.sub = sub;
      return igual;
    }
    const nova = { id: novoId(), dispositivo, papel, sub, criadoEm: new Date().toISOString() };
    dados.inscricoes.push(nova);
    return nova;
  });
}

export function desinscrever(endpoint) {
  salvar((dados) => {
    dados.inscricoes = dados.inscricoes.filter((i) => i.sub?.endpoint !== endpoint);
  });
}

/** Envia para todos os aparelhos de um dispositivo (o cliente pode ter mais de um). */
export async function avisar(dispositivo, conteudo) {
  if (!chaves || !dispositivo) return { enviados: 0, falhas: 0 };
  const dados = ler();
  const alvos = dados.inscricoes.filter((i) => i.dispositivo === dispositivo);
  return disparar(alvos, conteudo);
}

/** Envia para todos os aparelhos do dono da barbearia. */
export async function avisarAdmin(conteudo) {
  if (!chaves) return { enviados: 0, falhas: 0 };
  const dados = ler();
  return disparar(dados.inscricoes.filter((i) => i.papel === 'admin'), conteudo);
}

async function disparar(alvos, conteudo) {
  let enviados = 0;
  let falhas = 0;
  const mortas = [];

  await Promise.all(alvos.map(async (alvo) => {
    try {
      await webpush.sendNotification(alvo.sub, JSON.stringify(conteudo), { TTL: 3600, urgency: 'high' });
      enviados++;
    } catch (erro) {
      falhas++;
      // 404/410 = o navegador descartou a inscricao; limpa do banco
      if (erro.statusCode === 404 || erro.statusCode === 410) mortas.push(alvo.sub?.endpoint);
    }
  }));

  if (mortas.length) {
    salvar((dados) => {
      dados.inscricoes = dados.inscricoes.filter((i) => !mortas.includes(i.sub?.endpoint));
    });
  }
  return { enviados, falhas };
}

/** Registra no historico o que foi avisado (o cliente ve isso mesmo sem push). */
export function registrarAviso(agendamentoId, tipo, texto) {
  salvar((dados) => {
    dados.avisos.unshift({
      id: novoId(), agendamentoId, tipo, texto, quando: new Date().toISOString(),
    });
    dados.avisos = dados.avisos.slice(0, 500);
  });
}
