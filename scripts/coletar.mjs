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

// Todas as fotos de um lote (a página do lote carrega essa lista à parte).
async function fotosFreitas(lote) {
  const qs = new URLSearchParams({ leilaoId: lote.leilaoId, loteNumero: String(parseInt(lote.lote, 10) || lote.lote) });
  const r = await fetch(`${FREITAS}/Leiloes/ListarFotosLote?${qs}`, {
    headers: { 'User-Agent': UA, 'X-Requested-With': 'XMLHttpRequest', Accept: 'text/html' },
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status} nas fotos`);
  const html = await r.text();
  const urls = [...html.matchAll(/src="(https:\/\/[^"]+\/FOTOS\/[^"]+\.(?:jpe?g|png|webp))"/gi)].map((m) => m[1]);
  return [...new Set(urls)];
}

const COLETORES = { freitas: buscarFreitas };
const FOTOS = { freitas: fotosFreitas };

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
    // Modelos com ano fixo (ex.: Eclipse GST só existiu nos anos 90): fora da faixa é cadastro errado.
    if (v.descartarForaDoAno) continue;
    parecido ??= { veiculo: v.id, exato: false };
  }
  return parecido;
}

async function lerJson(p, padrao) {
  try { return JSON.parse(await readFile(arq(p), 'utf8')); } catch { return padrao; }
}


// ---------------------------------------------------------------- Mobiauto (anúncios de venda)

const MOBIAUTO = 'https://www.mobiauto.com.br';
const PAUSA_ANUNCIOS_MS = 1200;
const MAX_ANOS_POR_MODELO = 20;
const SELOS_PRECO = { SUPER_PRICE: 'Super preço', GOOD_PRICE: 'Bom preço', FAIR_PRICE: 'Preço justo' };

function lerNextData(html) {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error('página sem dados');
  return JSON.parse(m[1]).props?.pageProps || {};
}

// caminho: "carros/honda/civic" ; sufixo opcional: "/ano-1994"
async function paginaMobiauto(caminho, sufixo = '') {
  const [tipo, ...resto] = caminho.split('/');
  const url = `${MOBIAUTO}/comprar/${tipo}/brasil/${resto.join('/')}${sufixo}`;
  const r = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'pt-BR' },
    redirect: 'manual',
    signal: AbortSignal.timeout(30000),
  });
  // Modelo sem nenhum anúncio no catálogo: a Mobiauto redireciona para a página geral.
  if (r.status >= 300 && r.status < 400) return { total: 0, anuncios: [], url };
  if (!r.ok) throw new Error(`HTTP ${r.status} em ${caminho}${sufixo}`);
  const html = await r.text();
  const deals = lerNextData(html).deals || {};
  const links = new Map();
  for (const m of html.matchAll(/href="(https:\/\/www\.mobiauto\.com\.br\/comprar\/[^"?#]*\/detalhes\/(\d+))/g)) links.set(m[2], m[1]);
  const anuncios = (deals.results || []).map((d) => converterMobiauto(d, links, url)).filter(Boolean);
  return { total: deals.numResults ?? anuncios.length, anuncios, url };
}

function converterMobiauto(d, links, urlBusca) {
  const t = d.trim || {};
  const marca = t.make?.name || '';
  const modelo = t.model?.name || '';
  if (!marca || !modelo) return null;
  const imagens = [...(d.images || [])]
    .sort((a, b) => a.position - b.position)
    .map((f) => `https://image1.mobiauto.com.br/images/api/images/v1.0/${f.imageId}/transform/fl_progressive,f_webp,q_70,w_600`);
  const loc = d.dealer?.location || {};
  return {
    id: `mobiauto-${d.id}`,
    fonte: 'mobiauto',
    descricao: `${marca} ${modelo} ${t.name || ''}`.trim(),
    marca,
    modelo,
    versao: t.name || '',
    ano: t.model?.year || null,
    anoFab: t.productionYear || null,
    km: d.km ?? null,
    valor: d.price ?? null,
    valorRotulo: SELOS_PRECO[d.priceTag] || '',
    cambio: t.transmission?.name || '',
    combustivel: t.fuel?.name || '',
    carroceria: t.bodystyle?.name || '',
    portas: t.doors || null,
    zeroKm: !!d.deal0km,
    loja: d.dealer?.name || '',
    cidade: loc.city || '',
    uf: loc.state || '',
    imagem: imagens[0] || null,
    imagens,
    url: links.get(String(d.id)) || urlBusca,
  };
}

async function coletarAnuncios(cfg, veiculos) {
  const encontrados = new Map();
  let analisados = 0; let pedidos = 0; const erros = [];

  const guardar = (a, v, { soExatos }) => {
    analisados++;
    const m = casar(a, [v]);
    if (!m || (soExatos && !m.exato)) return;
    const ja = encontrados.get(a.id);
    if (!ja || (m.exato && !ja.exato)) encontrados.set(a.id, { ...a, ...m });
  };

  for (const v of veiculos) {
    for (const caminho of v.mobiauto || []) {
      try {
        const base = await paginaMobiauto(caminho); pedidos++;
        await dormir(PAUSA_ANUNCIOS_MS);
        const faltam = base.total > base.anuncios.length;
        const span = v.anoMin && v.anoMax ? v.anoMax - v.anoMin + 1 : 0;

        if (faltam && span && span <= MAX_ANOS_POR_MODELO) {
          // Muitos anúncios no total: pergunta ano a ano dentro da faixa da lista.
          let porAno = 0;
          for (let ano = v.anoMin; ano <= v.anoMax; ano++) {
            const pg = await paginaMobiauto(caminho, `/ano-${ano}`); pedidos++;
            pg.anuncios.forEach((a) => guardar(a, v, { soExatos: true }));
            porAno += pg.anuncios.length;
            await dormir(PAUSA_ANUNCIOS_MS);
          }
          base.anuncios.forEach((a) => guardar(a, v, { soExatos: true }));
          console.log(`[mobiauto] ${caminho}: ${base.total} no total, ${porAno} lidos ano a ano (${v.anoMin}–${v.anoMax})`);
        } else {
          base.anuncios.forEach((a) => guardar(a, v, { soExatos: false }));
          console.log(`[mobiauto] ${caminho}: ${base.total} anúncios`);
        }
      } catch (e) {
        erros.push(`${caminho}: ${e.message}`);
        console.warn(`[mobiauto] erro em ${caminho}: ${e.message}`);
      }
    }
  }
  // A mesma loja às vezes publica o mesmo carro duas vezes: fica só um (o com mais fotos).
  const unicos = new Map();
  for (const a of encontrados.values()) {
    const chave = [a.veiculo, a.ano, a.km, a.valor, normalizar(a.loja), normalizar(a.cidade)].join('|');
    const ja = unicos.get(chave);
    if (!ja || a.imagens.length > ja.imagens.length) unicos.set(chave, a);
  }
  const repetidos = encontrados.size - unicos.size;
  if (repetidos) console.log(`[mobiauto] ${repetidos} anúncio(s) repetido(s) removido(s)`);
  const manter = new Set(unicos.values());
  for (const [id, a] of encontrados) if (!manter.has(a)) encontrados.delete(id);
  return { encontrados, fontes: { mobiauto: { coleta: true, ok: pedidos > 0, analisados, erros } } };
}

// ---------------------------------------------------------------- leilões

async function coletarLeiloes(cfg, veiculos) {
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

  const anterior = new Map((await lerJson('data/lotes.json', { lotes: [] })).lotes.map((l) => [l.id, l]));
  for (const l of encontrados.values()) {
    const conhecidas = anterior.get(l.id)?.imagens;
    if (conhecidas?.length) { l.imagens = conhecidas; continue; }
    if (!FOTOS[l.fonte]) continue;
    try {
      l.imagens = await FOTOS[l.fonte](l);
      await dormir(PAUSA_MS / 2);
    } catch (e) {
      console.warn(`[${l.fonte}] fotos de ${l.id}: ${e.message}`);
    }
    if (!l.imagens?.length && l.imagem) l.imagens = [l.imagem];
  }
  return { encontrados, fontes };
}

// ---------------------------------------------------------------- gravação

async function salvar({ encontrados, fontes }, arqAtivos, arqHist, agora, rotulo) {
  // Se a coleta falhou por completo, mantém os dados anteriores em vez de zerar a vitrine.
  if (!Object.values(fontes).some((f) => f.coleta && f.ok)) {
    console.error(`[${rotulo}] nenhuma fonte respondeu; dados anteriores mantidos.`);
    return false;
  }
  const anterior = await lerJson(arqAtivos, { lotes: [] });
  const historico = await lerJson(arqHist, { lotes: [] });

  const antes = new Map(anterior.lotes.map((l) => [l.id, l]));
  const lotes = [...encontrados.values()].map((l) => {
    const old = antes.get(l.id);
    const historicoValor = old?.historicoValor || [];
    if (l.valor != null && historicoValor.at(-1)?.valor !== l.valor) historicoValor.push({ em: agora, valor: l.valor });
    return { ...l, primeiraVez: old?.primeiraVez || agora, atualizadoEm: agora, historicoValor: historicoValor.slice(-20) };
  });

  // O que sumiu da busca vai para o histórico com o último valor visto.
  const atuais = new Set(lotes.map((l) => l.id));
  const sairam = anterior.lotes.filter((l) => !atuais.has(l.id) && fontes[l.fonte]?.coleta);
  const novosHist = [
    ...sairam.map((l) => ({ ...l, saiuEm: agora })),
    ...historico.lotes.filter((h) => !atuais.has(h.id) && !sairam.some((s) => s.id === h.id)),
  ].slice(0, MAX_HISTORICO);

  const ontem = Date.now() - 24 * 3600e3;
  const entraram24h = lotes.filter((l) => Date.parse(l.primeiraVez) > ontem).length;
  const sairam24h = novosHist.filter((l) => Date.parse(l.saiuEm) > ontem).length;

  await writeFile(arq(arqAtivos), JSON.stringify({ atualizadoEm: agora, fontes, entraram24h, sairam24h, lotes }, null, 1) + '\n');
  await writeFile(arq(arqHist), JSON.stringify({ atualizadoEm: agora, lotes: novosHist }, null, 1) + '\n');
  console.log(`[${rotulo}] OK: ${lotes.length} na lista, ${sairam.length} foram para o histórico.`);
  return true;
}

async function main() {
  const cfg = await lerJson('config/watchlist.json');
  const veiculos = cfg.veiculos.map((v) => ({ ...v, _re: new RegExp(v.padrao) }));
  const agora = new Date().toISOString();
  const so = process.argv[2]; // "anuncios" ou "leiloes" para rodar só uma parte

  let ok = false;
  if (so !== 'anuncios') ok = (await salvar(await coletarLeiloes(cfg, veiculos), 'data/lotes.json', 'data/historico.json', agora, 'leilões')) || ok;
  if (so !== 'leiloes') ok = (await salvar(await coletarAnuncios(cfg, veiculos), 'data/anuncios.json', 'data/anuncios-historico.json', agora, 'anúncios')) || ok;
  if (!ok) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e); process.exitCode = 1; });
}
