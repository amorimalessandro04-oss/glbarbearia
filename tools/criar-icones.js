// ---------------------------------------------------------------------------
// Gera os icones do PWA (PNG puro, sem nenhuma biblioteca externa).
//   node tools/criar-icones.js
// Desenha o "GL" com a barra do poste de barbeiro, no estilo da logo.
// ---------------------------------------------------------------------------
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SAIDA = path.join(__dirname, '..', 'public', 'img');

// ------------------------------ PNG na unha --------------------------------
const TABELA_CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buffer) {
  let c = -1;
  for (const byte of buffer) c = TABELA_CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(tipo, dados) {
  const tamanho = Buffer.alloc(4);
  tamanho.writeUInt32BE(dados.length);
  const corpo = Buffer.concat([Buffer.from(tipo, 'ascii'), dados]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(corpo));
  return Buffer.concat([tamanho, corpo, crc]);
}

function salvarPNG(caminho, largura, altura, rgba) {
  const linhas = Buffer.alloc((largura * 4 + 1) * altura);
  for (let y = 0; y < altura; y++) {
    linhas[y * (largura * 4 + 1)] = 0; // filtro "none"
    rgba.copy(linhas, y * (largura * 4 + 1) + 1, y * largura * 4, (y + 1) * largura * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largura, 0);
  ihdr.writeUInt32BE(altura, 4);
  ihdr[8] = 8;   // 8 bits por canal
  ihdr[9] = 6;   // RGBA
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(linhas, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(caminho, png);
  return png.length;
}

// ------------------------------ desenho ------------------------------------
const misturar = (fundo, cor, alfa) => [
  fundo[0] + (cor[0] - fundo[0]) * alfa,
  fundo[1] + (cor[1] - fundo[1]) * alfa,
  fundo[2] + (cor[2] - fundo[2]) * alfa,
];

const PRETO = [12, 12, 15];
const DOURADO = [212, 175, 55];
const VERMELHO = [214, 40, 57];
const AZUL = [30, 90, 200];
const BRANCO = [245, 245, 248];

/**
 * Formas em coordenadas 0..1 (independentes do tamanho final).
 * Retorna a cor do ponto ou null quando o ponto nao pertence ao desenho.
 */
function pintar(u, v, maskable) {
  const escala = maskable ? 0.78 : 1;   // maskable deixa margem de seguranca
  const x = (u - 0.5) / escala + 0.5;
  const y = (v - 0.5) / escala + 0.5;

  // --------- letras GL ---------
  const cx = 0.5;
  const cy = 0.44;
  const alturaLetra = 0.30;
  const grossura = 0.075;

  // G: anel aberto do lado direito + lingueta
  const gx = cx - 0.155;
  const raio = alturaLetra / 2;
  const dx = (x - gx) / 1.0;
  const dy = y - cy;
  const dist = Math.hypot(dx, dy);
  const anel = dist < raio && dist > raio - grossura;
  const angulo = Math.atan2(dy, dx);
  const aberto = angulo > -0.42 && angulo < 0.42 && x > gx;     // "boca" do G
  const lingueta = x > gx + raio * 0.05 && x < gx + raio + 0.005
    && y > cy - grossura * 0.55 && y < cy + grossura * 0.55;
  const perna = x > gx + raio - grossura && x < gx + raio
    && y > cy - grossura * 0.55 && y < raio * 0.62 + cy;
  const letraG = (anel && !aberto) || lingueta || perna;

  // L: haste + base
  const lx = cx + 0.10;
  const haste = x > lx && x < lx + grossura && y > cy - raio && y < cy + raio;
  const base = x > lx && x < lx + 0.145 && y > cy + raio - grossura && y < cy + raio;
  const letraL = haste || base;

  if (letraG || letraL) {
    const brilho = 1 - (y - (cy - raio)) / (alturaLetra * 1.6); // degrade prata
    const tom = 150 + brilho * 105;
    return [tom, tom, Math.min(255, tom + 6)];
  }

  // contorno preto grosso ao redor das letras (estilo graffiti)
  for (const passo of [0.012, 0.02]) {
    for (const [ox, oy] of [[passo, 0], [-passo, 0], [0, passo], [0, -passo], [passo, passo], [-passo, -passo]]) {
      const p = pintarLetraSimples(x + ox, y + oy, cx, cy, raio, grossura);
      if (p) return [8, 8, 10];
    }
  }

  // --------- barra do poste de barbeiro ---------
  const barraTopo = 0.70;
  const barraBase = 0.80;
  if (y > barraTopo && y < barraBase && x > 0.16 && x < 0.84) {
    const faixa = ((x * 7 - y * 3) % 0.6 + 0.6) % 0.6;
    const cor = faixa < 0.2 ? VERMELHO : faixa < 0.4 ? BRANCO : AZUL;
    return cor;
  }
  // moldura dourada da barra
  if (y > barraTopo - 0.012 && y < barraBase + 0.012 && x > 0.148 && x < 0.852) return DOURADO;

  // --------- coroa (3 pontas) sobre as letras ---------
  const coroaBase = 0.185;
  if (y > 0.10 && y < coroaBase && x > 0.40 && x < 0.60) {
    const t = (x - 0.40) / 0.20;              // 0..1 na largura da coroa
    const onda = Math.abs(((t * 3) % 1) - 0.5) * 2;  // 3 pontas
    const topo = 0.10 + onda * 0.055;
    if (y > topo) return DOURADO;
  }

  return null;
}

// versao enxuta usada so para calcular o contorno
function pintarLetraSimples(x, y, cx, cy, raio, grossura) {
  const gx = cx - 0.155;
  const dist = Math.hypot(x - gx, y - cy);
  const angulo = Math.atan2(y - cy, x - gx);
  const anel = dist < raio && dist > raio - grossura && !(angulo > -0.42 && angulo < 0.42 && x > gx);
  const lingueta = x > gx && x < gx + raio && y > cy - grossura * 0.55 && y < cy + grossura * 0.55;
  const lx = cx + 0.10;
  const haste = x > lx && x < lx + grossura && y > cy - raio && y < cy + raio;
  const base = x > lx && x < lx + 0.145 && y > cy + raio - grossura && y < cy + raio;
  return anel || lingueta || haste || base;
}

function gerar(tamanho, { maskable = false, transparente = false } = {}) {
  const rgba = Buffer.alloc(tamanho * tamanho * 4);
  const AMOSTRAS = 3; // suaviza as bordas (3x3 por pixel)

  for (let y = 0; y < tamanho; y++) {
    for (let x = 0; x < tamanho; x++) {
      let r = 0, g = 0, b = 0, a = 0;

      for (let sy = 0; sy < AMOSTRAS; sy++) {
        for (let sx = 0; sx < AMOSTRAS; sx++) {
          const u = (x + (sx + 0.5) / AMOSTRAS) / tamanho;
          const v = (y + (sy + 0.5) / AMOSTRAS) / tamanho;

          // fundo: degrade escuro com cantos arredondados
          const raioCanto = maskable ? 0 : 0.18;
          const foraDoCanto = !maskable && (
            Math.hypot(Math.max(0, raioCanto - u), Math.max(0, raioCanto - v)) > raioCanto ||
            Math.hypot(Math.max(0, u - (1 - raioCanto)), Math.max(0, raioCanto - v)) > raioCanto ||
            Math.hypot(Math.max(0, raioCanto - u), Math.max(0, v - (1 - raioCanto))) > raioCanto ||
            Math.hypot(Math.max(0, u - (1 - raioCanto)), Math.max(0, v - (1 - raioCanto))) > raioCanto
          );

          let cor;
          let alfa = 1;
          if (foraDoCanto) {
            alfa = 0;
            cor = PRETO;
          } else {
            const brilhoFundo = 1 - v * 0.35;
            cor = [PRETO[0] + 20 * brilhoFundo, PRETO[1] + 20 * brilhoFundo, PRETO[2] + 24 * brilhoFundo];
            if (transparente) alfa = 0;
            // moldura dourada
            const borda = Math.min(u, v, 1 - u, 1 - v);
            if (!maskable && borda < 0.022 && borda > 0.008) cor = misturar(cor, DOURADO, 0.9);
          }

          const desenho = pintar(u, v, maskable);
          if (desenho) { cor = desenho; alfa = 1; }

          r += cor[0] * alfa; g += cor[1] * alfa; b += cor[2] * alfa; a += alfa;
        }
      }

      const n = AMOSTRAS * AMOSTRAS;
      const i = (y * tamanho + x) * 4;
      const alfaFinal = a / n;
      rgba[i] = Math.round(alfaFinal ? r / a : 0);
      rgba[i + 1] = Math.round(alfaFinal ? g / a : 0);
      rgba[i + 2] = Math.round(alfaFinal ? b / a : 0);
      rgba[i + 3] = Math.round(alfaFinal * 255);
    }
  }
  return rgba;
}

// --------------------------------- rodar -----------------------------------
fs.mkdirSync(SAIDA, { recursive: true });

const arquivos = [
  ['icone-192.png', 192, {}],
  ['icone-512.png', 512, {}],
  ['icone-maskable-512.png', 512, { maskable: true }],
  ['apple-touch-icon.png', 180, { maskable: true }],
  ['favicon-32.png', 32, {}],
];

for (const [nome, tamanho, opcoes] of arquivos) {
  const bytes = salvarPNG(path.join(SAIDA, nome), tamanho, tamanho, gerar(tamanho, opcoes));
  console.log(`  ${nome.padEnd(26)} ${tamanho}x${tamanho}  ${(bytes / 1024).toFixed(1)} KB`);
}
console.log('\n  Ícones criados em public/img/');
console.log('  Para usar a logo real: salve o arquivo como public/img/logo.png (o app usa automaticamente).');
