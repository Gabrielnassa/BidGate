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
      sub: 'Carros e motos da sua lista à venda em lojas e com particulares. Atualizado a cada 4 horas.',
      abaAtivos: 'Anunciados',
      filtro1: 'Estado',
      todos1: 'Todo o Brasil',
      aviso: 'A Mobiauto é lida automaticamente. OLX, Webmotors e Mercado Livre bloqueiam leitura automática: os botões de cada modelo abrem a busca pronta no site deles.',
      secao: 'Anúncios encontrados',
      unidade: ['anúncio', 'anúncios'],
      ordens: [['novos', 'Entraram por último'], ['menor', 'Menor preço'], ['maior', 'Maior preço'], ['ano', 'Mais antigos (ano)'], ['km', 'Menos rodados']],
      vazioHist: 'Quando um anúncio some (vendido ou retirado), ele vem para cá com o último preço visto.',
    },
    leiloes: {
      titulo: 'Leilões',
      sub: 'Lotes da sua lista na Freitas, Copart e Sodré Santoro. A Freitas é lida automaticamente a cada 4 horas.',
      abaAtivos: 'Ativos',
      filtro1: 'Leiloeiro',
      todos1: 'Todos os leiloeiros',
      aviso: 'Copart e Sodré Santoro bloqueiam leitura automática: os botões de cada modelo abrem a busca pronta no site deles, e você pode fixar um lote de lá em Minha lista.',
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

  const padraoFiltros = (modo) => ({ texto: '', grupo: '', tipo: '', veiculo: '', parecidos: true, ordem: MODOS[modo].ordens[0][0] });
  const salvos = ler(CHAVE_FILTROS, {});
  const filtrosPorModo = {
    anuncios: { ...padraoFiltros('anuncios'), ...(salvos.anuncios || {}), texto: '' },
    leiloes: { ...padraoFiltros('leiloes'), ...(salvos.leiloes || {}), texto: '' },
  };
  const F = () => filtrosPorModo[estado.modo];

  function salvarFiltros() {
    const limpar = ({ texto, ...resto }) => resto;
    gravar(CHAVE_FILTROS, { anuncios: limpar(filtrosPorModo.anuncios), leiloes: limpar(filtrosPorModo.leiloes) });
  }

  // "grupo" é o 1º filtro: UF nos anúncios, leiloeiro nos leilões.
  const grupoDe = (l) => (estado.modo === 'anuncios' ? l.uf || '' : l.fonte);

  function aplicar(lista, ignorar = '') {
    const f = F();
    const q = semAcento(f.texto);
    return lista.filter((l) => {
      if (!f.parecidos && l.exato === false) return false;
      if (ignorar !== 'grupo' && f.grupo && grupoDe(l) !== f.grupo) return false;
      if (ignorar !== 'veiculo' && f.veiculo && l.veiculo !== f.veiculo) return false;
      if (ignorar !== 'tipo' && f.tipo && veiculoPorId(l.veiculo)?.tipo !== f.tipo) return false;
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
  // km 0 ou 1 costuma significar "não informado"
  const kmValido = (l) => (l.km > 10 ? l.km : Infinity);

  function preencherSelects() {
    const f = F();
    const m = MODOS[estado.modo];
    const d = dadosModo();
    const base = estado.aba[estado.modo] === 'ativos' ? d.ativos : d.passados;

    $('#rotulo-grupo').textContent = m.filtro1;
    const porGrupo = aplicar(base, 'grupo');
    let grupos;
    if (estado.modo === 'anuncios') {
      grupos = [...new Set(porGrupo.map((l) => l.uf).filter(Boolean))].sort().map((uf) => [uf, uf]);
    } else {
      grupos = ['freitas', 'copart', 'sodre'].map((k) => [k, NOMES_FONTE[k]]);
    }
    if (f.grupo && !grupos.some(([k]) => k === f.grupo)) grupos.push([f.grupo, f.grupo]);
    const sGrupo = $('#f-grupo');
    sGrupo.innerHTML = `<option value="">${m.todos1} (${porGrupo.length})</option>` +
      grupos.map(([k, nome]) => `<option value="${esc(k)}">${esc(nome)} (${porGrupo.filter((l) => grupoDe(l) === k).length})</option>`).join('');
    sGrupo.value = f.grupo;

    const porVeic = aplicar(base, 'veiculo');
    const sVeic = $('#f-veiculo');
    const veics = estado.cfg.veiculos.filter((v) => !f.tipo || v.tipo === f.tipo);
    sVeic.innerHTML = `<option value="">Todos os veículos (${porVeic.length})</option>` +
      veics.map((v) => `<option value="${esc(v.id)}">${esc(v.nome)} (${porVeic.filter((l) => l.veiculo === v.id).length})</option>`).join('');
    if (f.veiculo && !veics.some((v) => v.id === f.veiculo)) f.veiculo = '';
    sVeic.value = f.veiculo;

    $('#f-ordem').innerHTML = m.ordens.map(([k, nome]) => `<option value="${k}">${nome}</option>`).join('');
    if (!m.ordens.some(([k]) => k === f.ordem)) f.ordem = m.ordens[0][0];
    $('#f-ordem').value = f.ordem;
    $('#f-tipo').value = f.tipo;
    $('#f-parecidos').checked = f.parecidos;
    $('#f-texto').value = f.texto;
  }

  // ---------------------------------------------------------------- fotos

  const fotosDe = (l) => (l.imagens?.length ? l.imagens : l.imagem ? [l.imagem] : []);
  // Mobiauto entrega a mesma foto em vários tamanhos; na galeria usa a maior.
  const fotoGrande = (u) => u.replace(/,w_\d+$/, ',w_1280');

  function montarCarrossel(foto, fotos, titulo, url) {
    const img = $('img', foto);
    const cont = $('.foto-cont', foto);
    if (!fotos.length) {
      img.remove();
      foto.classList.add('sem-foto');
      $$('.foto-seta', foto).forEach((b) => b.remove());
      return;
    }
    let i = 0;
    img.alt = titulo;
    img.addEventListener('load', () => { img.classList.add('carregou'); foto.classList.remove('sem-foto'); });
    img.addEventListener('error', () => { img.classList.add('falhou'); foto.classList.add('sem-foto'); });
    const mostrar = (n) => {
      i = (n + fotos.length) % fotos.length;
      img.classList.remove('carregou', 'falhou');
      img.src = fotos[i];
      cont.textContent = fotos.length > 1 ? `${i + 1}/${fotos.length}` : '';
      if (fotos.length > 1) new Image().src = fotos[(i + 1) % fotos.length];
    };
    mostrar(0);
    if (fotos.length < 2) $$('.foto-seta', foto).forEach((b) => b.remove());
    $('.foto-seta.ant', foto)?.addEventListener('click', (e) => { e.stopPropagation(); mostrar(i - 1); });
    $('.foto-seta.prox', foto)?.addEventListener('click', (e) => { e.stopPropagation(); mostrar(i + 1); });
    deslizar(foto, (dir) => mostrar(i + dir));
    img.addEventListener('click', () => abrirGaleria(fotos, i, titulo, url));
  }

  // Arrastar o dedo para o lado troca a foto.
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
    if (e.key === 'Escape') fecharGaleria();
    if (e.key === 'ArrowLeft') mostrarGaleria(gal.i - 1);
    if (e.key === 'ArrowRight') mostrarGaleria(gal.i + 1);
  });

  // ---------------------------------------------------------------- cards

  function criarCard(l, { historico = false } = {}) {
    const no = $('#tpl-card').content.firstElementChild.cloneNode(true);
    const v = veiculoPorId(l.veiculo);
    const anuncio = l.fonte === 'mobiauto';
    if (l.exato === false) no.classList.add('parecido');

    let titulo; let linhaDesc; let linhaCond; let linhaLote;
    if (anuncio) {
      titulo = l.titulo || tituloAnuncio(l);
      linhaDesc = [l.ano, l.km > 10 ? `${numero.format(l.km)} km` : 'Km não informado', l.cambio].filter(Boolean).join(' · ');
      linhaCond = [l.loja, l.cidade && `${l.cidade}/${l.uf}`].filter(Boolean).join(' · ');
      linhaLote = l.primeiraVez ? `No radar desde ${dataBR(l.primeiraVez)}` : '';
    } else {
      const q = l.fixado ? { titulo: l.descricao, detalhes: [], placa: '' } : quebrarDescricao(l.descricao);
      titulo = q.titulo;
      linhaDesc = [l.ano, ...q.detalhes].filter(Boolean).join(' · ') || (v?.nome ?? '');
      linhaCond = l.condicao || '';
      linhaLote = [l.lote && `Lote ${l.lote}`, q.placa && `placa final ${q.placa}`].filter(Boolean).join(' · ');
    }

    const foto = $('.card-foto', no);
    montarCarrossel(foto, fotosDe(l), titulo, l.url);

    const sf = $('.selo-fonte', foto);
    sf.textContent = anuncio && l.uf ? `${l.uf}` : (NOMES_FONTE[l.fonte] || l.fonte);
    sf.style.setProperty('--c', COR_FONTE[l.fonte] || '#fff');
    sf.title = NOMES_FONTE[l.fonte] || '';

    const se = $('.selo-estado', foto);
    const destaque = v?.destaque && new RegExp(v.destaque, 'i').test(semAcento(l.descricao).toUpperCase());
    if (l.exato === false) { se.textContent = 'Fora do ano'; se.title = `Modelo certo (${v?.nome || ''}), mas o ano está fora da faixa da sua lista`; }
    else if (l.fixado) se.textContent = 'Fixado';
    else if (destaque) { se.textContent = v.destaqueNome || 'Destaque'; se.classList.add('novo'); }
    else if (!historico && l._novo) { se.textContent = 'Novo'; se.classList.add('novo'); }

    const link = $('.card-link', no);
    link.textContent = titulo;
    link.href = l.url;
    $('.card-desc', no).textContent = linhaDesc;
    $('.card-cond', no).textContent = linhaCond;

    const valor = $('.card-valor', no);
    $('strong', valor).textContent = l.valor != null ? reais.format(l.valor) : (anuncio ? 'Preço a consultar' : 'Sem lance');
    $('span', valor).textContent = l.valorRotulo || '';
    if (/super|bom/i.test(l.valorRotulo || '')) $('span', valor).classList.add('bom-preco');

    $('.card-lote', no).textContent = linhaLote || ' ';

    const dataEl = $('.card-data', no);
    if (anuncio) {
      dataEl.textContent = historico ? `Saiu ${haQuanto(l.saiuEm)}` : (NOMES_FONTE[l.fonte] || '');
    } else if (historico) {
      dataEl.innerHTML = l.data ? `Leilão <b>${esc(dataBR(l.data, true))}</b>` : `Saiu ${esc(haQuanto(l.saiuEm))}`;
    } else if (l.data) {
      const hoje = l.data === hojeISO();
      dataEl.innerHTML = `${hoje ? '<b>Hoje</b>' : `Leilão <b>${esc(dataBR(l.data))}</b>`}${l.hora ? ` · ${esc(l.hora)}` : ''}`;
    } else {
      dataEl.textContent = 'Data a confirmar';
    }

    const extra = $('.card-extra', no);
    const hv = l.historicoValor || [];
    const dif = hv.length > 1 ? hv.at(-1).valor - hv[0].valor : 0;
    if (l.fixado === 'local') {
      const b = document.createElement('button');
      b.className = 'remover'; b.type = 'button'; b.textContent = 'Remover';
      b.addEventListener('click', () => removerFixado(l.url));
      extra.append(b);
    } else if (dif < 0) {
      extra.textContent = `↘ Baixou ${reais.format(-dif)}`;
      extra.classList.add('baixou');
      extra.title = 'Quanto o preço caiu desde que entrou no radar';
    } else if (dif > 0) {
      extra.textContent = `↗ +${reais.format(dif)}`;
      extra.classList.add('subiu');
      extra.title = anuncio ? 'Quanto o preço subiu desde que entrou no radar' : 'Quanto o lance subiu desde que o lote entrou no radar';
    } else if (!historico && /aberto/i.test(l.status || '')) {
      extra.textContent = 'Aberto';
      extra.classList.add('aberto');
    }

    const fav = $('.fav', no);
    const marcar = () => { fav.classList.toggle('ligado', !!estado.favs[l.id]); fav.setAttribute('aria-pressed', !!estado.favs[l.id]); };
    marcar();
    fav.addEventListener('click', () => {
      if (estado.favs[l.id]) delete estado.favs[l.id];
      else estado.favs[l.id] = { ...l, favoritadoEm: new Date().toISOString() };
      gravar(CHAVE_FAV, estado.favs);
      marcar();
      atualizarContFav();
      if (rotaAtual() === 'favoritos') renderFavoritos();
    });

    return no;
  }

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
          <button class="foto-seta ant" type="button" aria-label="Anúncio anterior" hidden>‹</button>
          <button class="foto-seta prox" type="button" aria-label="Próximo anúncio" hidden>›</button>
          <span class="foto-cont"></span>
          <span class="capa-legenda"></span>
        </div>`;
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
        <div class="links">${links}</div>
      </article>`;
    }).join('');
  }

  // Capa do cartão do modelo: uma foto por vez, uma por anúncio, em ordem
  // (ano certo primeiro, depois do mais antigo para o mais novo e do mais barato para o mais caro).
  function montarCapa(capa) {
    const lista = estado.dados[capa.dataset.modo].ativos
      .filter((l) => l.veiculo === capa.dataset.capa && fotosDe(l).length)
      .sort((a, b) => (b.exato !== false) - (a.exato !== false)
        || (a.ano || 9999) - (b.ano || 9999)
        || (a.valor ?? Infinity) - (b.valor ?? Infinity));
    if (!lista.length) return;
    const img = $('img', capa);
    const cont = $('.foto-cont', capa);
    const legenda = $('.capa-legenda', capa);
    const nome = (l) => l.titulo || quebrarDescricao(l.descricao).titulo;
    let i = 0;
    capa.classList.remove('sem-foto');
    img.hidden = false;
    img.addEventListener('load', () => img.classList.add('carregou'));
    const mostrar = (n) => {
      i = (n + lista.length) % lista.length;
      const l = lista[i];
      img.classList.remove('carregou');
      img.src = fotosDe(l)[0];
      img.alt = nome(l);
      cont.textContent = lista.length > 1 ? `${i + 1}/${lista.length}` : '';
      legenda.textContent = [l.ano, l.valor != null ? reais.format(l.valor) : '', l.uf || NOMES_FONTE[l.fonte]].filter(Boolean).join(' · ');
      capa.title = `${nome(l)} · ${fotosDe(l).length} fotos`;
      if (lista.length > 1) new Image().src = fotosDe(lista[(i + 1) % lista.length])[0];
    };
    mostrar(0);
    if (lista.length > 1) {
      $$('.foto-seta', capa).forEach((b) => { b.hidden = false; });
      $('.foto-seta.ant', capa).addEventListener('click', (e) => { e.stopPropagation(); mostrar(i - 1); });
      $('.foto-seta.prox', capa).addEventListener('click', (e) => { e.stopPropagation(); mostrar(i + 1); });
      deslizar(capa, (dir) => mostrar(i + dir));
    }
    img.addEventListener('click', () => { const l = lista[i]; abrirGaleria(fotosDe(l), 0, nome(l), l.url); });
  }

  function ligarModelos(cont) {
    $$('[data-capa]', cont).forEach(montarCapa);
    $$('[data-ver]', cont).forEach((a) => a.addEventListener('click', (ev) => {
      const modo = a.dataset.modo;
      const f = filtrosPorModo[modo];
      f.veiculo = a.dataset.ver; f.grupo = ''; f.parecidos = true;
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

    const topo = $('#modelos-topo');
    topo.innerHTML = htmlModelos(estado.cfg.veiculos.filter((v) => !f.tipo || v.tipo === f.tipo), modo);
    ligarModelos(topo);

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
  $('#f-tipo').addEventListener('change', (e) => { F().tipo = e.target.value; salvarFiltros(); renderVitrine(); });
  $('#f-veiculo').addEventListener('change', (e) => { F().veiculo = e.target.value; salvarFiltros(); renderVitrine(); });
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
