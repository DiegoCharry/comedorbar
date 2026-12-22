/* bar.js — Comandas rápidas de bar */

const BAR_FILTER_KEY = 'bar_cats_activas';

Pages.bar = async function() {
  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');
  hdrAct.innerHTML = '';

  // La pantalla Barra es de caja, admin y owner (el servidor rechaza al mozo)
  if (App.user()?.rol === 'mesero') return App.navigate('mesas');

  if (!App.cajaAbierta()) return Pages._cajaCerrada(content, hdrAct);

  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;

  try {
    const [productos, cats] = await Promise.all([
      API.get('/api/productos'),
      API.get('/api/productos/categorias'),
    ]);
    Pages.bar._productos = productos;
    Pages.bar._cats      = cats;

    // Restaurar selección guardada; por defecto todas activas
    const guardadas = Pages.bar._loadFiltro();
    Pages.bar._catsActivas = guardadas !== null
      ? new Set(guardadas)
      : new Set(cats.map(c => c.id));

    UI.busca.on('bar', v => { Pages.bar._busq = v; Pages.bar._renderGrid(); });
    Pages.bar._busq = '';
    Pages.bar._render();
  } catch(e) {
    content.innerHTML = `<div class="empty-state"><p class="text-red">${UI.fmt.esc(e.message)}</p></div>`;
  }
};

Pages.bar._productos   = [];
/* Medio de pago de las fichas (venta de mostrador): queda elegido para los toques
   siguientes; por defecto efectivo. Cualquier medio activo de Configuración. */
Pages.bar._medio       = 'efectivo';
Pages.bar._mediosBarra = function() {
  return UI.mediosActivos();
};
Pages.bar._medioActual = function() {
  const ok = Pages.bar._mediosBarra();
  if (!ok.includes(Pages.bar._medio)) Pages.bar._medio = ok[0] || null;
  return Pages.bar._medio;
};
Pages.bar._setMedio = function(m) {
  if (!Pages.bar._mediosBarra().includes(m)) return;
  Pages.bar._medio = m;
  Pages.bar._render();
};
Pages.bar._cats        = [];
Pages.bar._catsActivas = new Set();

Pages.bar._loadFiltro = function() {
  try {
    const raw = localStorage.getItem(BAR_FILTER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
};

Pages.bar._saveFiltro = function() {
  localStorage.setItem(BAR_FILTER_KEY, JSON.stringify([...Pages.bar._catsActivas]));
};

Pages.bar._toggleCat = function(catId) {
  if (Pages.bar._catsActivas.has(catId)) {
    if (Pages.bar._catsActivas.size > 1)          // al menos una activa
      Pages.bar._catsActivas.delete(catId);
  } else {
    Pages.bar._catsActivas.add(catId);
  }
  Pages.bar._saveFiltro();
  Pages.bar._render();
};

Pages.bar._render = function() {
  const content    = document.getElementById('content');
  const sym        = App.config().moneda || '$';
  const catsActivas = Pages.bar._catsActivas;

  /* ── Filtro de categorías (toggle chips) ─────────────────── */
  const filterHtml = Pages.bar._cats.map(c => {
    const on = catsActivas.has(c.id);
    return `<button class="bar-filter-chip ${on ? 'active' : ''}"
      style="${on ? `background:${UI.fmt.esc(c.color)};border-color:${UI.fmt.esc(c.color)};color:#fff` : ''}"
      onclick="Pages.bar._toggleCat(${c.id})">${UI.fmt.esc(c.nombre)}</button>`;
  }).join('');

  const medio  = Pages.bar._medioActual();
  const medios = Pages.bar._mediosBarra();
  const medioHtml = medios.length
    ? `<div class="bar-filter-row" id="bar-medio" style="align-items:center">
         <span style="color:var(--text3);font-size:12px;margin-right:4px">Cobro:</span>
         ${medios.map(m => `<button class="btn btn-sm ${m === medio ? 'btn-primary' : 'btn-ghost'}" data-medio="${m}"
             onclick="Pages.bar._setMedio('${m}')">${UI.medioNombre(m)}</button>`).join('')}
       </div>`
    : `<div class="bar-filter-row" id="bar-medio" style="color:var(--red)">No hay formas de pago activas en Configuración: no se puede vender en la barra.</div>`;

  content.innerHTML = `
    ${medioHtml}
    <div class="bar-filter-row">${UI.busca.html('bar', Pages.bar._busq || '')}${filterHtml}</div>
    <div class="bar-grid" id="bar-grid"></div>`;
  Pages.bar._renderGrid();
};

Pages.bar._busq = '';
Pages.bar._btnHtml = function(p, sym) {
  return `
      <div class="bar-btn${p.imagen ? '' : ' sin-img'}" id="bar-btn-${p.id}" onclick="Pages.bar._imprimir(${p.id})">
        ${p.imagen ? `<img class="bar-btn-img" src="${UI.fmt.esc(p.imagen)}" alt="${UI.fmt.esc(p.nombre)}" loading="lazy" onerror="this.style.display='none';this.parentNode.classList.add('sin-img')">` : ''}
        ${UI.busca.tag(p)}
        <span class="bar-btn-cat" style="background:${UI.fmt.esc(p.categoria_color||'#555')}">${UI.fmt.esc(p.categoria_nombre||'')}</span>
        <span class="bar-btn-name">${UI.fmt.esc(p.nombre)}</span>
        ${p.descripcion ? `<span class="bar-btn-desc">${UI.fmt.esc(p.descripcion)}</span>` : ''}
        <span class="bar-btn-price">${sym}${parseInt(p.precio).toLocaleString('es-AR')}${UI.fmt.lista(p).length > 1 ? ` <span class="pres-cant">· ${UI.fmt.lista(p).length} formatos</span>` : ''}</span>
      </div>`;
};

/* Grilla: con búsqueda, los resultados (número: Orden dentro de las categorías marcadas);
   sin búsqueda, agrupada por las categorías marcadas, como siempre. */
Pages.bar._renderGrid = function() {
  const grid = document.getElementById('bar-grid');
  if (!grid) return;
  const sym = App.config().moneda || '$';
  const catsActivas = Pages.bar._catsActivas;
  const r = UI.busca.filtrar(Pages.bar._productos, Pages.bar._busq, [...catsActivas]);
  if (r) {
    grid.innerHTML = r.lista.length ? r.lista.map(p => Pages.bar._btnHtml(p, sym)).join('') : UI.busca.vacio(Pages.bar._busq);
    return;
  }
  /* ── Productos agrupados por categoría activa ────────────── */
  const catsOrdenadas = Pages.bar._cats.filter(c => catsActivas.has(c.id));
  let productosHtml = '';

  catsOrdenadas.forEach((cat, idx) => {
    const prods = Pages.bar._productos.filter(p => p.categoria_id == cat.id);
    if (!prods.length) return;

    const separador = idx > 0
      ? `<div class="bar-sep"><span style="background:${UI.fmt.esc(cat.color)}">${UI.fmt.esc(cat.nombre)}</span></div>`
      : `<div class="bar-sep bar-sep-first"><span style="background:${UI.fmt.esc(cat.color)}">${UI.fmt.esc(cat.nombre)}</span></div>`;

    const btns = prods.map(p => Pages.bar._btnHtml(p, sym)).join('');

    productosHtml += separador + btns;
  });

  if (!productosHtml) {
    productosHtml = `<div class="empty-state" style="grid-column:1/-1"><p class="text-muted">Sin productos en las categorías seleccionadas</p></div>`;
  }
  grid.innerHTML = productosHtml;
};

Pages.bar._imprimir = async function(pid) {
  if (!App.cajaAbierta()) {
    UI.toast('La caja está cerrada. No se puede emitir comandas.', 'warn');
    return;
  }

  const medio = Pages.bar._medioActual();
  if (!medio) { UI.toast('No hay formas de pago activas en Configuración.', 'warn'); return; }
  const btn = document.getElementById(`bar-btn-${pid}`);
  if (!btn || btn.dataset.printing) return;
  // Formato: con varios, selector de botones grandes (un toque elige e imprime);
  // con una o ninguna, directo. El precio lo pone el servidor.
  const prod = Pages.bar._productos.find(p => p.id === pid);
  const pres = await UI.fmt.elegir(prod, App.config().moneda || '$');
  if (pres === undefined) return;                       // cerró el selector
  if (btn.dataset.printing) return;

  btn.dataset.printing = '1';
  btn.classList.add('printing');
  const orig = btn.querySelector('.bar-btn-name').textContent;

  try {
    await API.post('/api/bar/imprimir', { producto_id: pid, medio_pago: medio, formato_id: pres ? pres.id : null });
    btn.querySelector('.bar-btn-name').textContent = `✓ ${pres && UI.fmt.lista(prod).length > 1 ? pres.nombre + ' · ' : ''}${UI.medioNombre(medio)}`;
    setTimeout(() => {
      btn.querySelector('.bar-btn-name').textContent = orig;
      btn.classList.remove('printing');
      delete btn.dataset.printing;
    }, 1200);
  } catch(e) {
    UI.toast(UI.errImpresion(e, 'la ficha'), 'error', 6000);
    btn.classList.remove('printing');
    delete btn.dataset.printing;
  }
};

Pages.bar._filtrar = function(catId) {
  Pages.bar._catActiva = catId;
  Pages.bar._render();
};
