// Coletor de lotes. Roda no GitHub Actions (Node 20+, sem dependências).
// Lê config/watchlist.json, busca cada termo nos leiloeiros com coleta automática,
// filtra pelos padrões da lista e grava data/lotes.json e data/historico.json.
//
// Uso local:  node scripts/coletar.mjs

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arq = (p) => path.join(RAIZ, p);

const UA = 'Mozilla/5.0 (compatible; radar-leiloes/1.0; uso pessoal)';
const PAUSA_MS = 1500;          // intervalo entre requisições, para não sobrecarregar o site
const MAX_PAGINAS = 5;          // páginas por termo (40 lotes cada)
const MAX_HISTORICO = 800;

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

export function normalizar(txt = '') {
  return txt
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function limparHtml(s = '') {
  return s
    .replace(/<br\s*\/?>/gi, ' · ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^ ?· ?| ?· ?$/g, '')
    .trim();
}

// "14/15" -> 2015 ; "1994/1995" -> 1995 ; "94" -> 1994
export function extrairAno(desc) {
  const m = desc.match(/\b(\d{2}|\d{4})\s*\/\s*(\d{2}|\d{4})\b/);
  const bruto = m ? m[2] : (desc.match(/\b(19[5-9]\d|20[0-3]\d)\b/) || [])[1];
  if (!bruto) return null;
  let ano = parseInt(bruto, 10);
  if (ano < 100) ano += ano > 40 ? 1900 : 2000;
  return ano;
}

function precoNumero(txt) {
  const m = txt && txt.match(/[\d.]+,\d{2}/);
  return m ? parseFloat(m[0].replace(/\./g, '').replace(',', '.')) : null;
}

// ---------------------------------------------------------------- Freitas

const FREITAS = 'https://www.freitasleiloeiro.com.br';

function parseFreitas(html) {
  const pedacos = html.split(/<div class="cardlote">/).slice(1);
  return pedacos.map((c) => {
    const link = (c.match(/href="(\/Leiloes\/LoteDetalhes\?leilaoId=(\d+)&(?:amp;)?loteNumero=(\d+))"/) || []);
    const spans = [...(c.match(/cardLote-data">([\s\S]*?)<\/div>/) || ['', ''])[1].matchAll(/<span[^>]*>([^<]*)<\/span>/g)].map((x) => x[1].trim());
    const desc = limparHtml((c.match(/cardLote-descVeic">\s*<span>([\s\S]*?)<\/span>/) || [])[1]);
    const nomeLote = limparHtml((c.match(/cardLote-desc(?!Veic)[^"]*">\s*<span[^>]*>([\s\S]*?)<\/span>/) || [])[1]);
    const valor = limparHtml((c.match(/cardLote-vlr">([\s\S]*?)<\/div>/) || [])[1]);
    const rotulo = limparHtml((c.match(/cardLote-lance">([\s\S]*?)<\/div>/) || [])[1]);
    const detalhes = limparHtml((c.match(/cardLote-details">\s*<span[^>]*>([\s\S]*?)<\/span>/) || [])[1]);
    const status = limparHtml((c.match(/cardLote-btn[^>]*>([\s\S]*?)<\/span>/) || [])[1]);
    const img = (c.match(/class="cardLote-img"[^>]*/) && c.match(/<img src="([^"]+)" class="cardLote-img"/)) || [];
    const loteNum = limparHtml((c.match(/cardLote-lote">([\s\S]*?)<\/div>/) || [])[1]);
    if (!link[1]) return null;
    const [dia, mes, ano] = (spans[0] || '').split('/');
    return {
      id: `freitas-${link[2]}-${link[3]}`,
      fonte: 'freitas',
      leilaoId: link[2],
      lote: loteNum || link[3],
      descricao: desc || nomeLote,
      ano: extrairAno(desc || nomeLote),
      valor: precoNumero(valor),
      valorTexto: valor,
      valorRotulo: rotulo,
      condicao: detalhes,
      status,
      data: ano ? `${ano}-${mes}-${dia}` : null,
      hora: spans[1] || null,
      url: FREITAS + link[1].replace(/&amp;/g, '&'),
      imagem: img[1] || null,
    };
  }).filter(Boolean);
}

async function buscarFreitas(termo) {
  const todos = [];
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const qs = new URLSearchParams({
      Nome: termo, Categoria: '1', TipoLoteId: '0', FaixaValor: '', Condicao: '', PatioId: '',
      AnoModeloMin: '', AnoModeloMax: '', ArCondicionado: 'false', DirecaoAssistida: 'false',
      Tag: '', Estado: '', Cidade: '', ClienteSclId: '0', PageNumber: String(pagina), TopRows: '40',
    });
    const r = await fetch(`${FREITAS}/Leiloes/PesquisarLotes?${qs}`, {
      headers: { 'User-Agent': UA, 'X-Requested-With': 'XMLHttpRequest', Accept: 'text/html' },
      signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status} ao buscar "${termo}"`);
    const html = await r.text();
    const lotes = parseFreitas(html);
    todos.push(...lotes);
    if (lotes.length < 40) break;
    await dormir(PAUSA_MS);
  }
  return todos;
}

const COLETORES = { freitas: buscarFreitas };

// ---------------------------------------------------------------- casamento

// Devolve { veiculo, exato }. "exato" = modelo e ano batem; senão é só "parecido"
// (mesmo modelo, ano fora da faixa) e aparece no site só com o filtro "parecidos" ligado.
function casar(lote, veiculos) {
  const n = normalizar(lote.descricao);
  let parecido = null;
  for (const v of veiculos) {
    if (!v._re.test(n)) continue;
    const foraDoAno =
      (v.anoMin && (!lote.ano || lote.ano < v.anoMin)) ||
      (v.anoMax && (!lote.ano || lote.ano > v.anoMax));
    if (!foraDoAno) return { veiculo: v.id, exato: true };
    parecido ??= { veiculo: v.id, exato: false };
  }
  return parecido;
}

async function lerJson(p, padrao) {
  try { return JSON.parse(await readFile(arq(p), 'utf8')); } catch { return padrao; }
}

async function main() {
  const cfg = await lerJson('config/watchlist.json');
  const veiculos = cfg.veiculos.map((v) => ({ ...v, _re: new RegExp(v.padrao) }));
  const anterior = await lerJson('data/lotes.json', { lotes: [] });
  const historico = await lerJson('data/historico.json', { lotes: [] });
  const agora = new Date().toISOString();

  const encontrados = new Map();
  const fontes = {};

  for (const [chave, info] of Object.entries(cfg.leiloeiros)) {
    if (!info.coleta || !COLETORES[chave]) {
      fontes[chave] = { coleta: false };
      continue;
    }
    const termos = [...new Set(cfg.veiculos.flatMap((v) => v.buscas || [v.busca]).map((t) => t.toLowerCase()))];
    let brutos = 0; const erros = [];
    for (const termo of termos) {
      try {
        const lotes = await COLETORES[chave](termo);
        brutos += lotes.length;
        for (const l of lotes) {
          const m = casar(l, veiculos);
          const ja = encontrados.get(l.id);
          if (m && (!ja || (m.exato && !ja.exato))) encontrados.set(l.id, { ...l, ...m });
        }
        console.log(`[${chave}] "${termo}": ${lotes.length} lotes`);
      } catch (e) {
        erros.push(`${termo}: ${e.message}`);
        console.warn(`[${chave}] erro em "${termo}": ${e.message}`);
      }
      await dormir(PAUSA_MS);
    }
    fontes[chave] = { coleta: true, ok: erros.length < termos.length, analisados: brutos, erros };
  }

  // Se a coleta falhou por completo, mantém os dados anteriores em vez de zerar a vitrine.
  const algumaOk = Object.values(fontes).some((f) => f.coleta && f.ok);
  if (!algumaOk) {
    console.error('Nenhuma fonte respondeu; dados anteriores mantidos.');
    process.exitCode = 1;
    return;
  }

  const antes = new Map(anterior.lotes.map((l) => [l.id, l]));
  const lotes = [...encontrados.values()].map((l) => {
    const old = antes.get(l.id);
    const visto = old?.primeiraVez || agora;
    const historicoValor = old?.historicoValor || [];
    if (l.valor != null && (historicoValor.at(-1)?.valor !== l.valor)) historicoValor.push({ em: agora, valor: l.valor });
    return { ...l, primeiraVez: visto, atualizadoEm: agora, historicoValor: historicoValor.slice(-20) };
  });

  // Lotes que sumiram da busca vão para o histórico com o último valor visto.
  const atuais = new Set(lotes.map((l) => l.id));
  const sairam = anterior.lotes.filter((l) => !atuais.has(l.id) && l.fonte in fontes && fontes[l.fonte].coleta);
  const novosHist = [
    ...sairam.map((l) => ({ ...l, saiuEm: agora })),
    ...historico.lotes.filter((h) => !atuais.has(h.id) && !sairam.some((s) => s.id === h.id)),
  ].slice(0, MAX_HISTORICO);

  const ontem = Date.now() - 24 * 3600e3;
  const entraram24h = lotes.filter((l) => Date.parse(l.primeiraVez) > ontem).length;
  const sairam24h = novosHist.filter((l) => Date.parse(l.saiuEm) > ontem).length;

  await writeFile(arq('data/lotes.json'), JSON.stringify({ atualizadoEm: agora, fontes, entraram24h, sairam24h, lotes }, null, 1) + '\n');
  await writeFile(arq('data/historico.json'), JSON.stringify({ atualizadoEm: agora, lotes: novosHist }, null, 1) + '\n');
  console.log(`OK: ${lotes.length} lotes na lista, ${sairam.length} foram para o histórico.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e); process.exitCode = 1; });
}
