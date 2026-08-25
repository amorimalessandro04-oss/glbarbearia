// ---------------------------------------------------------------------------
// Publica o app na Cloudflare (Pages + banco D1). É grátis e não pede cartão.
//
//   node tools/publicar-nuvem.js
//
// Faz tudo em ordem e só para se algo der errado:
//   1. confere se você está conectado na Cloudflare (senão abre o navegador)
//   2. cria o banco na nuvem, se ainda não existir
//   3. cria as tabelas
//   4. cria o projeto e envia o app
// ---------------------------------------------------------------------------
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJETO = 'glbarbearia';
const BANCO = 'glbarbearia';
const CONFIG = path.join(RAIZ, 'wrangler.toml');

const titulo = (t) => console.log(`\n\x1b[1m  ${t}\x1b[0m`);
const info = (t) => console.log(`     ${t}`);

/** Roda o wrangler mostrando a saída na tela (o login precisa disso). */
function wrangler(argumentos, { silencioso = false } = {}) {
  const resultado = spawnSync('npx', ['--yes', 'wrangler', ...argumentos], {
    cwd: RAIZ,
    encoding: 'utf8',
    shell: true,
    stdio: silencioso ? 'pipe' : 'inherit',
  });
  if (silencioso) return `${resultado.stdout || ''}${resultado.stderr || ''}`;
  if (resultado.status !== 0) {
    console.error(`\n  O comando "wrangler ${argumentos.join(' ')}" não terminou bem.\n`);
    process.exit(1);
  }
  return '';
}

// ------------------------------ 1. conexão ---------------------------------
titulo('1. Conferindo a conta da Cloudflare');
const quem = wrangler(['whoami'], { silencioso: true });
if (/not authenticated|You are not logged in|não autenticado/i.test(quem)) {
  info('Você ainda não está conectado. Vou abrir o navegador para você entrar.');
  info('(se ainda não tem conta, dá para criar na mesma tela — é grátis e não pede cartão)');
  wrangler(['login']);
} else {
  const conta = quem.match(/[\w.+-]+@[\w.-]+/)?.[0] || 'conta conectada';
  info(`Conectado como ${conta}.`);
}

// ------------------------------- 2. banco ----------------------------------
titulo('2. Preparando o banco na nuvem');
let config = fs.readFileSync(CONFIG, 'utf8');
let idBanco = config.match(/database_id\s*=\s*"([^"]+)"/)?.[1];

if (!idBanco || idBanco.startsWith('PREENCHER')) {
  const lista = wrangler(['d1', 'list', '--json'], { silencioso: true });
  try {
    const bancos = JSON.parse(lista.slice(lista.indexOf('[')));
    idBanco = bancos.find((b) => b.name === BANCO)?.uuid;
  } catch { /* ainda não existe nenhum */ }

  if (!idBanco) {
    info('Criando o banco...');
    const criado = wrangler(['d1', 'create', BANCO], { silencioso: true });
    idBanco = criado.match(/database_id\s*=\s*"([^"]+)"/)?.[1]
      || criado.match(/"uuid":\s*"([^"]+)"/)?.[1];
    if (!idBanco) {
      console.error('\n  Não consegui ler o identificador do banco. Saída do comando:\n');
      console.error(criado);
      process.exit(1);
    }
  }

  config = config.replace(/database_id\s*=\s*"[^"]+"/, `database_id = "${idBanco}"`);
  fs.writeFileSync(CONFIG, config, 'utf8');
  info(`Banco pronto (${idBanco}).`);
} else {
  info('Banco já configurado.');
}

// ------------------------------ 3. tabelas ---------------------------------
titulo('3. Criando as tabelas');
wrangler(['d1', 'execute', BANCO, '--file=schema.sql', '--remote', '--yes']);

// ------------------------------- 4. envio ----------------------------------
titulo('4. Enviando o app');
const projetos = wrangler(['pages', 'project', 'list'], { silencioso: true });
if (!projetos.includes(PROJETO)) {
  info('Criando o projeto...');
  wrangler(['pages', 'project', 'create', PROJETO, '--production-branch=main']);
}
wrangler(['pages', 'deploy', 'public', `--project-name=${PROJETO}`, '--commit-dirty=true']);

console.log(`
  ==========================================================
   No ar!

   Cliente:  https://${PROJETO}.pages.dev/
   Dono:     https://${PROJETO}.pages.dev/dono/

   Senha do painel: gl@2026  (troque em Ajustes)
  ==========================================================
`);
