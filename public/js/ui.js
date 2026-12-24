/* ui.js — helpers reutilizables */

const UI = {
  /* ── Toast ─────────────────────────────────────── */
  toast(msg, type = 'ok', ms = 3000) {
    const el = document.createElement('div');
    el.className = `toast${type === 'error' ? ' error' : type === 'warn' ? ' warn' : ''}`;
    el.textContent = msg;
    document.getElementById('toast-container').appendChild(el);
    setTimeout(() => el.remove(), ms);
  },

  /* ── Modal ─────────────────────────────────────── */
  /* cierre (cómo se cierra además de X / Cancelar / Guardar):
       'form'    (por defecto) formulario: el clic en el fondo NO cierra; Esc cierra
                 si no hubo cambios y, con cambios, pregunta «¿Descartar los cambios?».
       'fuera'   selector de venta, confirmación, aviso o informativo: cierran con
                 clic en el fondo y con Esc.
       'cambios' «Agregar al pedido»: como 'fuera' mientras no se tocó nada; si se
                 escribió una nota o se cambió la cantidad, el fondo no cierra y Esc
                 pregunta.
     Clic en el fondo = botón apretado Y soltado sobre el fondo: arrastrar para
     seleccionar texto y soltar afuera no cierra ninguno. */
  _modals: [],
  modal({ title, body, footer, size = 'modal-md', onClose, cierre = 'form' } = {}) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';

    const closeBtn = `<button class="modal-close btn btn-icon" onclick="UI.closeModal(this)">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
    </button>`;

    overlay.innerHTML = `
    <div class="modal ${size}">
      ${title !== undefined ? `<div class="modal-header"><div class="modal-title">${title}</div>${closeBtn}</div>` : ''}
      <div class="modal-body">${body || ''}</div>
      ${footer ? `<div class="modal-footer">${footer}</div>` : ''}
    </div>`;

    document.body.appendChild(overlay);
    overlay._onClose = onClose;
    overlay._cierre = cierre;
    this._modals.push(overlay);
    let bajoFondo = false, subioFondo = false;
    overlay.addEventListener('pointerdown', e => { bajoFondo = e.target === overlay; subioFondo = false; });
    overlay.addEventListener('pointerup',   e => { subioFondo = bajoFondo && e.target === overlay; });
    overlay.addEventListener('click', e => {
      const fondo = e.target === overlay && bajoFondo && subioFondo;
      bajoFondo = subioFondo = false;
      if (fondo) this._cerrarPor(overlay, 'fondo');
    });
    // Foto de los campos al primer gesto del usuario dentro de la ventana (antes de que
    // cambie nada): lo que llega cargado después por código no cuenta como cambio.
    const foto = () => { if (overlay._foto == null) overlay._foto = this._campos(overlay); };
    overlay.addEventListener('pointerdown', foto, true);
    overlay.addEventListener('keydown', foto, true);
    overlay.addEventListener('beforeinput', foto, true);   // pegar, dictado, autocompletar
    return overlay;
  },

  /* Valores de los campos de la ventana, para saber si hubo cambios. */
  _campos(ov) {
    return [...ov.querySelectorAll('.modal input, .modal select, .modal textarea')].map(el =>
      el.type === 'checkbox' || el.type === 'radio' ? (el.checked ? '1' : '0')
      : el.type === 'file' ? `${el.files ? el.files.length : 0}:${el.value}`
      : el.value).join('\u0001');
  },
  modalConCambios(ov) { return ov._foto != null && this._campos(ov) !== ov._foto; },

  /* El fondo o Esc piden cerrar: decide según el tipo de ventana. */
  _cerrarPor(ov, via) {
    const tipo = ov._cierre || 'form';
    if (tipo === 'fuera') return this.closeModal(ov);
    const cambios = this.modalConCambios(ov);
    if (via === 'fondo') {
      if (tipo === 'cambios' && !cambios) return this.closeModal(ov);
      return this._rebote(ov);                     // formulario o con cambios: no se cierra
    }
    if (!cambios) return this.closeModal(ov);      // Esc sin cambios
    this.descartar(() => this.closeModal(ov));     // Esc con cambios
  },
  /* Aviso visual de que la ventana sigue abierta (clic en el fondo de un formulario). */
  _rebote(ov) {
    const m = ov.querySelector('.modal');
    if (!m) return;
    m.classList.remove('rebote'); void m.offsetWidth; m.classList.add('rebote');
  },
  /* «¿Descartar los cambios?»: Descartar ejecuta onDescartar; Seguir editando (o
     Esc, o clic afuera) vuelve a lo que se estaba escribiendo sin tocar nada. */
  descartar(onDescartar, detalle = '') {
    const ov = this.modal({
      title: '¿Descartar los cambios?', size: 'modal-sm', cierre: 'fuera',
      body: `<p style="color:var(--text2);line-height:1.5">${detalle || 'Lo que escribiste no se guardó.'}</p>`,
      footer: `<button class="btn btn-ghost" id="_desc_seguir">Seguir editando</button>
               <button class="btn btn-danger" id="_desc_ok">Descartar</button>`
    });
    ov.querySelector('#_desc_seguir').onclick = () => this.closeModal(ov);
    ov.querySelector('#_desc_ok').onclick = () => { this.closeModal(ov); onDescartar(); };
    setTimeout(() => ov.querySelector('#_desc_seguir')?.focus(), 50);
    return ov;
  },
  /* Esc: actúa sobre la ventana de arriba (las que se están cerrando no cuentan). */
  _teclaEsc(e) {
    if (e.key !== 'Escape' || e.repeat) return;
    const vivos = this._modals.filter(m => !m.classList.contains('closing') && m.isConnected);
    const top = vivos[vivos.length - 1];
    if (!top) return;
    e.preventDefault();
    this._cerrarPor(top, 'esc');
  },

  closeModal(ref) {
    const overlay = ref instanceof HTMLElement && ref.classList.contains('modal-overlay')
      ? ref
      : ref?.closest?.('.modal-overlay') || this._modals[this._modals.length - 1];
    if (!overlay) return;
    overlay.classList.add('closing');
    overlay._onClose?.();
    setTimeout(() => { overlay.remove(); this._modals = this._modals.filter(m => m !== overlay); }, 150);
  },

  closeAllModals() { [...this._modals].forEach(m => this.closeModal(m)); },

  /* ── Confirm ────────────────────────────────────── */
  /* clase: color del botón (por defecto el rojo de lo destructivo) */
  confirm(msg, action, clase = 'btn-danger') {
    const ov = this.modal({
      title: 'Confirmar',
      size: 'modal-sm', cierre: 'fuera',
      body: `<p style="color:var(--text2)">${msg}</p>`,
      footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
               <button class="btn ${clase}" id="_confirm_btn">Confirmar</button>`
    });
    ov.querySelector('#_confirm_btn').onclick = () => { this.closeModal(ov); action(); };
  },

  /* ── Falla de impresora (1.0.21) ────────────────── */
  /* Un 500 de una ruta que imprime trae el motivo legible (sin códigos de Windows): se muestra
     «No se pudo imprimir <que> (motivo)». Cualquier otro error (caja cerrada, permiso…) va tal cual. */
  errImpresion(e, que) {
    return e && e.status === 500 ? `No se pudo imprimir ${que} (${e.message})` : (e && e.message) || String(e);
  },

  /* ── Formas de pago activas (Configuración) ─────── */
  MEDIOS: ['efectivo', 'tarjeta', 'transferencia'],     // 'qr' ya no es medio de pago (cobros viejos: etiqueta QR)
  medioNombre(m) {
    return { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia', qr: 'QR' }[m]
      || (m ? m.charAt(0).toUpperCase() + m.slice(1) : '—');
  },
  /* Activos en el orden fijo de MEDIOS. Sin la clave (servidor viejo): los cuatro. */
  mediosActivos() {
    const v = (typeof App !== 'undefined' && App.config && App.config().medios_pago);
    if (!v) return this.MEDIOS.slice();
    const set = new Set(String(v).split(',').map(x => x.trim().toLowerCase()));
    const act = this.MEDIOS.filter(m => set.has(m));
    return act.length ? act : this.MEDIOS.slice();
  },
  /* <option>s de los medios activos; `extras` (medios ya guardados, aunque estén
     desactivados) se agregan marcados como tales: editar un pago viejo sin cambiarlo. */
  mediosOptions(sel, extras) {
    const act = this.mediosActivos();
    const lista = act.slice();
    for (const x of [].concat(extras || [])) if (x && !lista.includes(x)) lista.push(x);
    if (!lista.includes(sel)) sel = act[0];
    const marca = m => act.includes(m) ? '' : (this.MEDIOS.includes(m) ? ' (desactivada)' : ' (ya no se usa)');
    return lista.map(m => `<option value="${m}"${m === sel ? ' selected' : ''}>${this.medioNombre(m)}${marca(m)}</option>`).join('');
  },

  /* ── Formato moneda ─────────────────────────────── */
  money(n, sym = '$') { return `${sym}${parseFloat(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; },

  /* ── Formato fecha/hora ─────────────────────────── */
  fmtTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
  },
  fmtDate(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('es-AR');
  },
  // Hora de entrega de un pedido: entrega_at del servidor (calculada desde la hora de
  // carga, cruza la medianoche bien); si no viene, hoy a la hora_entrega.
  etaDelivery(p) {
    if (p && p.entrega_at) return new Date(p.entrega_at);
    const [h, m] = ((p && p.hora_entrega) || '00:00').split(':').map(Number);
    const eta = new Date(); eta.setHours(h, m, 0, 0); return eta;
  },
  fmtDateTime(iso) { return iso ? `${this.fmtDate(iso)} ${this.fmtTime(iso)}` : '—'; },
  /* Fin de ventana por hora de corte: el servidor guarda el ultimo milisegundo antes
     del corte (p.ej. "2026-12-02 18:24:59.999"). Devuelve {hora:"18:25", dia:"02/12"}
     (la hora de corte) o null si el instante no es un fin de corte. */
  corteDe(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):59\.999/.exec(String(s || ''));
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 59, 999);
    d.setMilliseconds(d.getMilliseconds() + 1);
    const p = n => String(n).padStart(2, '0');
    return { hora: `${p(d.getHours())}:${p(d.getMinutes())}`, dia: `${p(d.getDate())}/${p(d.getMonth() + 1)}` };
  },
  /* "las 18:25 del 02/12, hora de corte" si es un fin de corte; si no, fecha y hora. */
  fmtHasta(s) {
    const c = this.corteDe(s);
    return c ? `las ${c.hora} del ${c.dia}, hora de corte` : this.fmtDateTime(s);
  },
  elapsed(iso) {
    if (!iso) return '';
    const mins = Math.floor((Date.now() - new Date(iso)) / 60000);
    if (mins < 60) return `${mins}m`;
    return `${Math.floor(mins/60)}h ${mins%60}m`;
  },

  /* ── Reloj ──────────────────────────────────────── */
  startClock() {
    const el = document.getElementById('clock');
    if (!el) return;
    const tick = () => {
      const n = new Date();
      el.textContent = n.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    };
    tick();
    setInterval(tick, 1000);
  },

  /* ── Spinner ─────────────────────────────────────── */
  spin() { return '<span class="spinner"></span>'; },

  /* ── QR local (public/js/vendor/qrcode.js, sin internet) ── */
  // SVG negro sobre blanco con zona de silencio de 4 modulos: se lee igual en
  // tema claro y oscuro. px = lado en pantalla.
  qrSvg(texto, px = 240) {
    const qr = qrcode(0, 'M');
    qr.addData(String(texto));
    qr.make();
    const n = qr.getModuleCount(), m = 4, lado = n + m * 2;
    let d = '';
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        if (qr.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
    return `<svg class="qr-svg" xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${lado} ${lado}"
      shape-rendering="crispEdges" role="img" aria-label="Código QR"><rect width="${lado}" height="${lado}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  },

  /* ── Copiar texto (http en la red local no tiene navigator.clipboard) ── */
  async copiar(texto) {
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(texto); return true; }
    } catch {}
    const t = document.createElement('textarea');
    t.value = texto; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    t.remove();
    return ok;
  },

  /* ── Icono SVG inline ───────────────────────────── */
  icons: {
    qr:      `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/></svg>`,
    plus:    `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
    print:   `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>`,
    send:    `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>`,
    trash:   `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>`,
    edit:    `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
    check:   `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>`,
    reload:  `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 11-2.12-9.36L23 10"/></svg>`,
    ticket:  `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 2h14v20l-3-2-2 2-2-2-2 2-2-2-3 2z"/><line x1="9" y1="7" x2="15" y2="7"/><line x1="9" y1="11" x2="15" y2="11"/><line x1="9" y1="15" x2="13" y2="15"/></svg>`,
    split:   `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="12" y1="5" x2="12" y2="19" stroke-dasharray="2 2"/></svg>`,
    cash:    `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>`,
  }
};

/* ── Impresión ──────────────────────────────────────────── */
/* La ventana es del mismo origen: el servidor la autentica con la cookie de sesión (sin
   ?token= en la URL, que quedaba en el historial y en el log). Si la cookie falta o venció,
   el servidor devuelve una página con data-sin-sesion: no se imprime y se avisa.
   Las páginas /print/ se imprimen solas (window.onload → print()): llamar print() de nuevo
   abría el diálogo dos veces. Solo se llama si la página no trae su propia impresión. */
function printWindow(url) {
  const w = window.open(url, '_blank', 'width=400,height=600,toolbar=0,menubar=0');
  w?.addEventListener('load', () => {
    if (w.document.body?.dataset.sinSesion) { UI.toast('La sesión venció: volvé a iniciar sesión para imprimir', 'warn'); return; }
    w.focus();
    const seImprimeSola = [...w.document.scripts].some(sc => /window\.print\(\)/.test(sc.textContent));
    if (!seImprimeSola) w.print();
  });
}

/* ── Formatos de venta (porción / media / completa, media pinta / pinta…) ────────
   prod.formatos viene de GET /api/productos: [{id, nombre, precio, defecto}]
   con el precio FINAL (lo calcula el servidor; el precio nunca se manda al vender).
   - 0 formatos: el producto se vende como siempre (formato_id null).
   - 1: se agrega con un toque, sin selector.
   - varios: selector de botones grandes con el de referencia marcado. */
UI.fmt = {
  esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c])); },
  /* Texto como argumento de JS dentro de un atributo onclick="…": literal JSON (comillas,
     barras, saltos) y después escapado para el atributo. Uso: onclick="f(${UI.fmt.jsArg(x)})". */
  jsArg(s) { return UI.fmt.esc(JSON.stringify(String(s ?? ''))); },
  lista(prod) { return (prod && prod.formatos) || []; },
  /* Formato que se usa sin preguntar (0 o 1), o undefined si hay que elegir. */
  directa(prod) {
    const l = this.lista(prod);
    if (l.length === 0) return null;
    if (l.length === 1) return l[0];
    return undefined;
  },
  porDefecto(prod) { const l = this.lista(prod); return l.find(x => x.defecto) || l[0] || null; },
  /* Etiqueta de la tarjeta de producto: precio por defecto y, si hay varias, cuántas. */
  etiquetaPrecio(prod, sym) {
    const l = this.lista(prod);
    if (l.length <= 1) return UI.money(l[0] ? l[0].precio : prod.precio, sym);
    return `${UI.money(this.porDefecto(prod).precio, sym)} <span class="pres-cant">· ${l.length} formatos</span>`;
  },
  /* Botones grandes (radio). onPick(presId) al tocar; la por defecto queda marcada. */
  botonesHtml(prod, sym, grupo, selId) {
    const def = selId != null ? selId : this.porDefecto(prod)?.id;
    return `<div class="pres-grid" data-grupo="${grupo}">` + this.lista(prod).map(p => `
      <button type="button" class="pres-btn${p.id === def ? ' sel' : ''}" data-pres="${p.id}"
        onclick="UI.fmt._marcar(this)">
        <span class="pres-nom">${this.esc(p.nombre)}</span>
        <span class="pres-precio">${UI.money(p.precio, sym)}</span>
      </button>`).join('') + `</div>`;
  },
  _marcar(btn) {
    btn.closest('.pres-grid').querySelectorAll('.pres-btn').forEach(b => b.classList.toggle('sel', b === btn));
    const cb = btn.closest('.pres-grid')._onPick;
    if (cb) cb(+btn.dataset.pres);
  },
  seleccionada(root, grupo) {
    const b = (root || document).querySelector(`.pres-grid[data-grupo="${grupo}"] .pres-btn.sel`);
    return b ? +b.dataset.pres : null;
  },
  /* Selector en modal: resuelve con el formato tocado (un toque), con la marcada
     al apretar Enter, o undefined si se cierra. Con 0 o 1 resuelve sin abrir nada. */
  elegir(prod, sym) {
    const d = this.directa(prod);
    if (d !== undefined) return Promise.resolve(d);
    return new Promise(resolve => {
      let listo = false;
      const fin = v => { if (listo) return; listo = true; resolve(v); };
      const ov = UI.modal({
        title: this.esc(prod.nombre), size: 'modal-sm pres-modal', cierre: 'fuera',
        body: this.botonesHtml(prod, sym, 'elegir'),
        onClose: () => fin(undefined),
      });
      const grid = ov.querySelector('.pres-grid');
      grid._onPick = id => { fin(this.lista(prod).find(x => x.id === id)); UI.closeModal(ov); };
      setTimeout(() => grid.querySelector('.pres-btn.sel')?.focus(), 50);
    });
  },
};

/* ── Orden de productos y buscador de las pantallas de venta ──────────────────
   - tag(p): insignia con productos.orden en la esquina superior izquierda de la
     tarjeta (si Configuración → mostrar_orden no es '0'; sin orden, nada). Va como hijo
     directo de la tarjeta (position:relative) y no captura toques: tocarla es tocar la
     tarjeta. El nombre se muestra limpio; comandas y tickets no la muestran.
   - Buscador: una lupa compacta que se abre en un campo (no ocupa una fila nueva y no
     toma el foco solo: el teclado se abre solo si tocan la lupa).
       · número -> productos con ese Orden en la(s) categoría(s) activa(s) y, después,
         los que tienen ese número como palabra en el nombre (marcas como "69");
       · texto  -> por nombre en TODAS las categorías (sin acentos ni mayúsculas);
       · vacío / ✕ -> grilla normal.
     Las tarjetas son las mismas de la grilla: tocar un producto con formatos abre su
     selector como siempre. */
UI.busca = {
  _abierto: {}, _cb: {},
  norm(s) { return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim(); },
  mostrarOrden() { return (App.config().mostrar_orden ?? '1') !== '0'; },
  tag(p) {
    return p && p.orden != null && this.mostrarOrden() ? `<span class="ord-badge" aria-label="Orden ${p.orden}">${p.orden}</span>` : '';
  },
  catTag(p) {
    return `<span class="busca-cat" style="color:${UI.fmt.esc(p.categoria_color || 'var(--text3)')}">${UI.fmt.esc(p.categoria_nombre || '')}</span>`;
  },
  /* Registra la pantalla (key) y su callback(texto). reset: arranca cerrado y vacío. */
  on(key, cb, reset = true) { this._cb[key] = cb; if (reset) this._abierto[key] = false; },
  html(key, valor = '') {
    const ab = this._abierto[key] || !!valor;
    return `<span class="busca${ab ? ' open' : ''}" id="busca-${key}">
      <button type="button" class="busca-btn" title="Buscar por nombre u orden" aria-label="Buscar" onclick="UI.busca.abrir('${key}')">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.5" y2="16.5"/></svg>
      </button>
      <span class="busca-pop">
        <input type="search" class="busca-input" id="busca-in-${key}" placeholder="Nombre u orden" autocomplete="off"
          enterkeyhint="search" value="${UI.fmt.esc(valor)}" oninput="UI.busca._cambio('${key}', this.value)">
        <button type="button" class="busca-x" title="Cerrar búsqueda" aria-label="Cerrar búsqueda" onclick="UI.busca.cerrar('${key}')">✕</button>
      </span>
    </span>`;
  },
  abrir(key) {
    this._abierto[key] = true;
    document.getElementById('busca-' + key)?.classList.add('open');
    document.getElementById('busca-in-' + key)?.focus();      // lo pidió el usuario: tocó la lupa
  },
  cerrar(key) {
    this._abierto[key] = false;
    document.getElementById('busca-' + key)?.classList.remove('open');
    const inp = document.getElementById('busca-in-' + key);
    if (inp) { inp.value = ''; inp.blur(); }
    this._cambio(key, '');
  },
  _cambio(key, v) { this._cb[key]?.(v); },
  /* -> null (sin búsqueda) o {num, lista}. catIds: categoría(s) activa(s). */
  filtrar(prods, txt, catIds) {
    const t = this.norm(txt);
    if (!t) return null;
    const enNombre = p => this.norm(p.nombre).includes(t);
    if (/^\d+$/.test(t)) {
      // número: Orden en la categoría activa; después, nombres con ese número como palabra
      // entera ("69 Negra" sí; "1/2 PIZZA" no aparece al buscar 2)
      const n = parseInt(t, 10), ids = new Set((catIds || []).map(Number));
      const ord = prods.filter(p => ids.has(Number(p.categoria_id)) && p.orden === n);
      const palabra = p => this.norm(p.nombre).split(/\s+/).includes(t);
      return { num: n, lista: ord.concat(prods.filter(p => !ord.includes(p) && palabra(p))) };
    }
    return { num: null, lista: prods.filter(enNombre) };
  },
  vacio(txt) {
    return `<div class="empty-state" style="grid-column:1/-1;padding:20px"><p>Nada con «${UI.fmt.esc(txt)}»</p></div>`;
  },
};

document.addEventListener('keydown', e => UI._teclaEsc(e));

/* Campo de contraseña con botón mostrar/ocultar (el ojo no se toca con Tab). */
UI.CLAVE_MIN = 6;
UI.clave = function(id, { placeholder = '', autocomplete = 'new-password', oninput = '' } = {}) {
  return `<div class="clave-wrap">
    <input class="form-control" id="${id}" type="password" autocomplete="${autocomplete}"
      placeholder="${placeholder}" ${oninput ? `oninput="${oninput}"` : ''}>
    <button type="button" class="clave-ojo" tabindex="-1" title="Mostrar contraseña" aria-label="Mostrar contraseña"
      onclick="UI.verClave(this)">${UI._ojo(false)}</button>
  </div>`;
};
UI._ojo = function(visible) {
  return visible
    ? '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>'
    : '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
};
UI.verClave = function(btn) {
  const inp = btn.parentNode.querySelector('input');
  const ver = inp.type === 'password';
  inp.type = ver ? 'text' : 'password';
  btn.innerHTML = UI._ojo(ver);
  btn.title = btn.ariaLabel = ver ? 'Ocultar contraseña' : 'Mostrar contraseña';
};
