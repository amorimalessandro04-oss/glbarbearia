// ---------------------------------------------------------------------------
// Troca os ícones e a logo do app pela imagem de verdade da barbearia.
//
//   node tools/aplicar-logo.js "C:\caminho\da\logo.png"
//   node tools/aplicar-logo.js "...\logo.png" --cortar-canto
//
// --cortar-canto  remove a marca d'água que os geradores de imagem deixam
//                 no canto inferior direito antes de aparar as bordas.
//
// Gera: icone-192, icone-512, icone-maskable-512, apple-touch-icon,
//       favicon-32 e logo.png (a faixa usada no cabeçalho do app).
// ---------------------------------------------------------------------------
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SAIDA = path.join(__dirname, '..', 'public', 'img');

const entrada = process.argv[2];
const cortarCanto = process.argv.includes('--cortar-canto');

if (!entrada) {
  console.error('\n  Use assim:  node tools/aplicar-logo.js "C:\\caminho\\da\\logo.png"\n');
  process.exit(1);
}
if (!fs.existsSync(entrada)) {
  console.error(`\n  Não achei o arquivo: ${entrada}\n`);
  process.exit(1);
}

fs.mkdirSync(SAIDA, { recursive: true });

const info = await sharp(entrada).metadata();
console.log(`\n  Logo original: ${info.width}x${info.height} (${info.format})`);

/**
 * A cor que mais se repete na imagem é o fundo da arte.
 * Amostrar um canto não serve: geradores de imagem deixam sombreado nas bordas,
 * e o resultado sairia mais escuro que o fundo de verdade.
 */
async function corDominante(origem) {
  const { data, info: bruto } = await sharp(origem)
    .resize(160, null, { fit: 'inside' }).removeAlpha().raw()
    .toBuffer({ resolveWithObject: true });

  const contagem = new Map();
  for (let i = 0; i < data.length; i += bruto.channels) {
    // agrupa tons parecidos em faixas de 8 para o fundo texturizado contar junto
    const chave = `${data[i] >> 3}_${data[i + 1] >> 3}_${data[i + 2] >> 3}`;
    const atual = contagem.get(chave) || { total: 0, r: 0, g: 0, b: 0 };
    atual.total++;
    atual.r += data[i];
    atual.g += data[i + 1];
    atual.b += data[i + 2];
    contagem.set(chave, atual);
  }

  const campea = [...contagem.values()].sort((a, b) => b.total - a.total)[0];
  return {
    r: Math.round(campea.r / campea.total),
    g: Math.round(campea.g / campea.total),
    b: Math.round(campea.b / campea.total),
    alpha: 1,
  };
}

const FUNDO = await corDominante(entrada);
console.log(`  Fundo detectado: rgb(${FUNDO.r}, ${FUNDO.g}, ${FUNDO.b})`);

/**
 * Acha o retângulo onde está o desenho de verdade.
 * O `trim` do sharp não serve aqui porque o fundo da arte tem textura e
 * sombreado nas bordas - ele para no primeiro pixel diferente e não corta nada.
 * Aqui a conta é por linha/coluna: só conta como conteúdo a faixa que tiver
 * uma quantidade razoável de pixels bem diferentes do fundo.
 */
async function acharArte(buffer, largura, altura) {
  const ESCALA = 320;
  const { data, info: bruto } = await sharp(buffer)
    .greyscale().resize(ESCALA, null).raw()
    .toBuffer({ resolveWithObject: true });

  const fundoCinza = Math.round(0.299 * FUNDO.r + 0.587 * FUNDO.g + 0.114 * FUNDO.b);
  const DIFERENCA = 45;   // o quanto o pixel precisa destoar do fundo
  const PROPORCAO = 0.012; // e quantos pixels da faixa precisam destoar

  const colunas = new Array(bruto.width).fill(0);
  const linhas = new Array(bruto.height).fill(0);

  for (let y = 0; y < bruto.height; y++) {
    for (let x = 0; x < bruto.width; x++) {
      if (Math.abs(data[y * bruto.width + x] - fundoCinza) > DIFERENCA) {
        colunas[x]++;
        linhas[y]++;
      }
    }
  }

  const primeiro = (lista, limite) => Math.max(0, lista.findIndex((v) => v > limite));
  const ultimo = (lista, limite) => {
    for (let i = lista.length - 1; i >= 0; i--) if (lista[i] > limite) return i;
    return lista.length - 1;
  };

  const escala = largura / bruto.width;
  const margem = Math.round(largura * 0.012);
  const esquerda = Math.round(primeiro(colunas, bruto.height * PROPORCAO) * escala) - margem;
  const direita = Math.round(ultimo(colunas, bruto.height * PROPORCAO) * escala) + margem;
  const topo = Math.round(primeiro(linhas, bruto.width * PROPORCAO) * escala) - margem;
  const base = Math.round(ultimo(linhas, bruto.width * PROPORCAO) * escala) + margem;

  return {
    left: Math.max(0, esquerda),
    top: Math.max(0, topo),
    width: Math.min(largura, direita) - Math.max(0, esquerda),
    height: Math.min(altura, base) - Math.max(0, topo),
  };
}

/** Imagem limpa: sem marca d'água e sem o fundo sobrando em volta. */
async function arteLimpa() {
  let largura = info.width;
  let altura = info.height;
  let buffer = await sharp(entrada).flatten({ background: FUNDO }).toBuffer();

  if (cortarCanto) {
    // tira a faixa da direita e a de baixo, onde mora a marca d'água
    largura = Math.round(info.width * 0.88);
    altura = Math.round(info.height * 0.95);
    buffer = await sharp(buffer).extract({ left: 0, top: 0, width: largura, height: altura }).toBuffer();
    console.log(`  Marca d'água removida (corte para ${largura}x${altura})`);
  }

  const area = await acharArte(buffer, largura, altura);
  const aparada = await sharp(buffer).extract(area).toBuffer();
  console.log(`  Arte encontrada: ${area.width}x${area.height} (a partir de ${area.left},${area.top})`);
  return aparada;
}

const arte = await arteLimpa();

// Dentro da arte recortada o fundo aparece mais limpo: é esse tom que preenche
// as sobras dos ícones quadrados, para não ficar uma faixa de cor diferente.
const FUNDO_ARTE = await corDominante(arte);
console.log(`  Fundo da arte:   rgb(${FUNDO_ARTE.r}, ${FUNDO_ARTE.g}, ${FUNDO_ARTE.b})`);

/** Encaixa a arte num quadrado, com margem, sobre o fundo original dela. */
async function quadrado(tamanho, margem, arquivo) {
  const interno = Math.round(tamanho * (1 - margem * 2));
  const logo = await sharp(arte).resize(interno, interno, { fit: 'inside' }).toBuffer();
  await sharp({ create: { width: tamanho, height: tamanho, channels: 4, background: FUNDO_ARTE } })
    .composite([{ input: logo, gravity: 'center' }])
    .png()
    .toFile(path.join(SAIDA, arquivo));
  console.log(`  ${arquivo.padEnd(26)} ${tamanho}x${tamanho}`);
}

await quadrado(192, 0.03, 'icone-192.png');
await quadrado(512, 0.03, 'icone-512.png');
await quadrado(512, 0.18, 'icone-maskable-512.png'); // margem de segurança do Android
await quadrado(180, 0.04, 'apple-touch-icon.png');
await quadrado(32, 0.03, 'favicon-32.png');

// Faixa do cabeçalho: a arte inteira, no dobro do tamanho que aparece na tela
// (para ficar nítida no celular). Em JPEG porque o fundo é opaco - o mesmo
// desenho em PNG passava de 600 KB, peso demais para quem abre pelo 4G.
const faixa = await sharp(arte)
  .resize({ height: 520, fit: 'inside' })
  .jpeg({ quality: 86, mozjpeg: true })
  .toBuffer();
fs.writeFileSync(path.join(SAIDA, 'logo.jpg'), faixa);
fs.rmSync(path.join(SAIDA, 'logo.png'), { force: true });
const medidasFaixa = await sharp(faixa).metadata();
console.log(`  logo.jpg                   ${medidasFaixa.width}x${medidasFaixa.height}`
  + `  ${(faixa.length / 1024).toFixed(0)} KB (cabeçalho do app)`);

console.log('\n  Pronto! Atualize a página do app (Ctrl+F5) para ver.\n');
