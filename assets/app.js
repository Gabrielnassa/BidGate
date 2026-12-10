/* Radar de leilões. Site estático: lê data/*.json gerados pelo GitHub Actions. */
(() => {
  'use strict';

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const CHAVE_FAV = 'radar:favoritos';
  const CHAVE_FIX = 'radar:fixados';
  const CHAVE_FILTROS = 'radar:filtros';

  const NOMES_FONTE = { freitas: 'Freitas', copart: 'Copart', sodre: 'Sodré Santoro' };
  const COR_FONTE = { freitas: 'var(--cor-freitas)', copart: 'var(--cor-copart)', sodre: 'var(--cor-sodre)' };

  const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

  const estado = {
    cfg: { leiloeiros: {}, veiculos: [] },
    ativos: [],
    historico: [],
    atualizadoEm: null,
    entraram24h: 0,
    sairam24h: 0,
    fontes: {},
    aba: 'ativos',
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

  // ---------------------------------------------------------------- utilidades de texto

  const SIGLAS_MINUSCULAS = new Set(['GOL', 'UNO', 'KA', 'UP', 'FOX', 'ONIX']);
  function capitalizar(palavra) {
    if (/\d/.test(palavra) || (palavra.length <= 3 && !SIGLAS_MINUSCULAS.has(palavra))) return palavra;
    return palavra.charAt(0) + palavra.slice(1).toLowerCase();
  }

  // "I/FORD RANGER XLT CD4 32, 12/13, PLACA: F__-___7, DIESEL, PRATA"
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
    const slug = termo.toLowerCase().trim().replace(/\s+/g, '_');
    return modelo.replace('{q}', encodeURIComponent(termo)).replace('{slug}', encodeURIComponent(slug));
  }
  const veiculoPorId = (id) => estado.cfg.veiculos.find((v) => v.id === id);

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

  async function carregar() {
    const [cfg, lotes, hist, manuais] = await Promise.all([
      json('config/watchlist.json', { leiloeiros: {}, veiculos: [] }),
      json('data/lotes.json', null),
      json('data/historico.json', { lotes: [] }),
      json('data/manuais.json', { lotes: [] }),
    ]);
    estado.cfg = cfg;
    estado.semDados = !lotes;
    const base = lotes || { lotes: [] };
    estado.atualizadoEm = base.atualizadoEm || null;
    estado.entraram24h = base.entraram24h || 0;
    estado.sairam24h = base.sairam24h || 0;
    estado.fontes = base.fontes || {};
    estado.coletados = base.lotes;
    estado.historico = hist.lotes || [];
    estado.manuais = (manuais.lotes || []).map((m) => prepararFixado(m, 'arquivo'));
    montarAtivos();
  }

  function montarAtivos() {
    const hoje = hojeISO();
    const fixados = [...estado.manuais, ...estado.fixados.map((f) => prepararFixado(f, 'local'))];
    const fixAtivos = fixados.filter((f) => !f.data || f.data >= hoje);
    const fixPassados = fixados.filter((f) => f.data && f.data < hoje).map((f) => ({ ...f, saiuEm: f.data }));
    estado.ativos = [...estado.coletados, ...fixAtivos];
    estado.passados = [...fixPassados, ...estado.historico];
  }

  // ---------------------------------------------------------------- filtros

  const filtros = { texto: '', fonte: '', tipo: '', veiculo: '', parecidos: true, ordem: 'data', ...ler(CHAVE_FILTROS, {}) };
  filtros.texto = '';

  function aplicar(lista, ignorar = '') {
    const q = filtros.texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    return lista.filter((l) => {
      if (!filtros.parecidos && l.exato === false) return false;
      if (ignorar !== 'fonte' && filtros.fonte && l.fonte !== filtros.fonte) return false;
      if (ignorar !== 'veiculo' && filtros.veiculo && l.veiculo !== filtros.veiculo) return false;
      if (ignorar !== 'tipo' && filtros.tipo && veiculoPorId(l.veiculo)?.tipo !== filtros.tipo) return false;
      if (q) {
        const alvo = `${l.descricao} ${l.condicao} ${l.lote} ${veiculoPorId(l.veiculo)?.nome || ''} ${NOMES_FONTE[l.fonte]}`
          .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
        if (!q.split(/\s+/).every((p) => alvo.includes(p))) return false;
      }
      return true;
    });
  }

  function ordenar(lista) {
    const v = (l) => (l.valor == null ? NaN : l.valor);
    const porData = (a, b) => `${a.data || '9999'}${a.hora || ''}`.localeCompare(`${b.data || '9999'}${b.hora || ''}`);
    const f = {
      data: estado.aba === 'historico' ? (a, b) => String(b.saiuEm || '').localeCompare(String(a.saiuEm || '')) : porData,
      novos: (a, b) => String(b.primeiraVez || '').localeCompare(String(a.primeiraVez || '')),
      menor: (a, b) => (isNaN(v(a)) ? 1 : isNaN(v(b)) ? -1 : v(a) - v(b)),
      maior: (a, b) => (isNaN(v(a)) ? 1 : isNaN(v(b)) ? -1 : v(b) - v(a)),
      ano: (a, b) => (a.ano || 9999) - (b.ano || 9999),
    }[filtros.ordem] || porData;
    return [...lista].sort(f);
  }

  function preencherSelects() {
    const base = estado.aba === 'ativos' ? estado.ativos : estado.passados;

    const porFonte = aplicar(base, 'fonte');
    const sFonte = $('#f-fonte');
    sFonte.innerHTML = `<option value="">Todos os leiloeiros (${porFonte.length})</option>` +
      Object.keys(NOMES_FONTE).map((k) => `<option value="${k}">${NOMES_FONTE[k]} (${porFonte.filter((l) => l.fonte === k).length})</option>`).join('');
    sFonte.value = filtros.fonte;

    const porVeic = aplicar(base, 'veiculo');
    const sVeic = $('#f-veiculo');
    const veics = estado.cfg.veiculos.filter((v) => !filtros.tipo || v.tipo === filtros.tipo);
    sVeic.innerHTML = `<option value="">Todos os veículos (${porVeic.length})</option>` +
      veics.map((v) => `<option value="${esc(v.id)}">${esc(v.nome)} (${porVeic.filter((l) => l.veiculo === v.id).length})</option>`).join('');
    if (filtros.veiculo && !veics.some((v) => v.id === filtros.veiculo)) filtros.veiculo = '';
    sVeic.value = filtros.veiculo;

    $('#f-tipo').value = filtros.tipo;
    $('#f-ordem').value = filtros.ordem;
    $('#f-parecidos').checked = filtros.parecidos;
  }

  // ---------------------------------------------------------------- cards

  function criarCard(l, { historico = false } = {}) {
    const no = $('#tpl-card').content.firstElementChild.cloneNode(true);
    const v = veiculoPorId(l.veiculo);
    const { titulo, detalhes, placa } = l.fixado ? { titulo: l.descricao, detalhes: [], placa: '' } : quebrarDescricao(l.descricao);

    if (l.exato === false) no.classList.add('parecido');

    const foto = $('.card-foto', no);
    foto.href = l.url;
    const img = $('img', foto);
    if (l.imagem) {
      img.src = l.imagem;
      img.alt = titulo;
      img.addEventListener('load', () => img.classList.add('carregou'));
      img.addEventListener('error', () => { img.classList.add('falhou'); foto.classList.add('sem-foto'); });
    } else {
      img.remove();
      foto.classList.add('sem-foto');
    }

    const sf = $('.selo-fonte', foto);
    sf.textContent = NOMES_FONTE[l.fonte] || l.fonte;
    sf.style.setProperty('--c', COR_FONTE[l.fonte] || '#fff');

    const se = $('.selo-estado', foto);
    const novo = !historico && l.primeiraVez && Date.now() - Date.parse(l.primeiraVez) < 48 * 3600e3 && !l.fixado;
    if (l.exato === false) { se.textContent = 'Fora do ano'; se.title = `Modelo certo (${v?.nome || ''}), mas o ano está fora da faixa da sua lista`; }
    else if (l.fixado) se.textContent = 'Fixado';
    else if (novo) { se.textContent = 'Novo'; se.classList.add('novo'); }

    $('.card-titulo', no).textContent = titulo;
    $('.card-desc', no).textContent = [l.ano, ...detalhes].filter(Boolean).join(' · ') || (v?.nome ?? '');
    $('.card-cond', no).textContent = l.condicao || '';

    const valor = $('.card-valor', no);
    $('strong', valor).textContent = l.valor != null ? reais.format(l.valor) : 'Sem lance';
    $('span', valor).textContent = l.valorRotulo || '';

    const partesLote = [];
    if (l.lote) partesLote.push(`Lote ${l.lote}`);
    if (placa) partesLote.push(`placa final ${placa}`);
    $('.card-lote', no).textContent = partesLote.join(' · ') || ' ';

    const dataEl = $('.card-data', no);
    if (historico) {
      dataEl.innerHTML = l.data ? `Leilão <b>${esc(dataBR(l.data, true))}</b>` : `Saiu ${esc(haQuanto(l.saiuEm))}`;
    } else if (l.data) {
      const hoje = l.data === hojeISO();
      dataEl.innerHTML = `${hoje ? '<b>Hoje</b>' : `Leilão <b>${esc(dataBR(l.data))}</b>`}${l.hora ? ` · ${esc(l.hora)}` : ''}`;
    } else {
      dataEl.textContent = 'Data a confirmar';
    }

    const extra = $('.card-extra', no);
    const hv = l.historicoValor || [];
    if (l.fixado === 'local') {
      const b = document.createElement('button');
      b.className = 'remover'; b.type = 'button'; b.textContent = 'Remover';
      b.addEventListener('click', () => removerFixado(l.url));
      extra.append(b);
    } else if (hv.length > 1 && hv.at(-1).valor > hv[0].valor) {
      extra.textContent = `↗ +${reais.format(hv.at(-1).valor - hv[0].valor)}`;
      extra.classList.add('subiu');
      extra.title = 'Quanto o lance subiu desde que o lote entrou no radar';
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

  // ---------------------------------------------------------------- vistas

  function renderLotes() {
    const conta = (lista) => lista.filter((l) => filtros.parecidos || l.exato !== false).length;
    $('#n-ativos').textContent = conta(estado.ativos);
    $('#n-hist').textContent = conta(estado.passados);
    $$('.aba').forEach((a) => a.classList.toggle('ativa', a.dataset.aba === estado.aba));
    preencherSelects();

    const historico = estado.aba === 'historico';
    const lista = ordenar(aplicar(historico ? estado.passados : estado.ativos));
    const grade = $('#grade');
    grade.replaceChildren(...lista.map((l) => criarCard(l, { historico })));
    $('#contagem').textContent = `${lista.length} ${lista.length === 1 ? 'lote' : 'lotes'}`;

    const vazio = $('#vazio');
    vazio.hidden = lista.length > 0;
    if (!lista.length) {
      const base = historico ? estado.passados : estado.ativos;
      const parecidos = base.filter((l) => l.exato === false).length;
      if (estado.semDados) {
        vazio.innerHTML = '<p><b>Ainda não há dados coletados.</b></p><p>Rode o workflow “Atualizar lotes” na aba Actions do GitHub, ou abra o site pelo link do GitHub Pages (abrir o arquivo direto do computador não carrega os dados).</p>';
      } else if (historico) {
        vazio.innerHTML = '<p>Nada no histórico com esses filtros ainda.</p><p>Quando um lote sai do leilão, ele vem para cá com o último lance visto.</p>';
      } else {
        vazio.innerHTML = `<p><b>Nenhum lote da sua lista com esses filtros agora.</b></p>
          <p>Para clássicos isso é normal: o radar continua procurando a cada atualização.</p>
          ${!filtros.parecidos && parecidos ? `<button class="botao" type="button" id="ver-parecidos">Ver ${parecidos} parecido${parecidos > 1 ? 's' : ''}</button> ` : ''}
          <a class="botao fantasma" href="#lista">Buscar na Copart e na Sodré</a>`;
        $('#ver-parecidos')?.addEventListener('click', () => { filtros.parecidos = true; salvarFiltros(); renderLotes(); });
      }
    }

    const topo = $('#modelos-topo');
    topo.innerHTML = htmlModelos(estado.cfg.veiculos.filter((v) => !filtros.tipo || v.tipo === filtros.tipo));
    ligarModelos(topo);

    const info = $('#info-24h');
    info.innerHTML = estado.atualizadoEm
      ? `Últimas 24 h: <span class="mais">+${estado.entraram24h} entraram</span> · <span class="menos">−${estado.sairam24h} saíram</span> · atualizado ${esc(haQuanto(estado.atualizadoEm))}`
      : '';
  }

  const ICONE_CARRO = '<svg viewBox="0 0 24 24"><path d="M5 17h14M6 17l1.5-5.5A2 2 0 0 1 9.4 10h5.2a2 2 0 0 1 1.9 1.5L18 17M7 17v2M17 17v2M8.5 14h.01M15.5 14h.01"/></svg>';
  const ICONE_MOTO = '<svg viewBox="0 0 24 24"><circle cx="6" cy="16" r="3"/><circle cx="18" cy="16" r="3"/><path d="M6 16h4l3-6h3l2 6M13 10l-2-3H9M15 7h2"/></svg>';

  function htmlModelos(veiculos) {
    const { leiloeiros } = estado.cfg;
    return veiculos.map((v) => {
      const exatos = estado.ativos.filter((l) => l.veiculo === v.id && l.exato !== false).length;
      const parec = estado.ativos.filter((l) => l.veiculo === v.id && l.exato === false).length;
      const faixa = v.anoMin || v.anoMax ? `${v.anoMin || '…'}–${v.anoMax || 'hoje'}` : 'qualquer ano';
      const links = Object.entries(leiloeiros).map(([k, info]) =>
        `<a class="botao" target="_blank" rel="noopener" href="${esc(urlBusca(info.busca, v.busca))}"><i class="ponto ${esc(k)}"></i>${esc(k === 'sodre' ? 'Sodré' : NOMES_FONTE[k] || info.nome)} ↗</a>`).join('');
      const num = exatos
        ? `<b>${exatos}</b>${exatos === 1 ? 'lote' : 'lotes'}`
        : parec ? `<b>0</b>+${parec} fora do ano` : '<b>0</b>nenhum agora';
      return `<article class="veiculo">
        <div class="veiculo-topo">
          <span class="veiculo-ico">${v.tipo === 'moto' ? ICONE_MOTO : ICONE_CARRO}</span>
          <div>
            <h3>${esc(v.nome)}${v.sugestao ? '<span class="tag">sugestão</span>' : ''}</h3>
            <p class="sub">${esc(v.geracao || '')} · radar: ${esc(faixa)}</p>
          </div>
          <a class="veiculo-num" href="#lotes" data-ver="${esc(v.id)}" title="Ver lotes deste modelo">${num}</a>
        </div>
        <div class="links">${links}</div>
      </article>`;
    }).join('');
  }

  function ligarModelos(cont) {
    $$('[data-ver]', cont).forEach((a) => a.addEventListener('click', (ev) => {
      filtros.veiculo = a.dataset.ver; filtros.fonte = ''; filtros.parecidos = true;
      estado.aba = 'ativos';
      salvarFiltros();
      if (rotaAtual() === 'lotes') {
        ev.preventDefault();
        renderLotes();
        $('#grade').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }));
  }

  function renderLista() {
    const cont = $('#lista-veiculos');
    cont.innerHTML = htmlModelos(estado.cfg.veiculos);
    ligarModelos(cont);
    const { veiculos } = estado.cfg;

    const sel = $('#fixar-veiculo');
    if (!sel.options.length) {
      sel.innerHTML = '<option value="">— nenhum —</option>' + veiculos.map((v) => `<option value="${esc(v.id)}">${esc(v.nome)}</option>`).join('');
    }
  }

  function renderFavoritos() {
    const atuais = new Map([...estado.ativos, ...estado.passados].map((l) => [l.id, l]));
    const lista = Object.values(estado.favs)
      .map((f) => atuais.get(f.id) || f)
      .sort((a, b) => String(a.data || '9999').localeCompare(String(b.data || '9999')));
    const ativosIds = new Set(estado.ativos.map((l) => l.id));
    $('#grade-fav').replaceChildren(...lista.map((l) => criarCard(l, { historico: !ativosIds.has(l.id) })));
    $('#vazio-fav').hidden = lista.length > 0;
  }

  function atualizarContFav() {
    const n = Object.keys(estado.favs).length;
    $('#cont-fav').textContent = n || '';
  }

  function renderStatus() {
    const el = $('#status-coleta');
    if (estado.semDados) { el.textContent = 'Sem dados coletados ainda'; return; }
    const f = estado.fontes.freitas;
    el.innerHTML = `Atualizado <b>${esc(haQuanto(estado.atualizadoEm))}</b>` +
      (f && f.coleta ? `<br>${f.ok ? `${f.analisados} lotes lidos na Freitas` : 'Freitas não respondeu'}` : '');
  }

  // ---------------------------------------------------------------- fixar lote

  function removerFixado(url) {
    estado.fixados = estado.fixados.filter((f) => f.url !== url);
    gravar(CHAVE_FIX, estado.fixados);
    montarAtivos();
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
    montarAtivos();
    ev.target.reset();
    let ok = $('.aviso-ok', ev.target);
    if (!ok) { ok = document.createElement('span'); ok.className = 'aviso-ok'; $('.form-acoes', ev.target).append(ok); }
    ok.textContent = 'Lote fixado. Ele aparece em Lotes.';
    setTimeout(() => ok.remove(), 4000);
    renderTudo();
  });

  // ---------------------------------------------------------------- eventos de filtro

  function salvarFiltros() {
    const { texto, ...resto } = filtros;
    gravar(CHAVE_FILTROS, resto);
  }

  $$('.aba').forEach((a) => a.addEventListener('click', () => { estado.aba = a.dataset.aba; renderLotes(); }));
  $('#f-texto').addEventListener('input', (e) => { filtros.texto = e.target.value.trim(); renderLotes(); });
  $('#f-fonte').addEventListener('change', (e) => { filtros.fonte = e.target.value; salvarFiltros(); renderLotes(); });
  $('#f-tipo').addEventListener('change', (e) => { filtros.tipo = e.target.value; salvarFiltros(); renderLotes(); });
  $('#f-veiculo').addEventListener('change', (e) => { filtros.veiculo = e.target.value; salvarFiltros(); renderLotes(); });
  $('#f-ordem').addEventListener('change', (e) => { filtros.ordem = e.target.value; salvarFiltros(); renderLotes(); });
  $('#f-parecidos').addEventListener('change', (e) => { filtros.parecidos = e.target.checked; salvarFiltros(); renderLotes(); });

  // ---------------------------------------------------------------- rotas

  const ROTAS = ['lotes', 'lista', 'favoritos'];
  const rotaAtual = () => (ROTAS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'lotes');

  function irPara() {
    const r = rotaAtual();
    ROTAS.forEach((n) => { $(`#vista-${n}`).hidden = n !== r; });
    $$('[data-rota]').forEach((a) => a.classList.toggle('ativo', a.dataset.rota === r));
    if (r === 'lotes') renderLotes();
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
