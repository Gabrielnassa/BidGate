/* Radar de carros. Site estático: lê data/*.json gerados pelo GitHub Actions.
   Duas vitrines na mesma tela: Anúncios (lojas e particulares) e Leilões. */
(() => {
  'use strict';

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  const CHAVE_FAV = 'radar:favoritos';
  const CHAVE_FIX = 'radar:fixados';
  const CHAVE_FILTROS = 'radar:filtros2';

  const NOMES_FONTE = {
    freitas: 'Freitas', copart: 'Copart', sodre: 'Sodré Santoro',
    mobiauto: 'Mobiauto', olx: 'OLX', mercadolivre: 'Mercado Livre',
  };
  const NOME_CURTO = { sodre: 'Sodré', mercadolivre: 'Mercado Livre' };
  const COR_FONTE = {
    freitas: 'var(--cor-freitas)', copart: 'var(--cor-copart)', sodre: 'var(--cor-sodre)',
    mobiauto: 'var(--cor-mobiauto)', olx: 'var(--cor-olx)', mercadolivre: 'var(--cor-ml)',
  };

  const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
  const numero = new Intl.NumberFormat('pt-BR');

  // Textos e opções que mudam entre as duas vitrines.
  const MODOS = {
    anuncios: {
      titulo: 'Anúncios no Brasil',
      sub: 'Carros e motos da sua lista à venda em lojas e com particulares. Atualizado de hora em hora.',
      abaAtivos: 'Anunciados',
      filtro1: 'Estado',
      todos1: 'Todo o Brasil',
      aviso: 'A Mobiauto é lida automaticamente. OLX, Webmotors e Mercado Livre bloqueiam leitura automática: em Minha lista, cada modelo tem o botão com a busca pronta no site deles.',
      secao: 'Anúncios encontrados',
      unidade: ['anúncio', 'anúncios'],
      ordens: [['novos', 'Entraram por último'], ['menor', 'Menor preço'], ['maior', 'Maior preço'], ['ano', 'Mais antigos (ano)'], ['km', 'Menos rodados']],
      vazioHist: 'Quando um anúncio some (vendido ou retirado), ele vem para cá com o último preço visto.',
    },
    leiloes: {
      titulo: 'Leilões',
      sub: 'Lotes da sua lista na Freitas, Copart e Sodré Santoro. A Freitas é lida automaticamente de hora em hora.',
      abaAtivos: 'Ativos',
      filtro1: 'Leiloeiro',
      todos1: 'Todos os leiloeiros',
      aviso: 'Copart e Sodré Santoro bloqueiam leitura automática: em Minha lista, cada modelo tem o botão com a busca pronta no site deles, e dá para fixar um lote de lá.',
      secao: 'Lotes encontrados',
      unidade: ['lote', 'lotes'],
      ordens: [['data', 'Leilão mais próximo'], ['novos', 'Entraram por último'], ['menor', 'Menor valor'], ['maior', 'Maior valor'], ['ano', 'Mais antigos (ano)']],
      vazioHist: 'Quando um lote sai do leilão, ele vem para cá com o último lance visto.',
    },
  };

  const estado = {
    cfg: { leiloeiros: {}, classificados: {}, veiculos: [] },
    dados: {
      anuncios: { ativos: [], passados: [], info: {} },
      leiloes: { ativos: [], passados: [], info: {} },
    },
    modo: 'anuncios',
    aba: { anuncios: 'ativos', leiloes: 'ativos' },
    favs: ler(CHAVE_FAV, {}),
    fixados: ler(CHAVE_FIX, []),
  };

  function ler(chave, padrao) {
    try { return JSON.parse(localStorage.getItem(chave)) ?? padrao; } catch { return padrao; }
  }
  function gravar(chave, valor) {
    try { localStorage.setItem(chave, JSON.stringify(valor)); } catch { /* modo privado */ }
  }

  async function json(caminho, padrao) {
    try {
      const r = await fetch(`${caminho}?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      return await r.json();
    } catch (e) {
      console.warn('Falha ao ler', caminho, e);
      return padrao;
    }
  }

  // ---------------------------------------------------------------- texto

  const SIGLAS_MINUSCULAS = new Set(['GOL', 'UNO', 'KA', 'UP', 'FOX', 'ONIX']);
  function capitalizar(palavra) {
    if (/\d/.test(palavra) || (palavra.length <= 3 && !SIGLAS_MINUSCULAS.has(palavra))) return palavra;
    return palavra.charAt(0) + palavra.slice(1).toLowerCase();
  }

  // Leilão: "I/FORD RANGER XLT CD4 32, 12/13, PLACA: F__-___7, DIESEL, PRATA"
  function quebrarDescricao(desc = '') {
    const partes = desc.split(',').map((p) => p.trim()).filter(Boolean);
    if (partes.length < 2) return { titulo: desc, detalhes: [], placa: '' };
    const modelo = partes.shift().replace(/^I\//, '').replace(/\//g, ' ').split(/\s+/).map(capitalizar).join(' ');
    let placa = '';
    const detalhes = [];
    for (const p of partes) {
      if (/^PLACA/i.test(p)) { const m = p.match(/(\d)\s*$/); placa = m ? m[1] : ''; continue; }
      if (/^\d{2,4}\s*\/\s*\d{2,4}$/.test(p)) continue;
      detalhes.push(p.split(/\s+/).map((w) => capitalizar(w.toUpperCase())).join(' '));
    }
    return { titulo: modelo, detalhes, placa };
  }

  // Anúncio: marca + modelo + versão sem repetir o modelo ("Audi A3 A3 1.8" -> "Audi A3 1.8")
  function tituloAnuncio(a) {
    const primeira = semAcento((a.modelo || '').split(/\s+/)[0]);
    const versao = a.versao || '';
    if (primeira && semAcento(versao).startsWith(primeira)) return `${a.marca} ${versao}`.trim();
    // "S 1000 R" + "R" -> "S 1000 R"; "S 1000 XR" + "XR ABS" -> "S 1000 XR ABS"
    const ultima = semAcento((a.modelo || '').split(/\s+/).at(-1));
    const v1 = semAcento(versao.split(/\s+/)[0]);
    if (ultima && v1 === ultima && /\s/.test(a.modelo || '')) return `${a.marca} ${a.modelo} ${versao.split(/\s+/).slice(1).join(' ')}`.trim();
    return `${a.marca} ${a.modelo} ${versao}`.trim();
  }

  function dataBR(iso, comAno = false) {
    if (!iso) return '';
    const [a, m, d] = iso.slice(0, 10).split('-');
    return comAno ? `${d}/${m}/${a}` : `${d}/${m}`;
  }
  function hojeISO() {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }
  function haQuanto(iso) {
    if (!iso) return 'nunca';
    const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (min < 2) return 'agora';
    if (min < 60) return `há ${min} min`;
    const h = Math.round(min / 60);
    if (h < 48) return `há ${h} h`;
    return `há ${Math.round(h / 24)} dias`;
  }
  function urlBusca(modelo, termo) {
    const t = termo.toLowerCase().trim();
    return modelo
      .replace('{q}', encodeURIComponent(t))
      .replace('{slug}', encodeURIComponent(t.replace(/\s+/g, '_')))
      .replace('{hifen}', encodeURIComponent(t.replace(/\s+/g, '-')));
  }
  const veiculoPorId = (id) => estado.cfg.veiculos.find((v) => v.id === id);
  const dadosModo = () => estado.dados[estado.modo];

  // ---------------------------------------------------------------- dados

  function prepararFixado(f, origem) {
    const ano = parseInt(f.ano, 10) || null;
    const valor = f.valor === '' || f.valor == null ? null : Number(String(f.valor).replace(/\./g, '').replace(',', '.'));
    return {
      id: f.id || `fix-${origem}-${f.url}`,
      fonte: f.fonte || 'copart',
      veiculo: f.veiculo || '',
      exato: true,
      descricao: f.descricao || 'Lote fixado',
      ano,
      valor: Number.isFinite(valor) ? valor : null,
      valorRotulo: f.valorRotulo || (valor ? 'Lance informado' : ''),
      condicao: f.condicao || '',
      data: f.data || null,
      hora: f.hora || null,
      url: f.url,
      imagem: f.imagem || null,
      lote: f.lote || '',
      primeiraVez: f.criadoEm || null,
      fixado: origem,
    };
  }

  // O primeiro dia de coleta marca tudo como "novo"; só é novo o que entrou depois dele.
  function marcarNovos(lista) {
    const vezes = lista.map((l) => Date.parse(l.primeiraVez)).filter(Number.isFinite);
    const inicio = vezes.length ? Math.min(...vezes) : 0;
    const limite = Date.now() - 48 * 3600e3;
    lista.forEach((l) => {
      const t = Date.parse(l.primeiraVez);
      l._novo = Number.isFinite(t) && t > inicio + 3600e3 && t > limite;
    });
  }

  async function carregar() {
    const [cfg, lotes, hist, manuais, anuncios, anunciosHist] = await Promise.all([
      json('config/watchlist.json', { leiloeiros: {}, classificados: {}, veiculos: [] }),
      json('data/lotes.json', null),
      json('data/historico.json', { lotes: [] }),
      json('data/manuais.json', { lotes: [] }),
      json('data/anuncios.json', null),
      json('data/anuncios-historico.json', { lotes: [] }),
    ]);
    estado.cfg = { classificados: {}, ...cfg };

    const L = estado.dados.leiloes;
    L.info = lotes || { semDados: true };
    L.coletados = lotes?.lotes || [];
    L.historico = hist.lotes || [];
    L.manuais = (manuais.lotes || []).map((m) => prepararFixado(m, 'arquivo'));
    montarLeiloes();

    const A = estado.dados.anuncios;
    A.info = anuncios || { semDados: true };
    A.ativos = (anuncios?.lotes || []).map((a) => ({ ...a, titulo: tituloAnuncio(a) }));
    A.passados = (anunciosHist.lotes || []).map((a) => ({ ...a, titulo: tituloAnuncio(a) }));
    marcarNovos(A.ativos);
  }

  function montarLeiloes() {
    const L = estado.dados.leiloes;
    const hoje = hojeISO();
    const fixados = [...L.manuais, ...estado.fixados.map((f) => prepararFixado(f, 'local'))];
    L.ativos = [...L.coletados, ...fixados.filter((f) => !f.data || f.data >= hoje)];
    L.passados = [...fixados.filter((f) => f.data && f.data < hoje).map((f) => ({ ...f, saiuEm: f.data })), ...L.historico];
    marcarNovos(L.coletados);
  }

  // ---------------------------------------------------------------- filtros

  const padraoFiltros = (modo) => ({ texto: '', marca: '', modelo: '', veiculo: '', versao: '', km: '', grupo: '', tipo: '', parecidos: true, ordem: MODOS[modo].ordens[0][0] });
  const salvos = ler(CHAVE_FILTROS, {});
  const filtrosPorModo = {
    anuncios: { ...padraoFiltros('anuncios'), ...(salvos.anuncios || {}), texto: '', veiculo: '' },
    leiloes: { ...padraoFiltros('leiloes'), ...(salvos.leiloes || {}), texto: '', veiculo: '' },
  };
  const F = () => filtrosPorModo[estado.modo];

  function salvarFiltros() {
    const limpar = ({ texto, veiculo, ...resto }) => resto;
    gravar(CHAVE_FILTROS, { anuncios: limpar(filtrosPorModo.anuncios), leiloes: limpar(filtrosPorModo.leiloes) });
  }

  // "grupo" é um filtro avançado: UF nos anúncios, leiloeiro nos leilões.
  const grupoDe = (l) => (estado.modo === 'anuncios' ? l.uf || '' : l.fonte);

  // Marca e versão de cada item, nos dois tipos (anúncio e lote).
  function marcaDe(l) {
    if (l._marca === undefined) {
      l._marca = l.marca || veiculoPorId(l.veiculo)?.marca
        || capitalizar(((l.descricao || '').replace(/^I\//, '').split(/[\/\s,]+/)[0] || '').toUpperCase());
    }
    return l._marca;
  }
  function versaoDe(l) {
    if (l._versao === undefined) {
      const marca = marcaDe(l);
      let t = l.fonte === 'mobiauto' ? (l.titulo || tituloAnuncio(l)) : (l.fixado ? l.descricao : quebrarDescricao(l.descricao).titulo);
      if (marca && semAcento(t).startsWith(semAcento(marca) + ' ')) t = t.slice(marca.length + 1);
      if (/^(mmc|gm|vw)\s/i.test(t)) t = t.replace(/^\S+\s/, '');
      l._versao = t.trim();
    }
    return l._versao;
  }
  // Modelo de verdade de cada item ("S 1000 RR", "325i", "Ranger"), separado do agrupamento da lista.
  function modeloDe(l) {
    if (l._modelo === undefined) {
      let m = '';
      if (l.fonte === 'mobiauto') {
        m = (l.modelo || '').replace(/\s+cabine\s+(simples|dupla|estendida)$/i, '');
      } else {
        const marca = semAcento(marcaDe(l));
        const palavras = (l.fixado ? l.descricao : (l.descricao || '').split(',')[0]).replace(/^I\//, '').split(/[\/\s]+/).filter(Boolean);
        if (palavras.length && semAcento(palavras[0]) === marca) palavras.shift();
        if (palavras.length && /^(gm|vw|mmc)$/i.test(palavras[0])) palavras.shift();
        const p = palavras[0] || '';
        m = /^\d+[A-Z]+$/i.test(p) ? p.replace(/[A-Z]+$/i, (x) => x.toLowerCase()) : capitalizar(p.toUpperCase());
      }
      l._modelo = m.trim();
    }
    return l._modelo;
  }
  const chaveModelo = (l) => semAcento(modeloDe(l));

  const nomeModelo = (v) => {
    if (!v) return '';
    const m = v.marca || '';
    return m && v.nome.startsWith(m + ' ') ? v.nome.slice(m.length + 1) : v.nome;
  };

  function aplicar(lista, ignorar = '') {
    const f = F();
    const ig = [].concat(ignorar);
    const q = semAcento(f.texto);
    return lista.filter((l) => {
      if (!f.parecidos && l.exato === false) return false;
      if (!ig.includes('grupo') && f.grupo && grupoDe(l) !== f.grupo) return false;
      if (!ig.includes('marca') && f.marca && marcaDe(l) !== f.marca) return false;
      if (f.veiculo && l.veiculo !== f.veiculo) return false;
      if (!ig.includes('modelo') && f.modelo && chaveModelo(l) !== f.modelo) return false;
      if (!ig.includes('versao') && f.versao && versaoDe(l) !== f.versao) return false;
      if (!ig.includes('km') && f.km && estado.modo === 'anuncios' && !(kmConfiavel(l) && l.km <= Number(f.km))) return false;
      if (!ig.includes('tipo') && f.tipo && veiculoPorId(l.veiculo)?.tipo !== f.tipo) return false;
      if (q) {
        const alvo = semAcento([l.titulo, l.descricao, l.condicao, l.lote, l.loja, l.cidade, l.uf, l.cambio,
          veiculoPorId(l.veiculo)?.nome, NOMES_FONTE[l.fonte]].filter(Boolean).join(' '));
        if (!q.split(/\s+/).every((p) => alvo.includes(p))) return false;
      }
      return true;
    });
  }

  function ordenar(lista) {
    const f = F();
    const v = (l) => (l.valor == null ? NaN : l.valor);
    const historico = estado.aba[estado.modo] === 'historico';
    const porData = (a, b) => `${a.data || '9999'}${a.hora || ''}`.localeCompare(`${b.data || '9999'}${b.hora || ''}`);
    const porNovos = (a, b) => String(b.primeiraVez || '').localeCompare(String(a.primeiraVez || '')) || (a.ano || 0) - (b.ano || 0);
    const fn = {
      data: historico ? (a, b) => String(b.saiuEm || '').localeCompare(String(a.saiuEm || '')) : porData,
      novos: historico ? (a, b) => String(b.saiuEm || '').localeCompare(String(a.saiuEm || '')) : porNovos,
      menor: (a, b) => (isNaN(v(a)) ? 1 : isNaN(v(b)) ? -1 : v(a) - v(b)),
      maior: (a, b) => (isNaN(v(a)) ? 1 : isNaN(v(b)) ? -1 : v(b) - v(a)),
      ano: (a, b) => (a.ano || 9999) - (b.ano || 9999),
      km: (a, b) => kmValido(a) - kmValido(b),
    }[f.ordem] || porNovos;
    return [...lista].sort(fn);
  }
  // km 0 ou 1 costuma ser "não informado"; menos de 1.000 km num carro com mais de um ano costuma ser erro de digitação.
  const kmConfiavel = (l) => l.km > 10 && (l.km >= 1000 || (l.ano && l.ano >= new Date().getFullYear() - 1));
  const kmValido = (l) => (kmConfiavel(l) ? l.km : Infinity);

  function opcoes(sel, todos, pares, atual, manter = true) {
    if (manter && atual && !pares.some(([k]) => k === atual)) pares = [...pares, [atual, atual, 0]];
    sel.innerHTML = `<option value="">${esc(todos)}</option>` +
      pares.map(([k, nome, n]) => `<option value="${esc(k)}">${esc(nome)} (${n})</option>`).join('');
    sel.value = pares.some(([k]) => k === atual) ? atual : '';
    return sel.value;
  }
  const contarPor = (lista, chave) => {
    const m = new Map();
    lista.forEach((l) => { const k = chave(l); if (k) m.set(k, (m.get(k) || 0) + 1); });
    return m;
  };

  function preencherSelects() {
    const f = F();
    const m = MODOS[estado.modo];
    const d = dadosModo();
    const base = estado.aba[estado.modo] === 'ativos' ? d.ativos : d.passados;

    // Marca → Modelo → Versão, cada um com a contagem do que sobra com os outros filtros.
    const porMarca = aplicar(base, ['marca', 'modelo', 'versao']);
    const marcas = [...contarPor(porMarca, marcaDe)].sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => [k, k, n]);
    f.marca = opcoes($('#f-marca'), `Todas as marcas (${porMarca.length})`, marcas, f.marca);

    const porModelo = aplicar(base, ['modelo', 'versao']);
    const nomes = new Map();
    porModelo.forEach((l) => { const k = chaveModelo(l); if (k && !nomes.has(k)) nomes.set(k, modeloDe(l)); });
    const modelos = [...contarPor(porModelo, chaveModelo)]
      .map(([k, n]) => [k, nomes.get(k), n])
      .sort((a, b) => a[1].localeCompare(b[1], 'pt-BR', { numeric: true }));
    f.modelo = opcoes($('#f-modelo'), `Todos os modelos (${porModelo.length})`, modelos, f.modelo, false);
    const fl = $('#f-lista');
    const vl = f.veiculo && veiculoPorId(f.veiculo);
    fl.hidden = !vl;
    fl.textContent = vl ? `Da sua lista: ${vl.nome} ✕` : '';

    const porVersao = aplicar(base, 'versao');
    const versoes = [...contarPor(porVersao, versaoDe)].sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => [k, k, n]);
    f.versao = opcoes($('#f-versao'), `Todas as versões (${porVersao.length})`, versoes, f.versao);

    // Quilometragem (só nos anúncios; lote de leilão não informa km)
    const comKm = estado.modo === 'anuncios';
    $('#filtro-km').hidden = !comKm;
    $('.filtros-principais').classList.toggle('sem-km', !comKm);
    if (comKm) {
      const porKm = aplicar(base, 'km');
      const faixas = [20000, 50000, 80000, 100000, 150000, 200000]
        .map((n) => [String(n), `Até ${numero.format(n)} km`, porKm.filter((l) => kmConfiavel(l) && l.km <= n).length]);
      f.km = opcoes($('#f-km'), `Qualquer km (${porKm.length})`, faixas, f.km, false);
    } else {
      f.km = '';
    }

    $('#rotulo-grupo').textContent = m.filtro1;
    const porGrupo = aplicar(base, 'grupo');
    const nGrupo = contarPor(porGrupo, grupoDe);
    const grupos = estado.modo === 'anuncios'
      ? [...nGrupo].sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => [k, k, n])
      : ['freitas', 'copart', 'sodre'].map((k) => [k, NOMES_FONTE[k], nGrupo.get(k) || 0]);
    f.grupo = opcoes($('#f-grupo'), `${m.todos1} (${porGrupo.length})`, grupos, f.grupo);

    $('#f-ordem').innerHTML = m.ordens.map(([k, nome]) => `<option value="${k}">${nome}</option>`).join('');
    if (!m.ordens.some(([k]) => k === f.ordem)) f.ordem = m.ordens[0][0];
    $('#f-ordem').value = f.ordem;
    $('#f-tipo').value = f.tipo;
    $('#f-parecidos').checked = f.parecidos;
    $('#f-texto').value = f.texto;
    const avancados = [f.grupo, f.tipo].filter(Boolean).length;
    $('#n-avancados').textContent = avancados ? ` · ${avancados}` : '';
  }


  // ---------------------------------------------------------------- fotos

  const fotosDe = (l) => (l.imagens?.length ? l.imagens : l.imagem ? [l.imagem] : []);
  // Mobiauto entrega a mesma foto em vários tamanhos; na galeria usa a maior.
  const fotoGrande = (u) => u.replace(/,w_\d+$/, ',w_1280');

  function deslizar(el, aoMudar) {
    let x0 = null; let y0 = null;
    el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0;
      const dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) aoMudar(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  const gal = { fotos: [], i: 0 };
  function abrirGaleria(fotos, i, titulo, url) {
    gal.fotos = fotos; gal.i = i;
    $('#gal-titulo').textContent = titulo;
    const link = $('#gal-link');
    link.href = url || '#';
    link.hidden = !url;
    $('#gal-mini').innerHTML = fotos.map((f, n) =>
      `<button type="button" data-n="${n}" aria-label="Foto ${n + 1}"><img loading="lazy" referrerpolicy="no-referrer" src="${esc(f)}" alt=""></button>`).join('');
    $('#galeria').hidden = false;
    document.body.classList.add('travado');
    mostrarGaleria(i);
  }
  function mostrarGaleria(n) {
    const total = gal.fotos.length;
    gal.i = (n + total) % total;
    $('#gal-img').src = fotoGrande(gal.fotos[gal.i]);
    $('#gal-cont').textContent = `${gal.i + 1} de ${total}`;
    $$('#gal-mini button').forEach((b, k) => b.classList.toggle('atual', k === gal.i));
    $(`#gal-mini button[data-n="${gal.i}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
    if (total > 1) new Image().src = fotoGrande(gal.fotos[(gal.i + 1) % total]);
    $('#gal-ant').hidden = $('#gal-prox').hidden = total < 2;
  }
  function fecharGaleria() {
    $('#galeria').hidden = true;
    $('#gal-img').removeAttribute('src');
    document.body.classList.remove('travado');
  }
  $('#gal-ant').addEventListener('click', () => mostrarGaleria(gal.i - 1));
  $('#gal-prox').addEventListener('click', () => mostrarGaleria(gal.i + 1));
  $('#gal-fechar').addEventListener('click', fecharGaleria);
  $('#gal-mini').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) mostrarGaleria(+b.dataset.n); });
  $('#galeria').addEventListener('click', (e) => { if (e.target.id === 'galeria' || e.target.classList.contains('gal-palco')) fecharGaleria(); });
  deslizar($('.gal-palco'), (dir) => mostrarGaleria(gal.i + dir));
  document.addEventListener('keydown', (e) => {
    if ($('#galeria').hidden) return;
    if (e.key === 'Escape') { fecharGaleria(); e.stopImmediatePropagation(); }
    if (e.key === 'ArrowLeft') mostrarGaleria(gal.i - 1);
    if (e.key === 'ArrowRight') mostrarGaleria(gal.i + 1);
  });

  // ---------------------------------------------------------------- cards

  // Dados de exibição comuns ao card e à ficha.
  function resumo(l) {
    const anuncio = l.fonte === 'mobiauto';
    const v = veiculoPorId(l.veiculo);
    if (anuncio) {
      return {
        anuncio, v,
        titulo: l.titulo || tituloAnuncio(l),
        km: l.km > 10 ? `${numero.format(l.km)} km${kmConfiavel(l) ? '' : ' (?)'}` : 'Km não informado',
        local: [l.cidade, l.uf].filter(Boolean).join('/'),
      };
    }
    const q = l.fixado ? { titulo: l.descricao, detalhes: [], placa: '' } : quebrarDescricao(l.descricao);
    return {
      anuncio, v,
      titulo: q.titulo,
      combustivel: q.detalhes.length > 1 ? q.detalhes[0] : '',
      cor: q.detalhes.at(-1) || '',
      placa: q.placa,
    };
  }
  const diasDesde = (iso) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86400e3));
  const textoDias = (n) => (n === 0 ? 'Entrou hoje no radar' : `${n} ${n === 1 ? 'dia' : 'dias'} no radar`);
  function variacao(l) {
    const hv = l.historicoValor || [];
    return hv.length > 1 ? hv.at(-1).valor - hv[0].valor : 0;
  }
  function seloEstado(l, historico) {
    const v = veiculoPorId(l.veiculo);
    const destaque = v?.destaque && new RegExp(v.destaque, 'i').test(semAcento(l.descricao).toUpperCase());
    if (l.exato === false) return ['Fora do ano', '', `Modelo certo (${v?.nome || ''}), mas o ano está fora da faixa da sua lista`];
    if (l.fixado) return ['Fixado', '', ''];
    if (destaque) return [v.destaqueNome || 'Destaque', 'novo', ''];
    if (!historico && l._novo) return ['Novo', 'novo', ''];
    return ['', '', ''];
  }

  function criarCard(l, { historico = false } = {}) {
    const no = $('#tpl-card').content.firstElementChild.cloneNode(true);
    const r = resumo(l);
    no.dataset.id = l.id;
    if (l.exato === false) no.classList.add('parecido');

    const foto = $('.card-foto', no);
    const img = $('img', foto);
    const fotos = fotosDe(l);
    if (fotos.length) {
      img.src = fotos[0];
      img.alt = r.titulo;
      img.addEventListener('load', () => img.classList.add('carregou'));
      img.addEventListener('error', () => { img.classList.add('falhou'); foto.classList.add('sem-foto'); });
      $('.foto-cont', foto).textContent = fotos.length > 1 ? `${fotos.length} fotos` : '';
    } else {
      img.remove();
      foto.classList.add('sem-foto');
    }

    const sf = $('.selo-fonte', foto);
    sf.textContent = r.anuncio ? (r.local || l.uf || 'Mobiauto') : (NOMES_FONTE[l.fonte] || l.fonte);
    sf.style.setProperty('--c', COR_FONTE[l.fonte] || '#fff');
    sf.title = NOMES_FONTE[l.fonte] || '';

    const [selo, classe, dica] = seloEstado(l, historico);
    const se = $('.selo-estado', foto);
    se.textContent = selo;
    if (classe) se.classList.add(classe);
    if (dica) se.title = dica;

    $('.card-titulo', no).textContent = r.titulo;
    $('.card-desc', no).textContent = r.anuncio
      ? [l.ano, r.km, l.cambio].filter(Boolean).join(' · ')
      : [l.ano, r.cor, r.combustivel].filter(Boolean).join(' · ');

    const valor = $('.card-valor', no);
    $('strong', valor).textContent = l.valor != null ? reais.format(l.valor) : (r.anuncio ? 'Preço não informado' : 'Sem lance');
    $('span', valor).textContent = l.valorRotulo || (l.valor == null && r.anuncio ? 'consulte a loja' : '');
    if (/super|bom/i.test(l.valorRotulo || '')) $('span', valor).classList.add('bom-preco');

    $('.card-cond', no).textContent = r.anuncio ? (l.loja || '') : (l.condicao || '');
    $('.card-lote', no).textContent = r.anuncio
      ? ([l.combustivel, l.carroceria, l.portas && `${l.portas} portas`].filter(Boolean).join(' · ') || '\u00a0')
      : [l.lote && `Lote ${l.lote}`, r.placa && `placa final ${r.placa}`].filter(Boolean).join(' · ') || ' ';

    const dataEl = $('.card-data', no);
    if (historico) {
      dataEl.textContent = !r.anuncio && l.data ? `Leilão ${dataBR(l.data, true)}` : `Saiu ${haQuanto(l.saiuEm)}`;
    } else if (r.anuncio) {
      dataEl.textContent = l.primeiraVez ? textoDias(diasDesde(l.primeiraVez)) : '';
    } else if (l.data) {
      const hoje = l.data === hojeISO();
      dataEl.innerHTML = `${hoje ? '<b>Hoje</b>' : `Leilão <b>${esc(dataBR(l.data))}</b>`}${l.hora ? ` · ${esc(l.hora)}` : ''}`;
    } else {
      dataEl.textContent = 'Data a confirmar';
    }

    const extra = $('.card-extra', no);
    const dif = variacao(l);
    if (l.fixado === 'local') {
      const b = document.createElement('button');
      b.className = 'remover'; b.type = 'button'; b.textContent = 'Remover';
      b.addEventListener('click', (e) => { e.stopPropagation(); removerFixado(l.url); });
      extra.append(b);
    } else if (dif < 0) {
      extra.textContent = `↘ Baixou ${reais.format(-dif)}`;
      extra.classList.add('baixou');
    } else if (dif > 0) {
      extra.textContent = `↗ Subiu ${reais.format(dif)}`;
      extra.classList.add('subiu');
    } else if (!historico && /aberto/i.test(l.status || '')) {
      extra.textContent = 'Aberto';
      extra.classList.add('aberto');
    }

    const fav = $('.fav', no);
    const marcar = () => { fav.classList.toggle('ligado', !!estado.favs[l.id]); fav.setAttribute('aria-pressed', !!estado.favs[l.id]); };
    marcar();
    fav.addEventListener('click', (e) => {
      e.stopPropagation();
      alternarFavorito(l);
      marcar();
    });

    no.addEventListener('click', () => abrirFicha(l, { historico }));
    no.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === no) abrirFicha(l, { historico }); });
    return no;
  }

  function alternarFavorito(l) {
    if (estado.favs[l.id]) delete estado.favs[l.id];
    else estado.favs[l.id] = { ...l, favoritadoEm: new Date().toISOString() };
    gravar(CHAVE_FAV, estado.favs);
    atualizarContFav();
    if (rotaAtual() === 'favoritos') renderFavoritos();
  }

  // ---------------------------------------------------------------- ficha (detalhe)

  const ficha = { item: null, fotos: [], i: 0 };
  const dataHora = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');

  function abrirFicha(l, { historico = false } = {}) {
    const r = resumo(l);
    const v = r.v;
    ficha.item = l;
    ficha.fotos = fotosDe(l);

    $('#fi-titulo').textContent = r.titulo;
    $('#fi-preco').textContent = l.valor != null ? reais.format(l.valor) : (r.anuncio ? 'Preço não informado' : 'Sem lance');
    $('#fi-rotulo').textContent = l.valorRotulo || (l.valor == null && r.anuncio ? 'o anunciante não colocou o preço; consulte a loja' : (!r.anuncio && l.valor != null ? 'lance atual' : ''));
    const dif = variacao(l);
    const fiVar = $('#fi-var');
    fiVar.textContent = dif < 0 ? `↘ Baixou ${reais.format(-dif)}` : dif > 0 ? `↗ Subiu ${reais.format(dif)}` : '';
    fiVar.className = dif < 0 ? 'baixou' : dif > 0 ? 'subiu' : '';

    const linhas = r.anuncio ? [
      ['Marca', l.marca],
      ['Modelo', l.modelo],
      ['Versão', l.versao],
      ['Ano modelo', l.ano],
      ['Ano de fabricação', l.anoFab],
      ['Quilometragem', r.km],
      ['Câmbio', l.cambio],
      ['Combustível', l.combustivel],
      ['Carroceria', l.carroceria],
      ['Portas', l.portas],
      ['Avaliação do preço', l.valorRotulo],
      ['Loja', l.loja],
      ['Cidade', r.local],
      ['Site', NOMES_FONTE[l.fonte]],
    ] : [
      ['Leiloeiro', NOMES_FONTE[l.fonte]],
      ['Leilão', l.data ? `${dataBR(l.data, true)}${l.hora ? ` às ${l.hora}` : ''}` : 'A confirmar'],
      ['Lote', l.lote],
      ['Situação', l.status ? capitalizar(l.status.split(' ')[0]) + l.status.slice(l.status.indexOf(' ')).toLowerCase() : ''],
      ['Comitente e condição', l.condicao],
      ['Descrição no leilão', l.fixado ? '' : l.descricao],
      ['Ano', l.ano],
      ['Combustível', r.combustivel],
      ['Cor', r.cor],
      ['Final da placa', r.placa],
    ];
    linhas.push(
      ['Modelo da lista', v ? `${v.nome}${l.exato === false ? ' · ano fora da faixa' : ''}` : ''],
      ['Visto pela primeira vez', dataHora(l.primeiraVez)],
      [historico ? 'Saiu do ar' : 'Visto pela última vez', dataHora(historico ? l.saiuEm : l.atualizadoEm)],
    );
    $('#fi-tabela').innerHTML = linhas
      .filter(([, val]) => val !== '' && val != null)
      .map(([k, val]) => `<tr><th>${esc(k)}</th><td>${esc(val)}</td></tr>`).join('');

    const hv = [...(l.historicoValor || [])].reverse();
    $('#fi-hist-bloco').hidden = !hv.length;
    $('#fi-hist').innerHTML = hv.map((h, k) => {
      const ant = hv[k + 1];
      const d = ant ? h.valor - ant.valor : 0;
      const marca = d < 0 ? `<em class="baixou">↘ ${reais.format(-d)}</em>` : d > 0 ? `<em class="subiu">↗ ${reais.format(d)}</em>` : '';
      return `<li><span>${esc(dataBR(h.em, true))}</span><b>${esc(reais.format(h.valor))}</b>${marca}</li>`;
    }).join('');

    const link = $('#fi-link');
    link.href = l.url;
    link.textContent = `Ver ${r.anuncio ? 'anúncio' : 'lote'} na ${NOMES_FONTE[l.fonte] || 'origem'} ↗`;
    marcarFavFicha();

    $('#fi-minis').innerHTML = ficha.fotos.map((f, n) =>
      `<button type="button" data-n="${n}" aria-label="Foto ${n + 1}"><img loading="lazy" referrerpolicy="no-referrer" src="${esc(f)}" alt=""></button>`).join('');
    $('#fi-foto').classList.toggle('sem-foto', !ficha.fotos.length);
    $('#fi-ant').hidden = $('#fi-prox').hidden = ficha.fotos.length < 2;
    mostrarFotoFicha(0);

    $('#ficha').hidden = false;
    $('#ficha .ficha').scrollTop = 0;
    document.body.classList.add('travado');
    $('#fi-fechar').focus({ preventScroll: true });
  }

  function mostrarFotoFicha(n) {
    const total = ficha.fotos.length;
    const img = $('#fi-img');
    if (!total) { img.removeAttribute('src'); $('#fi-cont').textContent = ''; return; }
    ficha.i = (n + total) % total;
    img.src = fotoGrande(ficha.fotos[ficha.i]);
    $('#fi-cont').textContent = `${ficha.i + 1}/${total}`;
    $$('#fi-minis button').forEach((b, k) => b.classList.toggle('atual', k === ficha.i));
    if (total > 1) new Image().src = fotoGrande(ficha.fotos[(ficha.i + 1) % total]);
  }
  function marcarFavFicha() {
    const ligado = !!(ficha.item && estado.favs[ficha.item.id]);
    const b = $('#fi-fav');
    b.classList.toggle('ligado', ligado);
    b.lastChild.textContent = ligado ? ' Favorito' : ' Favoritar';
  }
  function fecharFicha() {
    $('#ficha').hidden = true;
    $('#fi-img').removeAttribute('src');
    document.body.classList.remove('travado');
    // a estrela dos cards na tela acompanha o que mudou na ficha
    $$('.card[data-id]').forEach((c) => $('.fav', c).classList.toggle('ligado', !!estado.favs[c.dataset.id]));
  }

  $('#fi-fechar').addEventListener('click', fecharFicha);
  $('#ficha').addEventListener('click', (e) => { if (e.target.id === 'ficha') fecharFicha(); });
  $('#fi-ant').addEventListener('click', () => mostrarFotoFicha(ficha.i - 1));
  $('#fi-prox').addEventListener('click', () => mostrarFotoFicha(ficha.i + 1));
  $('#fi-minis').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) mostrarFotoFicha(+b.dataset.n); });
  $('#fi-img').addEventListener('click', () => {
    if (ficha.fotos.length) abrirGaleria(ficha.fotos, ficha.i, $('#fi-titulo').textContent, ficha.item?.url);
  });
  $('#fi-fav').addEventListener('click', () => { if (ficha.item) { alternarFavorito(ficha.item); marcarFavFicha(); } });
  deslizar($('#fi-foto'), (dir) => mostrarFotoFicha(ficha.i + dir));
  document.addEventListener('keydown', (e) => {
    if ($('#ficha').hidden || !$('#galeria').hidden) return;
    if (e.key === 'Escape') fecharFicha();
    if (e.key === 'ArrowLeft') mostrarFotoFicha(ficha.i - 1);
    if (e.key === 'ArrowRight') mostrarFotoFicha(ficha.i + 1);
  });

  // ---------------------------------------------------------------- cartões dos modelos

  const ICONE_CARRO = '<svg viewBox="0 0 24 24"><path d="M5 17h14M6 17l1.5-5.5A2 2 0 0 1 9.4 10h5.2a2 2 0 0 1 1.9 1.5L18 17M7 17v2M17 17v2M8.5 14h.01M15.5 14h.01"/></svg>';
  const ICONE_MOTO = '<svg viewBox="0 0 24 24"><circle cx="6" cy="16" r="3"/><circle cx="18" cy="16" r="3"/><path d="M6 16h4l3-6h3l2 6M13 10l-2-3H9M15 7h2"/></svg>';

  function linksModelo(v, modo) {
    if (modo === 'anuncios') {
      const links = [];
      const cam = (v.mobiauto || [])[0];
      if (cam) {
        const [tipo, ...resto] = cam.split('/');
        links.push(['mobiauto', `https://www.mobiauto.com.br/comprar/${tipo}/brasil/${resto.join('/')}`]);
      }
      for (const [k, info] of Object.entries(estado.cfg.classificados || {})) {
        if (info.busca) links.push([k, urlBusca(info.busca, v.busca)]);
      }
      return links;
    }
    return Object.entries(estado.cfg.leiloeiros || {}).map(([k, info]) => [k, urlBusca(info.busca, v.busca)]);
  }

  function htmlModelos(veiculos, modo) {
    const d = estado.dados[modo];
    const [um, varios] = MODOS[modo].unidade;
    return veiculos.map((v) => {
      const exatos = d.ativos.filter((l) => l.veiculo === v.id && l.exato !== false).length;
      const parec = d.ativos.filter((l) => l.veiculo === v.id && l.exato === false).length;
      const faixa = v.anoMin || v.anoMax ? `${v.anoMin || '…'}–${v.anoMax || 'hoje'}` : 'qualquer ano';
      const links = linksModelo(v, modo).map(([k, url]) =>
        `<a class="botao" target="_blank" rel="noopener" href="${esc(url)}"><i class="ponto" style="background:${COR_FONTE[k] || '#fff'}"></i>${esc(NOME_CURTO[k] || NOMES_FONTE[k] || k)} ↗</a>`).join('');
      const fotosHtml = `<div class="veiculo-capa sem-foto" data-capa="${esc(v.id)}" data-modo="${modo}">
          <img referrerpolicy="no-referrer" alt="" hidden>
          <span class="capa-vazia">${v.tipo === 'moto' ? ICONE_MOTO : ICONE_CARRO}<em>Sem fotos ainda</em></span>
          <span class="capa-legenda"></span>
        </div>`;
      const precos = d.ativos.filter((l) => l.veiculo === v.id && l.valor != null);
      const base = precos.some((l) => l.exato !== false) ? precos.filter((l) => l.exato !== false) : precos;
      const vals = base.map((l) => l.valor).sort((a, b) => a - b);
      const preco = vals.length
        ? `<p class="veiculo-preco"><span>${modo === 'leiloes' ? 'Lances' : 'Preços'}</span><b>${vals.length > 1 ? `${esc(reais.format(vals[0]))} a ${esc(reais.format(vals.at(-1)))}` : esc(reais.format(vals[0]))}</b>${vals.length > 2 ? `<em>média ${esc(reais.format(vals.reduce((a, b) => a + b, 0) / vals.length))}</em>` : ''}</p>`
        : '';
      const num = exatos
        ? `<b>${exatos}</b>${exatos === 1 ? um : varios}`
        : parec ? `<b>0</b>+${parec} fora do ano` : '<b>0</b>nenhum agora';
      return `<article class="veiculo">
        ${fotosHtml}
        <div class="veiculo-topo">
          <span class="veiculo-ico">${v.tipo === 'moto' ? ICONE_MOTO : ICONE_CARRO}</span>
          <div>
            <h3>${esc(v.nome)}${v.sugestao ? '<span class="tag">sugestão</span>' : ''}</h3>
            <p class="sub">${esc(v.geracao || '')} · radar: ${esc(faixa)}</p>
          </div>
          <a class="veiculo-num" href="#${modo}" data-ver="${esc(v.id)}" data-modo="${modo}" title="Ver só este modelo">${num}</a>
        </div>
        ${preco}
        <div class="links">${links}</div>
      </article>`;
    }).join('');
  }

  // Capa do cartão do modelo: uma foto por vez, uma por anúncio, em ordem
  // (ano certo primeiro, depois do mais antigo para o mais novo e do mais barato para o mais caro).
  function montarCapa(capa) {
    // Só uma foto de capa por modelo (o anúncio do ano certo mais barato); os outros ficam na grade.
    const l = estado.dados[capa.dataset.modo].ativos
      .filter((x) => x.veiculo === capa.dataset.capa && fotosDe(x).length)
      .sort((a, b) => (b.exato !== false) - (a.exato !== false)
        || (a.valor ?? Infinity) - (b.valor ?? Infinity))[0];
    if (!l) return;
    const img = $('img', capa);
    const nome = l.titulo || quebrarDescricao(l.descricao).titulo;
    capa.classList.remove('sem-foto');
    img.hidden = false;
    img.addEventListener('load', () => img.classList.add('carregou'));
    img.src = fotosDe(l)[0];
    img.alt = nome;
    capa.title = nome;
    $('.capa-legenda', capa).innerHTML = `<b>${esc(l.valor != null ? reais.format(l.valor) : 'Preço não informado')}</b>${esc([l.ano, l.uf || NOMES_FONTE[l.fonte]].filter(Boolean).join(' · '))}`;
    img.addEventListener('click', () => abrirFicha(l));
  }

  function ligarModelos(cont) {
    $$('[data-capa]', cont).forEach(montarCapa);
    $$('[data-ver]', cont).forEach((a) => a.addEventListener('click', (ev) => {
      const modo = a.dataset.modo;
      const f = filtrosPorModo[modo];
      f.veiculo = a.dataset.ver; f.marca = ''; f.modelo = ''; f.versao = ''; f.grupo = ''; f.parecidos = true;
      estado.aba[modo] = 'ativos';
      salvarFiltros();
      if (rotaAtual() === modo) {
        ev.preventDefault();
        renderVitrine();
        $('#grade').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }));
  }

  // ---------------------------------------------------------------- vistas

  function renderVitrine() {
    const modo = estado.modo;
    const m = MODOS[modo];
    const f = F();
    const d = dadosModo();
    const abaAtual = estado.aba[modo];
    const historico = abaAtual === 'historico';

    $('#v-titulo').textContent = m.titulo;
    $('#v-sub').textContent = m.sub;
    $('#v-aviso').textContent = m.aviso;
    $('#v-secao').textContent = m.secao;
    $('#rotulo-ativos').textContent = m.abaAtivos;
    $('#v-fixar').hidden = modo !== 'leiloes';
    $('#f-texto').placeholder = modo === 'leiloes' ? 'Buscar modelo, placa final, cor ou texto' : 'Buscar versão, cidade, loja ou texto';

    const conta = (lista) => lista.filter((l) => f.parecidos || l.exato !== false).length;
    $('#n-ativos').textContent = numero.format(conta(d.ativos));
    $('#n-hist').textContent = numero.format(conta(d.passados));
    $$('.aba').forEach((a) => a.classList.toggle('ativa', a.dataset.aba === abaAtual));
    preencherSelects();

    const lista = ordenar(aplicar(historico ? d.passados : d.ativos));
    $('#grade').replaceChildren(...lista.map((l) => criarCard(l, { historico })));
    $('#contagem').textContent = `${numero.format(lista.length)} ${lista.length === 1 ? m.unidade[0] : m.unidade[1]}`;

    const vazio = $('#vazio');
    vazio.hidden = lista.length > 0;
    if (!lista.length) {
      const base = historico ? d.passados : d.ativos;
      const parecidos = base.filter((l) => l.exato === false).length;
      if (d.info.semDados) {
        vazio.innerHTML = '<p><b>Ainda não há dados coletados.</b></p><p>Rode o workflow “Atualizar lotes e publicar” na aba Actions do GitHub.</p>';
      } else if (historico) {
        vazio.innerHTML = `<p>Nada no histórico com esses filtros ainda.</p><p>${esc(m.vazioHist)}</p>`;
      } else {
        vazio.innerHTML = `<p><b>Nada da sua lista com esses filtros agora.</b></p>
          <p>Para clássicos isso é normal: o radar continua procurando a cada atualização.</p>
          ${!f.parecidos && parecidos ? `<button class="botao" type="button" id="ver-parecidos">Ver ${parecidos} fora do ano</button>` : ''}`;
        $('#ver-parecidos')?.addEventListener('click', () => { f.parecidos = true; salvarFiltros(); renderVitrine(); });
      }
    }

    const info = d.info;
    $('#info-24h').innerHTML = info.atualizadoEm
      ? `Últimas 24 h: <span class="mais">+${info.entraram24h || 0} entraram</span> · <span class="menos">−${info.sairam24h || 0} saíram</span> · atualizado ${esc(haQuanto(info.atualizadoEm))}`
      : '';
  }

  function renderLista() {
    const cont = $('#lista-veiculos');
    cont.innerHTML = htmlModelos(estado.cfg.veiculos, 'anuncios');
    ligarModelos(cont);
    const cont2 = $('#lista-veiculos-leiloes');
    cont2.innerHTML = htmlModelos(estado.cfg.veiculos, 'leiloes');
    ligarModelos(cont2);

    const sel = $('#fixar-veiculo');
    if (!sel.options.length) {
      sel.innerHTML = '<option value="">— nenhum —</option>' + estado.cfg.veiculos.map((v) => `<option value="${esc(v.id)}">${esc(v.nome)}</option>`).join('');
    }
  }

  function renderFavoritos() {
    const todos = Object.values(estado.dados).flatMap((d) => [...d.ativos, ...d.passados]);
    const atuais = new Map(todos.map((l) => [l.id, l]));
    const ativosIds = new Set(Object.values(estado.dados).flatMap((d) => d.ativos.map((l) => l.id)));
    const lista = Object.values(estado.favs)
      .map((f) => atuais.get(f.id) || f)
      .sort((a, b) => String(b.favoritadoEm || '').localeCompare(String(a.favoritadoEm || '')));
    $('#grade-fav').replaceChildren(...lista.map((l) => criarCard(l, { historico: !ativosIds.has(l.id) })));
    $('#vazio-fav').hidden = lista.length > 0;
  }

  function atualizarContFav() {
    const n = Object.keys(estado.favs).length;
    $('#cont-fav').textContent = n || '';
  }

  function renderStatus() {
    const el = $('#status-coleta');
    const a = estado.dados.anuncios.info;
    const l = estado.dados.leiloes.info;
    const quando = a.atualizadoEm || l.atualizadoEm;
    if (!quando) { el.textContent = 'Sem dados coletados ainda'; return; }
    const linhas = [`Atualizado <b>${esc(haQuanto(quando))}</b>`];
    const fm = a.fontes?.mobiauto;
    if (fm) linhas.push(fm.ok ? `${numero.format(fm.analisados)} anúncios lidos` : 'Mobiauto não respondeu');
    const ff = l.fontes?.freitas;
    if (ff) linhas.push(ff.ok ? `${numero.format(ff.analisados)} lotes lidos na Freitas` : 'Freitas não respondeu');
    el.innerHTML = linhas.join('<br>');
  }

  // ---------------------------------------------------------------- fixar lote

  function removerFixado(url) {
    estado.fixados = estado.fixados.filter((f) => f.url !== url);
    gravar(CHAVE_FIX, estado.fixados);
    montarLeiloes();
    renderTudo();
  }

  $('#form-fixar').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const dados = Object.fromEntries(new FormData(ev.target));
    if (!/^https?:\/\//i.test(dados.url)) return;
    if (dados.imagem && !/^https?:\/\//i.test(dados.imagem)) dados.imagem = '';
    dados.criadoEm = new Date().toISOString();
    estado.fixados = [...estado.fixados.filter((f) => f.url !== dados.url), dados];
    gravar(CHAVE_FIX, estado.fixados);
    montarLeiloes();
    ev.target.reset();
    let ok = $('.aviso-ok', ev.target);
    if (!ok) { ok = document.createElement('span'); ok.className = 'aviso-ok'; $('.form-acoes', ev.target).append(ok); }
    ok.textContent = 'Lote fixado. Ele aparece em Leilões.';
    setTimeout(() => ok.remove(), 4000);
    renderTudo();
  });

  // ---------------------------------------------------------------- eventos de filtro

  $$('.aba').forEach((a) => a.addEventListener('click', () => { estado.aba[estado.modo] = a.dataset.aba; renderVitrine(); }));
  $('#f-texto').addEventListener('input', (e) => { F().texto = e.target.value.trim(); renderVitrine(); });
  $('#f-grupo').addEventListener('change', (e) => { F().grupo = e.target.value; salvarFiltros(); renderVitrine(); });
  $('#f-tipo').addEventListener('change', (e) => { Object.assign(F(), { tipo: e.target.value, versao: '' }); salvarFiltros(); renderVitrine(); });
  $('#f-marca').addEventListener('change', (e) => { Object.assign(F(), { marca: e.target.value, modelo: '', versao: '' }); salvarFiltros(); renderVitrine(); });
  $('#f-modelo').addEventListener('change', (e) => { Object.assign(F(), { modelo: e.target.value, versao: '' }); salvarFiltros(); renderVitrine(); });
  $('#f-lista').addEventListener('click', () => { F().veiculo = ''; renderVitrine(); });
  $('#f-versao').addEventListener('change', (e) => { F().versao = e.target.value; salvarFiltros(); renderVitrine(); });
  $('#f-km').addEventListener('change', (e) => {
    const f = F();
    f.km = e.target.value;
    if (f.km) f.ordem = 'km'; // com limite de km, mostra primeiro os menos rodados
    salvarFiltros(); renderVitrine();
  });
  $('#f-limpar').addEventListener('click', () => {
    Object.assign(F(), { texto: '', marca: '', modelo: '', veiculo: '', versao: '', km: '', grupo: '', tipo: '' });
    salvarFiltros(); renderVitrine();
  });
  $('#bt-avancados').addEventListener('click', () => {
    const aberto = $('#avancados').hidden;
    $('#avancados').hidden = !aberto;
    $('#bt-avancados').setAttribute('aria-expanded', aberto);
  });
  $('#f-ordem').addEventListener('change', (e) => { F().ordem = e.target.value; salvarFiltros(); renderVitrine(); });
  $('#f-parecidos').addEventListener('change', (e) => { F().parecidos = e.target.checked; salvarFiltros(); renderVitrine(); });

  // ---------------------------------------------------------------- rotas

  const ROTAS = ['anuncios', 'leiloes', 'lista', 'favoritos'];
  const APELIDOS = { lotes: 'leiloes' }; // links antigos
  const rotaAtual = () => {
    const h = location.hash.slice(1);
    return ROTAS.includes(h) ? h : APELIDOS[h] || 'anuncios';
  };

  function irPara() {
    const r = rotaAtual();
    const vitrine = r === 'anuncios' || r === 'leiloes';
    $('#vista-vitrine').hidden = !vitrine;
    $('#vista-lista').hidden = r !== 'lista';
    $('#vista-favoritos').hidden = r !== 'favoritos';
    $$('[data-rota]').forEach((a) => a.classList.toggle('ativo', a.dataset.rota === r));
    if (vitrine) { estado.modo = r; renderVitrine(); }
    if (r === 'lista') renderLista();
    if (r === 'favoritos') renderFavoritos();
    window.scrollTo(0, 0);
  }

  function renderTudo() {
    renderStatus();
    atualizarContFav();
    irPara();
  }

  window.addEventListener('hashchange', irPara);
  carregar().then(renderTudo);
})();
