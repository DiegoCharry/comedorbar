/* pages/pedido.js */

Pages.pedido = async function(mesaId, ordenId) {
  App.setActivePage('pedido');   // evita que el poll de mesas sobreescriba el contenido

  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');
  const sym     = App.config().moneda || '$';

  document.getElementById('page-title').textContent = 'Cargando...';

  try {
    const [mesas, cats, orden] = await Promise.all([
      API.get('/api/mesas?con_individuales=1'),
      API.get('/api/productos/categorias'),
      API.get(`/api/ordenes/mesa/${mesaId}`)
    ]);

    const mesa = mesas.find(m => m.id == mesaId) || { nombre: 'Mesa', numero: mesaId };
    // Cuenta individual: la cabecera es el rótulo del servidor «Individual n · Nombre (Mesa X)»
    const esInd = mesa.tipo === 'individual';
    Pages.pedido._esInd = esInd;
    Pages.pedido._indNum = esInd ? mesa.numero : null;
    if (esInd) Pages.pedido._ponerRotulo(orden?.rotulo || mesa.rotulo || `Individual ${mesa.numero}`);
    else {
      document.getElementById('page-title').textContent = mesa.nombre || `Mesa ${mesa.numero}`;
      document.getElementById('page-title').removeAttribute('title');
      hdrAct.classList.remove('hdr-compacto');
    }

    const ref = orden?.referencia || '';
    Pages.pedido._ref = ref;
    Pages.pedido._mesaRef = orden?.mesa_ref || '';
    hdrAct.innerHTML = `
      <button class="btn btn-ghost btn-sm" onclick="App.navigate('mesas')">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg> Volver
      </button>
      ${orden && esInd ? `
        <button class="btn btn-ghost btn-sm" id="btn-editar-ind" onclick="Pages.mesas.editarIndividual(${orden.id})" title="Cambiar el nombre o la mesa">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          <span>Nombre</span>
        </button>` : ''}
      ${orden ? `
        ${esInd ? '' : `<button class="btn btn-ghost btn-sm" onclick="Pages.mesas.editarReferencia(${orden.id})">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          <span id="pedido-ref-label">${ref ? UI.fmt.esc(ref) : 'Sin referencia'}</span>
        </button>`}
        <button class="btn btn-ghost btn-sm" onclick="Pages.pedido.imprimirPreTicket(${orden.id})">${UI.icons.print} Pre-Ticket</button>
        ${esInd ? '' : `<button class="btn btn-ghost btn-sm" id="hdr-parcial" style="display:none" onclick="Pages.pedido.cobroParcial(${orden.id})">${UI.icons.split} <span class="hdr-parcial-txt">Cobro parcial</span></button>`}
        <button class="btn btn-primary btn-sm" onclick="Pages.pedido.cobrar(${orden.id})">${UI.icons.cash} Cobrar</button>
      ` : ''}
    `;
    if (esInd) Pages.pedido._ajustarRotulo();

    // Pedido necesita overflow:hidden para que height:100% funcione con el log activo
    content.style.overflow = 'hidden';
    content.style.padding  = '0';

    // Layout
    content.innerHTML = `<div class="pedido-layout" style="padding:24px;height:100%">
      <div id="selector-panel" style="display:flex;flex-direction:column;gap:12px;overflow:hidden;min-height:0">
        <div id="cat-tabs" class="cat-tabs" style="flex-shrink:0"></div>
        <div id="prod-grid" class="productos-grid" style="overflow-y:auto;flex:1;min-height:0"></div>
      </div>
      <div id="orden-panel" style="min-height:0"></div>
    </div>`;

    // Categorías
    let activeCat = cats[0]?.id;
    const catTabs = document.getElementById('cat-tabs');
    cats.forEach(cat => {
      const btn = document.createElement('button');
      btn.className = `cat-tab${cat.id === activeCat ? ' active' : ''}`;
      btn.textContent = cat.nombre;
      btn.style.setProperty('--cat-color', cat.color);
      btn.dataset.catId = cat.id;
      btn.addEventListener('click', () => {
        catTabs.querySelectorAll('.cat-tab').forEach(b => { b.classList.remove('active'); b.style.background = ''; });
        btn.classList.add('active');
        btn.style.background = cat.color;
        activeCat = cat.id;
        renderProductos(cat.id);
      });
      if (cat.id === activeCat) btn.style.background = cat.color;
      catTabs.appendChild(btn);
    });
    // Buscador compacto (lupa) al principio de las pestañas: no ocupa una fila
    let busq = '';
    UI.busca.on('pedido', v => { busq = v; renderProductos(activeCat); });
    catTabs.insertAdjacentHTML('afterbegin', UI.busca.html('pedido'));

    // Productos
    let allProds = await API.get('/api/productos');
    Pages.pedido._prods = allProds;

    async function renderProductos(catId) {
      // Con búsqueda: resultados (con la categoría de cada uno); sin búsqueda: la pestaña
      const r     = UI.busca.filtrar(allProds, busq, [catId]);
      const prods = r ? r.lista : allProds.filter(p => p.categoria_id == catId);
      const grid  = document.getElementById('prod-grid');
      grid.innerHTML = prods.length === 0
        ? (r ? UI.busca.vacio(busq) : `<div class="empty-state" style="grid-column:1/-1"><p>Sin productos en esta categoría</p></div>`)
        : prods.map(p => `
          <button class="prod-btn" onclick="Pages.pedido.addItem(${ordenId||'null'}, ${mesaId}, ${p.id})">
            ${p.imagen
              ? `<img class="prod-img" src="${UI.fmt.esc(p.imagen)}" alt="${UI.fmt.esc(p.nombre)}" loading="lazy">`
              : `<div class="prod-img-placeholder">🍽️</div>`}
            ${UI.busca.tag(p)}
            <div class="prod-info">
              ${r ? UI.busca.catTag(p) : ''}
              <div class="prod-name">${UI.fmt.esc(p.nombre)}</div>
              <div class="prod-price">${UI.fmt.etiquetaPrecio(p, sym)}</div>
            </div>
          </button>`).join('');
    }
    renderProductos(activeCat);

    // Render orden
    function renderOrden(ord) {
      const panel = document.getElementById('orden-panel');
      if (!ord) {
        panel.innerHTML = `<div class="orden-panel"><div class="orden-header"><span class="font-bold">Orden</span></div><div class="empty-state flex-1" style="padding:40px 20px"><div class="empty-icon">🛒</div><p>Agregue productos</p></div></div>`;
        return;
      }
      const items = ord.items || [];
      const sub   = ord.subtotal || 0;
      const desc  = ord.descuento || 0;
      const total = ord.total || 0;
      const pendientes = items.filter(i => !i.enviado_cocina);
      const parcialOk  = Pages.pedido._puedeParcial(ord);
      const hdrP = document.getElementById('hdr-parcial');
      if (hdrP) hdrP.style.display = parcialOk ? '' : 'none';
      const cobrados = (ord.parciales || []).filter(p => p.estado === 'pagada');
      // Individual: el rótulo puede haber cambiado (otra pestaña); completo y partido en el panel
      if (Pages.pedido._esInd && ord.rotulo) {
        Pages.pedido._ponerRotulo(ord.rotulo);
        Pages.pedido._ref = ord.referencia || ''; Pages.pedido._mesaRef = ord.mesa_ref || '';
      }

      panel.innerHTML = `<div class="orden-panel">
        ${Pages.pedido._esInd && ord.rotulo ? `<div class="orden-ind" id="orden-ind">${UI.fmt.esc(ord.rotulo)}</div>` : ''}
        <div class="orden-header">
          <span class="font-bold">${items.length} item${items.length!==1?'s':''}</span>
          ${pendientes.length ? `<button class="btn btn-ghost btn-sm" onclick="Pages.pedido.enviarCocina(${ord.id})">${UI.icons.send} Cocina <span class="badge badge-amber">${pendientes.length}</span></button>` : `<span class="badge badge-green">${UI.icons.check} Todo enviado</span>`}
        </div>
        <div class="orden-items">
          ${items.length === 0 ? '<div class="empty-state" style="padding:20px"><p>Sin items</p></div>' :
            items.map(it => `
            <div class="orden-item ${!it.enviado_cocina?'oi-new':'oi-enviado'}">
              <div class="flex-1">
                <div class="oi-name">${UI.fmt.esc(it.nombre_snapshot)}</div>
                ${it.notas ? `<div class="oi-nota">📝 ${UI.fmt.esc(it.notas)}</div>` : ''}
              </div>
              <div class="oi-qty">
                <button class="qty-btn" onclick="Pages.pedido.changeQty(${it.id},-1,${ord.id},${mesaId})">−</button>
                <span class="qty-num">${it.cantidad}</span>
                <button class="qty-btn" onclick="Pages.pedido.changeQty(${it.id},+1,${ord.id},${mesaId})">+</button>
              </div>
              <div class="oi-price">${UI.money(it.cantidad * it.precio_snapshot, sym)}</div>
              <button class="oi-del btn btn-icon" onclick="Pages.pedido.delItem(${it.id},${ord.id},${mesaId})">${UI.icons.trash}</button>
            </div>`).join('')}
        </div>
        <div class="orden-footer">
          ${cobrados.length ? `<div class="pp-cobrados" id="pp-cobrados" title="Cobros parciales de esta mesa">
              <span class="pp-cobrados-tit">Cobrado:</span>
              <span class="pp-cobrados-todos">${cobrados.map((p, i) => `<span class="pp-cobrado">${i ? '<span class="pp-sep">·</span>\u00a0' : ''}${UI.fmt.esc(p.etiqueta)} <b>${UI.money(p.total, sym)}</b></span>`).join('')}</span>
              <span class="pp-cobrados-corto"><span class="pp-corto-txt">${UI.fmt.esc(cobrados[0].etiqueta)}</span> <b class="pp-corto-imp">${UI.money(cobrados[0].total, sym)}</b>${cobrados.length > 1 ? `<span class="pp-corto-mas">+${cobrados.length - 1}</span>` : ''}</span>
            </div>` : ''}
          ${desc > 0 ? `<div class="orden-subtotal"><span>Subtotal</span><span>${UI.money(sub,sym)}</span></div>
            <div class="orden-subtotal"><span>Descuento</span><span>- ${UI.money(desc,sym)}</span></div>` : ''}
          <div class="orden-total"><span>Total</span><span>${UI.money(total,sym)}</span></div>
          <div class="orden-actions">
            <button class="btn btn-ghost" onclick="Pages.pedido.imprimirPreTicket(${ord.id})">${UI.icons.print} Pre-Ticket</button>
            ${parcialOk ? `<button class="btn btn-ghost" id="btn-parcial" onclick="Pages.pedido.cobroParcial(${ord.id})">${UI.icons.split} Cobro parcial</button>` : ''}
            <button class="btn btn-primary orden-cobrar" onclick="Pages.pedido.cobrar(${ord.id})">${UI.icons.cash} Cobrar</button>
          </div>
          ${Pages.pedido._puedeCancelar(ord) ? `<button class="btn btn-ghost btn-sm" id="btn-cancelar-mesa" style="color:var(--red);margin-top:8px;width:100%"
              onclick="Pages.pedido.cancelarMesa(${ord.id})">Cancelar ${Pages.pedido._que()}</button>` : ''}
          ${Pages.pedido._puedeLiberar(ord) ? `<button class="btn btn-ghost btn-sm" id="btn-liberar-mesa" style="margin-top:8px;width:100%"
              onclick="Pages.pedido.liberarMesa(${ord.id})">Liberar ${Pages.pedido._que()}</button>` : ''}
        </div>
      </div>`;
    }

    // Cache orden activa
    Pages.pedido._orden = orden;
    Pages.pedido._mesaId = mesaId;
    Pages.pedido._renderOrden = renderOrden;
    renderOrden(orden);

  } catch(e) {
    content.innerHTML = `<div class="empty-state"><p class="text-red">${UI.fmt.esc(e.message)}</p></div>`;
    UI.toast(e.message, 'error');
  }
};

/* «mesa» / «individual» para los textos del pedido; _Que con mayúscula. */
Pages.pedido._que = function() { return Pages.pedido._esInd ? 'individual' : 'mesa'; };
Pages.pedido._Que = function() { return Pages.pedido._esInd ? 'Individual' : 'Mesa'; };

/* Cabecera de una individual: el rótulo entero en el tooltip, cortado con «…» si no entra
   (completo y partido en el panel de la orden). */
Pages.pedido._ponerRotulo = function(rotulo) {
  Pages.pedido._rotulo = rotulo;
  const t = document.getElementById('page-title');
  if (t) { t.textContent = rotulo; t.title = rotulo; }
  const p = document.getElementById('orden-ind');
  if (p) p.textContent = rotulo;
  Pages.pedido._ajustarRotulo();
};

/* Si el rótulo entero no entra en la cabecera, prioriza el nombre: «Ind. 3 · Raúl»; si
   tampoco entra, los botones de la cabecera quedan solo con el ícono (con su texto como
   tooltip). El rótulo entero sigue en el tooltip y en el panel de la orden. Solo para las
   individuales: en una mesa común la cabecera no cambia. */
Pages.pedido._ajustarRotulo = function() {
  const t = document.getElementById('page-title');
  const acc = document.getElementById('header-actions');
  if (!t || !Pages.pedido._esInd || !Pages.pedido._rotulo) return;
  const no_entra = () => t.scrollWidth > t.clientWidth + 1;
  acc?.classList.remove('hdr-compacto');
  t.textContent = Pages.pedido._rotulo;
  if (!no_entra()) return;
  const nom = String(Pages.pedido._ref || '').trim();
  t.textContent = `Ind. ${Pages.pedido._indNum ?? ''}` + (nom ? ` · ${nom}` : '');
  if (!no_entra() || !acc) return;
  acc.querySelectorAll('.btn-ghost').forEach(b => {
    const txt = b.textContent.replace(/\s+/g, ' ').trim();
    if (txt && !b.title) b.title = txt;
    if (txt && !b.getAttribute('aria-label')) b.setAttribute('aria-label', txt);
  });
  acc.classList.add('hdr-compacto');
};
if (!Pages.pedido._resizeOn) {
  Pages.pedido._resizeOn = true;
  let tm = null;
  window.addEventListener('resize', () => {
    clearTimeout(tm);
    tm = setTimeout(() => { if (Pages.pedido._esInd && document.getElementById('orden-ind')) Pages.pedido._ajustarRotulo(); }, 120);
  });
}

/* ── Cancelar mesa (abierta con consumo, motivo obligatorio) ───────────────
   Solo caja/admin/owner (los mismos que pueden anular) y solo si la mesa tiene
   productos: una mesa vacia se sigue liberando como hasta ahora. Usa el mismo
   endpoint que "Anular con motivo" del cierre de caja. */
Pages.pedido._puedeCancelar = function(ord) {
  const rol = (App.user() || {}).rol;
  return !!ord && ['caja', 'admin', 'owner'].includes(rol) && (ord.items || []).some(i => (i.cantidad || 0) > 0);
};

/* Liberar mesa: abierta y SIN productos (abierta por error). Cualquier usuario, un
   toque, sin motivo; el servidor valida que no tenga productos. */
Pages.pedido._puedeLiberar = function(ord) {
  return !!ord && ord.estado !== 'pagada' && !(ord.items || []).some(i => (i.cantidad || 0) > 0);
};

Pages.pedido.liberarMesa = async function(ordenId) {
  try {
    await API.post(`/api/ordenes/${ordenId}/liberar`, {});
    UI.toast(`${Pages.pedido._Que()} liberada`, 'success');
    App.navigate('mesas');
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.pedido.cancelarMesa = function(ordenId) {
  const sym = App.config().moneda || '$';
  const ord = Pages.pedido._orden || {};
  UI.modal({
    title: `Cancelar ${Pages.pedido._que()}`, size: 'modal-sm',
    body: `<p style="color:var(--text2);margin-bottom:10px">La ${Pages.pedido._que()} se cierra <b>sin cobrar</b> (${UI.money(ord.total || 0, sym)}):
             no cuenta en las ventas, queda registrada con el motivo y el dueño la ve en "Mesas anuladas".</p>
           <div class="form-group"><label>Motivo *</label><input class="form-control" id="cm-motivo" maxlength="300"
             placeholder="Ej.: se fueron sin pagar, mesa cargada por error"></div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Volver</button>
             <button class="btn btn-danger" onclick="Pages.pedido._confirmarCancelar(${ordenId})">Cancelar ${Pages.pedido._que()}</button>`
  });
  setTimeout(() => document.getElementById('cm-motivo')?.focus(), 100);
};

Pages.pedido._confirmarCancelar = async function(ordenId) {
  const motivo = String(document.getElementById('cm-motivo')?.value || '').trim();
  if (!motivo) return UI.toast('Indicá el motivo', 'warn');
  try {
    await API.post(`/api/ordenes/${ordenId}/anular`, { motivo });
    UI.closeAllModals();
    UI.toast(`${Pages.pedido._Que()} cancelada`, 'success');
    App.navigate('mesas');
  } catch(e) { UI.toast(e.message, 'error'); }
};

/* ── Agregar item ──────────────────────────────────────── */
Pages.pedido.addItem = async function(ordenId, mesaId, prodId) {
  // Si no hay orden, crear
  if (!ordenId) {
    try {
      const res = await API.post(`/api/ordenes/abrir/${mesaId}`, {});
      ordenId = res.id;
    } catch(e) {
      if (e.message.includes('ya abierta')) {
        const ord = await API.get(`/api/ordenes/mesa/${mesaId}`);
        ordenId = ord.id;
      } else { UI.toast(e.message,'error'); return; }
    }
  }

  // Modal de cantidad + notas (+ formato si el producto tiene varios: botones
  // grandes con la Pinta marcada; con una sola o ninguna no se muestra nada)
  const prod = (Pages.pedido._prods || []).find(p => p.id === prodId);
  const sym  = App.config().moneda || '$';
  const conSelector = prod && UI.fmt.directa(prod) === undefined;
  const ov = UI.modal({
    title: conSelector ? UI.fmt.esc(prod.nombre) : 'Agregar al pedido', size: 'modal-sm',
    cierre: 'cambios',   // como selector mientras no se toque; con nota o cantidad cambiada, no se pierde
    body: `
      ${conSelector ? `<div class="form-group"><label>Formato</label>${UI.fmt.botonesHtml(prod, sym, 'add')}</div>` : ''}
      <div class="form-group"><label>Cantidad</label>
        <div style="display:flex;align-items:center;gap:12px">
          <button class="qty-btn" style="width:36px;height:36px;font-size:20px" onclick="document.getElementById('add-qty').value=Math.max(1,+document.getElementById('add-qty').value-1)">−</button>
          <input class="form-control" id="add-qty" type="number" min="1" value="1" style="text-align:center;font-size:20px;font-weight:700;max-width:80px">
          <button class="qty-btn" style="width:36px;height:36px;font-size:20px" onclick="document.getElementById('add-qty').value=+document.getElementById('add-qty').value+1">+</button>
        </div>
      </div>
      <div class="form-group"><label>Nota (opcional)</label><input class="form-control" id="add-nota" placeholder="ej: sin sal, bien cocido..."></div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.pedido._confirmAdd(${ordenId},${prodId},${mesaId})">Agregar</button>`
  });
  setTimeout(() => document.getElementById('add-qty')?.focus(), 100);
};

Pages.pedido._confirmAdd = async function(ordenId, prodId, mesaId) {
  const cantidad = parseInt(document.getElementById('add-qty').value) || 1;
  const notas    = document.getElementById('add-nota').value.trim();
  // Formato: el marcado en el selector, o el unico del producto (null si no tiene).
  // El precio lo calcula el servidor.
  const prod = (Pages.pedido._prods || []).find(p => p.id === prodId);
  const formato_id = UI.fmt.seleccionada(null, 'add') ?? (UI.fmt.directa(prod)?.id ?? null);
  try {
    await API.post(`/api/ordenes/${ordenId}/item`, { producto_id: prodId, cantidad, notas, formato_id });
    UI.closeAllModals();
    const ord = await API.get(`/api/ordenes/mesa/${mesaId}`);
    Pages.pedido._orden = ord;
    Pages.pedido._renderOrden(ord);
    // Actualizar botón de cobrar en header
    if (ord) {
      document.getElementById('header-actions').querySelector('.btn-primary')?.removeAttribute('disabled');
    }
  } catch(e) { UI.toast(e.message,'error'); }
};

/* Quitar algo que ya se envió a cocina/barra pide confirmación (cocina ya lo está
   preparando). El «−» sobre una línea enviada que tiene una igual pendiente baja la
   pendiente (lo decide el servidor) y no pregunta. El «+» sobre una enviada suma a una
   línea pendiente (servidor), así llega a la próxima comanda. */
Pages.pedido._itemDe = function(itemId) {
  return ((Pages.pedido._orden || {}).items || []).find(i => i.id === itemId) || null;
};
Pages.pedido._pendienteIgual = function(it) {
  return ((Pages.pedido._orden || {}).items || []).some(o => o.id !== it.id && !o.enviado_cocina
    && o.producto_id === it.producto_id && (o.notas || '') === (it.notas || '')
    && (o.presentacion_id ?? null) === (it.presentacion_id ?? null) && o.precio_snapshot === it.precio_snapshot);
};
Pages.pedido._confirmarQuitarEnviado = function(it, cant, accion) {
  const lugar = it.sector === 'barra' ? 'barra' : 'cocina';
  UI.confirm(`<b>${UI.fmt.esc(it.nombre_snapshot)}</b> ya se envió a ${lugar}.<br>
    ¿Quitar ${cant === 1 ? '1 unidad' : `${cant} unidades`} igual?
    <span style="display:block;font-size:12px;color:var(--text3);margin-top:6px">Queda anotado en el Registro.</span>`, accion);
};

Pages.pedido.changeQty = async function(itemId, delta, ordenId, mesaId) {
  const hacer = async () => {
    try {
      await API.put(`/api/ordenes/item/${itemId}`, { delta });
      const ord = await API.get(`/api/ordenes/mesa/${mesaId}`);
      Pages.pedido._orden = ord;
      Pages.pedido._renderOrden(ord);
    } catch(e) { UI.toast(e.message,'error'); }
  };
  const it = Pages.pedido._itemDe(itemId);
  if (delta < 0 && it && it.enviado_cocina && !Pages.pedido._pendienteIgual(it))
    return Pages.pedido._confirmarQuitarEnviado(it, -delta, hacer);
  return hacer();
};

Pages.pedido.delItem = async function(itemId, ordenId, mesaId) {
  const hacer = async () => {
    try {
      await API.del(`/api/ordenes/item/${itemId}`);
      const ord = await API.get(`/api/ordenes/mesa/${mesaId}`);
      Pages.pedido._orden = ord;
      Pages.pedido._renderOrden(ord);
    } catch(e) { UI.toast(e.message,'error'); }
  };
  const it = Pages.pedido._itemDe(itemId);
  if (it && it.enviado_cocina) return Pages.pedido._confirmarQuitarEnviado(it, it.cantidad, hacer);
  return hacer();
};

/* Botón «Cocina» y «Enviar y seguir» (cobro parcial). Imprime la comanda y marca como enviado SOLO lo
   que salió (_enviarSinPerder). Si la impresora falla, lo que no salió queda sin enviar y se avisa
   «No se pudo imprimir la comanda», con «Reintentar». despues (opcional): qué hacer si el reintento sale bien. */
Pages.pedido.enviarCocina = async function(ordenId, despues) {
  const r = await Pages.pedido._enviarSinPerder(ordenId);
  if (r.error) { Pages.pedido._avisoComandaFallo(ordenId, r.error, despues); return false; }
  return !!r.ok;
};

Pages.pedido._unidadesSinEnviar = ord => ((ord && ord.items) || []).filter(i => !i.enviado_cocina && (i.cantidad || 0) > 0)
                                                               .reduce((s, i) => s + (i.cantidad || 0), 0);
/* «No se pudo imprimir la comanda (detalle). N unidades siguen sin enviar.»
   Si fallan las dos impresoras («Cocina: …; Barra: …», 1.0.21): un renglón por sector, mismo texto. */
Pages.pedido._txtNoImprimio = function(detalle) {
  const pend = Pages.pedido._unidadesSinEnviar(Pages.pedido._orden);
  const resto = pend ? `${pend} unidad${pend !== 1 ? 'es siguen' : ' sigue'} sin enviar.` : '';
  const d = String(detalle ?? ''), i = d.indexOf('; Barra: ');
  if (d.startsWith('Cocina: ') && i > 0) {
    const fila = t => `<br><span class="comanda-falla-sector" style="color:var(--text3)">${UI.fmt.esc(t)}</span>`;
    return `<b>No se pudo imprimir la comanda</b>:${fila(d.slice(0, i))}${fila(d.slice(i + 2))}
          ${resto ? `<br>${resto}` : ''}`;
  }
  return `<b>No se pudo imprimir la comanda</b> <span style="color:var(--text3)">(${UI.fmt.esc(detalle)})</span>.
          ${resto}`;
};

Pages.pedido._avisoComandaFallo = function(ordenId, detalle, despues) {
  const ov = UI.modal({
    title: 'No se pudo imprimir la comanda', size: 'modal-sm', cierre: 'fuera',
    body: `<p style="color:var(--text2);line-height:1.5">${Pages.pedido._txtNoImprimio(detalle)}</p>`,
    footer: `<button class="btn btn-ghost" data-ac="cerrar">Cerrar</button>
             <button class="btn btn-primary" data-ac="reintentar">${UI.icons.send} Reintentar</button>`
  });
  ov.querySelector('[data-ac="cerrar"]').onclick = () => UI.closeModal(ov);
  ov.querySelector('[data-ac="reintentar"]').onclick = async e => {
    e.currentTarget.disabled = true;
    UI.closeModal(ov);
    const ok = await Pages.pedido.enviarCocina(ordenId, despues);
    if (ok && despues) despues();
  };
};

/* Vuelve a leer la orden de la mesa y redibuja el panel. Devuelve la orden (o null). */
Pages.pedido._recargar = async function() {
  const ord = await API.get(`/api/ordenes/mesa/${Pages.pedido._mesaId}`);
  Pages.pedido._orden = ord;
  if (Pages.pedido._renderOrden && document.getElementById('orden-panel')) Pages.pedido._renderOrden(ord);
  return ord;
};

Pages.pedido.imprimirComanda = async function(ordenId, todos = false) {
  try {
    const res = await API.post(`/api/ordenes/${ordenId}/imprimir-comanda`, { todos });
    if (!res.skipped) UI.toast('Comanda enviada a cocina', 'ok', 1500);
  } catch(e) { UI.toast(UI.errImpresion(e, 'la comanda'), 'error', 6000); }
};

Pages.pedido.imprimirPreTicket = async function(ordenId) {
  try {
    await API.post(`/api/ordenes/${ordenId}/imprimir-ticket`);
    UI.toast('Pre-Ticket enviado', 'ok', 1500);
  } catch(e) { UI.toast(UI.errImpresion(e, 'el pre-ticket'), 'error', 6000); }
};

/* ── Cobrar ────────────────────────────────────────────── */
/* Montos del modal en centavos enteros (sin floats): '1250.5' -> 125050 */
Pages.pedido._cent = v => { const x = parseFloat(v); return isFinite(x) ? Math.round(x * 100) : 0; };
Pages.pedido._pesos = c => c / 100;

/* Descuento en $ o en % (1.0.20). '12,5' / '12.5' -> 1250 centésimas de %; '' -> 0; null si no es un
   número de 0 a 100 con hasta 2 decimales. */
Pages.pedido._pctCent = raw => {
  const s = String(raw ?? '').trim().replace(',', '.');
  if (s === '') return 0;
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  const [e, d = ''] = s.split('.');
  const p = parseInt(e, 10) * 100 + parseInt((d + '00').slice(0, 2), 10);
  return p > 10000 ? null : p;
};
Pages.pedido._pctTxt = p => String(p / 100).replace('.', ',');          // 1250 -> '12,5'
/* subC: subtotal en centavos; modo '$' | '%'; raw: texto del campo. Todo en enteros, como el servidor:
   en %, monto = subtotal × % redondeado a pesos enteros (half-up), sin pasar el subtotal.
   -> {desc (centavos), pct (centésimas | null), ok, body (lo que va en «descuento» al servidor)}
   En $ el pedido es el de siempre (un número). */
Pages.pedido._descCalc = function(subC, modo, raw) {
  if (modo === '%') {
    const p = Pages.pedido._pctCent(raw);
    if (p === null) return { desc: 0, pct: null, ok: false, body: null };
    if (!p) return { desc: 0, pct: null, ok: true, body: 0 };
    const desc = Math.min(Math.floor((subC * p + 500000) / 1000000) * 100, subC);
    return desc > 0 ? { desc, pct: p, ok: true, body: { tipo: 'pct', valor: p / 100 } }
                    : { desc: 0, pct: null, ok: true, body: 0 };
  }
  const v = parseFloat(raw) || 0, desc = Pages.pedido._cent(raw);
  return { desc, pct: null, ok: v >= 0 && desc <= subC, body: v };
};
Pages.pedido._MSG_PCT = 'El porcentaje de descuento tiene que estar entre 0 y 100, con hasta 2 decimales';
/* Tope de descuento del mozo (1.0.20): centésimas de % (1000 = 10%), o null si no tiene tope
   (caja/admin/owner, tope 100 o sin configurar). Lo controla el servidor; acá se muestra y se
   avisa antes de enviar. Sin tope, el modal es el de siempre. */
Pages.pedido._topeDesc = function() {
  if ((App.user() || {}).rol !== 'mesero') return null;
  const v = App.config().descuento_max_mesero;
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const t = Pages.pedido._pctCent(v);
  return t === null || t >= 10000 ? null : t;
};
Pages.pedido._msgTope = t => t === 0 ? 'Tu usuario no puede aplicar descuentos: pedile a caja o administración'
  : `Tu usuario puede aplicar hasta ${Pages.pedido._pctTxt(t)}% de descuento: pedile a caja o administración`;
Pages.pedido._topeTxt = t => t === 0 ? 'sin descuentos' : `máx. ${Pages.pedido._pctTxt(t)}%`;
Pages.pedido._topeEtq = t => t === null ? '' : ` <span class="desc-tope">${Pages.pedido._topeTxt(t)}</span>`;
/* excede: el descuento pasa el tope (en %: el % pedido; en $: monto / subtotal), como el servidor.
   descC y subC en centavos, pct en centésimas. Sin descuento (o un % que da $0) no se controla. */
Pages.pedido._excedeTope = (t, modo, ok, descC, pct, subC) =>
  t !== null && ok && descC > 0 && (modo === '%' ? pct > t : descC * 10000 > t * subC);
/* 403 del servidor por el tope (la pantalla tenía un tope viejo): se guarda el tope que mandó el
   servidor, se marca en el rótulo y quien llama redibuja el equivalente. */
Pages.pedido._topeDelServidor = function(e, scope, pre) {
  if (!(e && e.status === 403 && e.data && e.data.tope !== undefined)) return false;
  App.config().descuento_max_mesero = String(e.data.tope);
  const t = Pages.pedido._topeDesc();
  const lab = scope.querySelector(`#${pre}-desc-modo`)?.closest('.form-group')?.querySelector('label');
  if (lab && t !== null) {
    let b = lab.querySelector('.desc-tope');
    if (!b) { lab.insertAdjacentHTML('beforeend', Pages.pedido._topeEtq(t)); b = lab.querySelector('.desc-tope'); }
    b.textContent = Pages.pedido._topeTxt(t);
  }
  return true;
};
/* Selector «$ | %»: al cambiar de modo se vacía el campo (1000 en $ no es 1000%). */
Pages.pedido._descModo = function(cont, input, alCambiar) {
  cont.querySelectorAll('.desc-seg').forEach(b => b.onclick = () => {
    if (b.classList.contains('active')) return;
    cont.querySelectorAll('.desc-seg').forEach(x => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
    const pct = b.dataset.modo === '%';
    input.value = ''; input.placeholder = pct ? '0' : '0.00'; input.step = pct ? '0.01' : '0.01';
    if (pct) input.max = '100'; else input.removeAttribute('max');
    input.focus(); alCambiar();
  });
};
Pages.pedido._modoDe = cont => cont?.querySelector('.desc-seg.active')?.dataset.modo || '$';
Pages.pedido._segHtml = (pre, modo = '$') => `<div class="desc-modo" id="${pre}-desc-modo" role="group" aria-label="Descuento en pesos o en porcentaje">` +
  ['$', '%'].map(m => `<button type="button" class="desc-seg${m === modo ? ' active' : ''}" data-modo="${m}" aria-pressed="${m === modo}">${m}</button>`).join('') + '</div>';

Pages.pedido.cobrar = function(ordenId) {
  const ord = Pages.pedido._orden;
  if (!ord) return;
  if (!(ord.items || []).some(i => (i.cantidad || 0) > 0)) { UI.toast('La mesa no tiene productos: liberala', 'warn'); return; }
  // Aviso (no bloquea): unidades sin enviar a cocina/barra. Al cobrar el servidor las marca
  // como enviadas sin imprimir la comanda, así que se ofrece enviarlas antes.
  const pend = (ord.items || []).filter(i => !i.enviado_cocina && (i.cantidad || 0) > 0)
                                .reduce((s, i) => s + (i.cantidad || 0), 0);
  if (pend > 0) return Pages.pedido._avisoSinEnviar(ordenId, pend);
  Pages.pedido._abrirCobro(ordenId);
};

Pages.pedido._avisoSinEnviar = function(ordenId, pend) {
  const ov = UI.modal({
    title: 'Hay productos sin enviar', size: 'modal-sm', cierre: 'fuera',
    body: `<p style="color:var(--text2);line-height:1.5">Hay <b>${pend} unidad${pend !== 1 ? 'es' : ''} sin enviar</b> a cocina/barra.
           Si cobrás igual, quedan como enviadas pero no sale la comanda.</p>`,
    footer: `<button class="btn btn-ghost" data-ac="volver">Volver</button>
             <button class="btn btn-ghost" data-ac="igual">Cobrar igual</button>
             <button class="btn btn-primary" data-ac="enviar">${UI.icons.send} Enviar y cobrar</button>`
  });
  ov.querySelector('[data-ac="volver"]').onclick = () => UI.closeModal(ov);
  ov.querySelector('[data-ac="igual"]').onclick = () => { UI.closeModal(ov); Pages.pedido._abrirCobro(ordenId); };
  ov.querySelector('[data-ac="enviar"]').onclick = async e => {
    e.currentTarget.disabled = true;
    const r = await Pages.pedido._enviarSinPerder(ordenId);
    UI.closeModal(ov);
    if (r.error) return Pages.pedido._avisoNoImprimio(ordenId, r.error);
    if (!r.ok) return;
    Pages.pedido._abrirCobroSiAbierta(ordenId);
  };
};

Pages.pedido._abrirCobroSiAbierta = function(ordenId) {
  const ord = Pages.pedido._orden;
  if (!ord || ord.id !== ordenId || ord.estado !== 'abierta') { UI.toast('La mesa ya no está abierta', 'warn'); return; }
  Pages.pedido._abrirCobro(ordenId);
};

/* «Enviar y cobrar»: imprime la comanda y marca como enviado SOLO lo que salió. Si la
   impresora falla (apagada, sin configurar, error de red), lo que no salió queda sin enviar.
   Devuelve {ok:true} | {ok:false, error:'texto'} (no se pudo imprimir) | {ok:false} (otro error). */
Pages.pedido._enviarSinPerder = async function(ordenId) {
  let fallo = null, idsOk = [], a = 'cocina', sinImpresion = false, omitidos = '';
  try {
    const res = await API.post(`/api/ordenes/${ordenId}/imprimir-comanda`, { todos: false, sectores: true });
    a = Pages.pedido._aSectores(res.sectores);
    sinImpresion = !!res.skipped;
    if (Array.isArray(res.sin_impresion) && res.sin_impresion.length) omitidos = ` (${res.sin_impresion.join(' y ')} sin impresión)`;
    if (!res.skipped) UI.toast(`Comanda enviada a ${a}`, 'ok', 1500);
  } catch (e) {
    fallo = e.message || 'Error de impresora';
    idsOk = (e.data && Array.isArray(e.data.ids_ok)) ? e.data.ids_ok : [];
  }
  try {
    if (!fallo) { await API.post(`/api/ordenes/${ordenId}/enviar-cocina`, {}); UI.toast(sinImpresion ? 'Marcado como enviado (sin impresión)' : `Enviado a ${a}${omitidos}`); }
    else if (idsOk.length) await API.post(`/api/ordenes/${ordenId}/enviar-cocina`, { itemIds: idsOk });
    await Pages.pedido._recargar();
  } catch (e) { UI.toast(e.message, 'error'); return { ok: false }; }
  return fallo ? { ok: false, error: fallo } : { ok: true };
};

/* «cocina», «barra» o «cocina y barra» según las comandas que salieron (1.0.21). Sin el dato: «cocina», como antes. */
Pages.pedido._aSectores = function(s) {
  const l = Array.isArray(s) ? s.filter(x => x === 'cocina' || x === 'barra') : [];
  return l.length === 2 ? 'cocina y barra' : (l[0] || 'cocina');
};

Pages.pedido._avisoNoImprimio = function(ordenId, detalle) {
  const ov = UI.modal({
    title: 'No se pudo imprimir la comanda', size: 'modal-sm', cierre: 'fuera',
    body: `<p style="color:var(--text2);line-height:1.5">${Pages.pedido._txtNoImprimio(detalle)}
           Si cobrás igual, quedan como enviadas pero no sale la comanda.</p>`,
    footer: `<button class="btn btn-ghost" data-ac="volver">Volver</button>
             <button class="btn btn-primary" data-ac="igual">Cobrar igual</button>`
  });
  ov.querySelector('[data-ac="volver"]').onclick = () => UI.closeModal(ov);
  ov.querySelector('[data-ac="igual"]').onclick = () => { UI.closeModal(ov); Pages.pedido._abrirCobroSiAbierta(ordenId); };
};

Pages.pedido._abrirCobro = function(ordenId) {
  const sym = App.config().moneda || '$';
  const ord = Pages.pedido._orden;
  if (!ord) return;
  // Solo las formas de pago activas en Configuración; la primera queda elegida.
  const medios = UI.mediosActivos();
  const tabs   = medios.map((m, i) =>
    `<div class="pago-tab${i === 0 ? ' active' : ''}" data-pago="${m}" onclick="selectPago(this)">${UI.medioNombre(m)}</div>`).join('');
  const opts2  = medios.map((m, i) => `<option value="${m}"${i === 1 ? ' selected' : ''}>${UI.medioNombre(m)}</option>`).join('');

  UI.modal({
    title: 'Cobrar Mesa', size: 'modal-md',
    body: `
      <div class="pago-tabs">${tabs}</div>
      <div id="cobro-detalle">
        <div class="form-group"><label>Total a cobrar</label>
          <div id="cobro-total-grande" style="font-size:32px;font-weight:700;color:var(--amber);font-family:var(--mono)">${UI.money(ord.total, sym)}</div>
        </div>
        <div class="form-group"><label>Monto recibido</label>
          <input class="form-control" id="cobro-recibido" type="number" step="0.01" placeholder="${ord.total}" oninput="calcVuelto()">
        </div>
        <div id="cobro-vuelto" style="font-size:15px;color:var(--green);font-weight:600;display:none;margin:-4px 0 16px">Vuelto: <span id="vuelto-val"></span></div>
        <div class="form-group"><label>Descuento (opcional)${Pages.pedido._topeEtq(Pages.pedido._topeDesc())}</label>
          <div class="desc-fila">${Pages.pedido._segHtml('cobro')}
            <input class="form-control" id="cobro-desc" type="number" step="0.01" min="0" placeholder="0.00" oninput="calcDesc()"></div>
          <div class="desc-eq" id="cobro-desc-eq"></div>
        </div>
        <div id="cobro-total-final" style="font-size:13px;color:var(--text2)"></div>
      </div>
      <div style="display:${medios.length >= 2 ? 'flex' : 'none'};align-items:center;gap:8px;margin:12px 0 8px">
        <input type="checkbox" id="cobro-split" onchange="toggleSplit(this.checked)">
        <label for="cobro-split" style="margin:0;cursor:pointer;color:var(--text2);font-size:14px">Pago dividido (dos métodos)</label>
      </div>
      <div id="cobro-split-row" style="display:none;background:var(--bg3);padding:12px;border-radius:var(--radius);gap:10px;flex-direction:column">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <div class="form-group" style="margin:0"><label style="font-size:12px">Método 2</label>
            <select class="form-control" id="cobro-m2">${opts2}</select>
          </div>
          <div class="form-group" style="margin:0"><label style="font-size:12px">Monto método 2</label>
            <input class="form-control font-mono" type="number" step="0.01" id="cobro-mm2" placeholder="0.00"
                   oninput="calcMetodo1()">
          </div>
        </div>
        <div id="cobro-mm2-resto" style="font-size:12px;color:var(--text3)"></div>
      </div>
      <div class="form-group mt-8"><label>Observaciones</label>
        <input class="form-control" id="cobro-obs" placeholder="Opcional">
      </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-success btn-lg" onclick="Pages.pedido._confirmarCobro(${ordenId})">${UI.icons.check} Confirmar Cobro</button>`
  });
  Pages.pedido._descModo(document.getElementById('cobro-desc-modo'), document.getElementById('cobro-desc'), () => calcDesc());
  if (Pages.pedido._topeDesc() !== null) calcDesc();          // mozo con tope: el máximo se ve desde que abre
  setTimeout(() => document.getElementById('cobro-recibido')?.focus(), 100);
};

window.selectPago = function(el) {
  document.querySelectorAll('.pago-tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
};

/* Total a cobrar del modal, en centavos: subtotal - descuento (nunca negativo). */
Pages.pedido._cobroCentavos = function() {
  const ord  = Pages.pedido._orden || {};
  const sub  = Pages.pedido._cent(ord.subtotal != null ? ord.subtotal : ord.total);
  const modo = Pages.pedido._modoDe(document.getElementById('cobro-desc-modo'));
  const d    = Pages.pedido._descCalc(sub, modo, document.getElementById('cobro-desc')?.value);
  const tope = Pages.pedido._topeDesc();
  return { sub, desc: d.desc, pct: d.pct, ok: d.ok, body: d.body, modo, total: Math.max(0, sub - d.desc),
           tope, excede: Pages.pedido._excedeTope(tope, modo, d.ok, d.desc, d.pct, sub) };
};

window.calcMetodo1 = function() {
  const el = document.getElementById('cobro-mm2-resto');
  if (!el) return;
  const t   = Pages.pedido._cobroCentavos().total;
  const mm2 = Pages.pedido._cent(document.getElementById('cobro-mm2')?.value);
  el.textContent = 'Método 1: ' + UI.money(Pages.pedido._pesos(Math.max(0, t - mm2)), App.config().moneda || '$');
};

window.toggleSplit = function(on) {
  const row = document.getElementById('cobro-split-row');
  if (!row) return;
  row.style.display = on ? 'flex' : 'none';
  if (on) {
    document.getElementById('cobro-mm2').value = '';
    calcMetodo1();
    document.getElementById('cobro-recibido').closest('.form-group').style.display = 'none';
    document.getElementById('cobro-vuelto').style.display = 'none';
  } else {
    document.getElementById('cobro-recibido').closest('.form-group').style.display = '';
  }
};

window.calcVuelto = function() {
  const total    = Pages.pedido._cobroCentavos().total;           // con el descuento
  const recibido = Pages.pedido._cent(document.getElementById('cobro-recibido').value);
  const sym      = App.config().moneda || '$';
  const vueltoEl = document.getElementById('cobro-vuelto');
  const vueltoV  = document.getElementById('vuelto-val');
  if (recibido > 0) {
    const v = recibido - total;
    vueltoEl.style.display = 'block';
    vueltoV.textContent    = UI.money(Pages.pedido._pesos(Math.abs(v)), sym);
    vueltoEl.style.color   = v >= 0 ? 'var(--green)' : 'var(--red)';
    vueltoEl.textContent   = '';
    vueltoEl.appendChild(document.createTextNode(v >= 0 ? 'Vuelto: ' : 'Falta: '));
    vueltoEl.appendChild(vueltoV);
  } else { vueltoEl.style.display = 'none'; }
};

window.calcDesc = function() {
  const c   = Pages.pedido._cobroCentavos();
  const sym = App.config().moneda || '$';
  const el  = document.getElementById('cobro-total-final');
  const big = document.getElementById('cobro-total-grande');
  if (big) big.textContent = UI.money(Pages.pedido._pesos(c.total), sym);
  const rec = document.getElementById('cobro-recibido');
  if (rec) rec.placeholder = String(Pages.pedido._pesos(c.total));
  const rot = c.pct ? `Descuento ${Pages.pedido._pctTxt(c.pct)}%` : 'Descuento';
  if (c.desc > 0) el.textContent = `Subtotal ${UI.money(Pages.pedido._pesos(c.sub), sym)} · ${rot} -${UI.money(Pages.pedido._pesos(c.desc), sym)}`;
  else el.textContent = '';
  Pages.pedido._descEq(document.getElementById('cobro-desc-eq'), c, sym);
  calcVuelto();
  calcMetodo1();
};

/* Equivalente en vivo del %: «10% = $1.250,00» (o el aviso si el % no es válido). */
Pages.pedido._descEq = function(el, c, sym) {
  if (!el) return;
  if (c.tope != null) {
    // Mozo con tope: el equivalente muestra el máximo, y en rojo si se pasa
    const tt = Pages.pedido._pctTxt(c.tope), maxC = Math.floor((c.sub || 0) * c.tope / 10000);
    const mal = c.excede || (c.modo === '%' && !c.ok);
    el.classList.toggle('desc-eq-error', mal);
    if (c.excede) el.textContent = Pages.pedido._msgTope(c.tope);
    else if (c.modo === '%' && !c.ok) el.textContent = Pages.pedido._MSG_PCT;
    else if (c.tope === 0) el.textContent = '';                 // tope 0: el rótulo ya dice «sin descuentos»
    else if (c.modo === '%' && c.pct) el.textContent = `${Pages.pedido._pctTxt(c.pct)}% = ${UI.money(Pages.pedido._pesos(c.desc), sym)} (máximo ${tt}%)`;
    else if (c.modo === '%' || !c.sub) el.textContent = `Máximo ${tt}%`;
    else el.textContent = `Máximo ${UI.money(Pages.pedido._pesos(maxC), sym)} (${tt}% del subtotal)`;
    return;
  }
  el.classList.toggle('desc-eq-error', c.modo === '%' && !c.ok);
  if (c.modo !== '%') el.textContent = '';
  else if (!c.ok) el.textContent = Pages.pedido._MSG_PCT;
  else el.textContent = c.pct ? `${Pages.pedido._pctTxt(c.pct)}% = ${UI.money(Pages.pedido._pesos(c.desc), sym)}` : '';
};

Pages.pedido._confirmarCobro = async function(ordenId) {
  const formaPago = document.querySelector('.pago-tab.active')?.dataset.pago || UI.mediosActivos()[0];
  const cc        = Pages.pedido._cobroCentavos();
  const descuento = cc.body;
  const obs       = document.getElementById('cobro-obs').value;
  const split     = document.getElementById('cobro-split')?.checked;
  const subtotal  = Pages.pedido._orden?.subtotal || 0;
  if (cc.excede) { UI.toast(Pages.pedido._msgTope(cc.tope), 'error'); return; }
  if (cc.modo === '%' && !cc.ok) { UI.toast(Pages.pedido._MSG_PCT, 'error'); return; }
  if (cc.modo === '$' && (descuento < 0 || descuento > subtotal)) {
    UI.toast(`El descuento tiene que estar entre ${UI.money(0, App.config().moneda || '$')} y el subtotal (${UI.money(subtotal, App.config().moneda || '$')})`, 'error');
    return;
  }
  const totalC    = cc.total;
  let   fp2 = '', mp2 = 0;
  if (split) {
    fp2 = document.getElementById('cobro-m2')?.value || '';
    const mp2C = Pages.pedido._cent(document.getElementById('cobro-mm2')?.value);
    if (mp2C <= 0) { UI.toast('Ingresá el monto del segundo método', 'error'); return; }
    if (mp2C >= totalC) { UI.toast('El segundo monto debe ser menor al total', 'error'); return; }
    if (fp2 === formaPago) { UI.toast('Los dos métodos deben ser diferentes', 'error'); return; }
    mp2 = Pages.pedido._pesos(mp2C);
  }
  try {
    // El servidor cobra y marca enviados los pendientes en el mismo paso (atómico).
    // total_visto: si la mesa cambió mientras se cobraba, responde 409 sin cobrar.
    await API.post(`/api/ordenes/${ordenId}/cobrar`, { descuento, forma_pago: formaPago, forma_pago2: fp2, monto_pago2: mp2,
                                                       observaciones: obs, total_visto: Pages.pedido._pesos(totalC) });
    UI.closeAllModals();
    UI.toast(`${Pages.pedido._Que()} cobrada ✓`, 'ok', 2500);
    API.post(`/api/ordenes/${ordenId}/imprimir-ticket`).catch(() => {});
    setTimeout(() => App.navigate('mesas'), 500);
  } catch(e) {
    if (e.status === 409 && e.data && e.data.total !== undefined) {
      // La mesa cambió mientras se cobraba: se cierra, se recarga y se vuelve a tocar Cobrar
      UI.closeAllModals();
      UI.toast(e.message, 'warn', 4500);
      const ord = await Pages.pedido._recargar().catch(() => null);
      if (!ord) App.navigate('mesas');
      return;
    }
    if (Pages.pedido._topeDelServidor(e, document, 'cobro')) { calcDesc(); UI.toast(e.message, 'error', 4500); return; }
    UI.toast(e.message,'error');
  }
};

/* ── Cobro parcial ─────────────────────────────────────────────────────────────
   Cobra una parte de la mesa (POST /api/ordenes/<id>/cobrar-parcial) y la mesa sigue
   abierta con el resto. Lista agrupada por producto+formato+nota+precio (ord.grupos);
   la clave de cada grupo lleva la cantidad que el servidor vio: si la mesa cambió
   mientras se elegía, el servidor responde 409 y se recarga sin perder lo elegido
   (se recuerda por grupo, sin la cantidad). Un solo medio de pago. */
Pages.pedido._unidades = ord => (ord?.items || []).reduce((s, i) => s + Math.max(0, i.cantidad || 0), 0);
// Las cuentas individuales se cobran completas (con pago dividido si hace falta): sin cobro parcial
Pages.pedido._puedeParcial = ord => !!ord && ord.estado === 'abierta' && !Pages.pedido._esInd && Pages.pedido._unidades(ord) >= 2;
Pages.pedido._baseClave = c => String(c || '').split('-')[0];

Pages.pedido.cobroParcial = async function(ordenId) {
  let ord = Pages.pedido._orden;
  if (Pages.pedido._esInd) { UI.toast('Las cuentas individuales no se cobran en parciales: usá Cobrar', 'warn'); return; }
  if (!Pages.pedido._puedeParcial(ord)) { UI.toast('Para un cobro parcial la mesa tiene que tener al menos 2 unidades', 'warn'); return; }
  // D3: con productos sin enviar a cocina/barra, primero «Enviar y seguir»
  const pend = (ord.items || []).filter(i => !i.enviado_cocina).reduce((s, i) => s + (i.cantidad || 0), 0);
  if (pend > 0) return Pages.pedido._ofrecerEnviar(ordenId, pend, null);
  Pages.pedido._abrirParcial(ordenId, null);
};

Pages.pedido._ofrecerEnviar = function(ordenId, pend, estado) {
  const ov = UI.modal({
    title: 'Hay productos sin enviar', size: 'modal-sm', cierre: 'fuera',
    body: `<p style="color:var(--text2);line-height:1.5">${pend ? `${pend} unidad${pend !== 1 ? 'es' : ''} todavía no ${pend !== 1 ? 'se enviaron' : 'se envió'} a cocina/barra.` : 'Hay productos elegidos que todavía no se enviaron a cocina/barra.'}
           Para cobrar una parte de la mesa, primero se envían (sale la comanda como con el botón Cocina).</p>`,
    footer: `<button class="btn btn-ghost" data-pp="volver">Volver</button>
             <button class="btn btn-primary" data-pp="enviar">${UI.icons.send} Enviar y seguir</button>`
  });
  ov.querySelector('[data-pp="volver"]').onclick = () => UI.closeModal(ov);
  ov.querySelector('[data-pp="enviar"]').onclick = async e => {
    e.currentTarget.disabled = true;
    const seguir = () => {
      if (!Pages.pedido._puedeParcial(Pages.pedido._orden)) { UI.toast('La mesa cambió: ya no alcanza para un cobro parcial', 'warn'); return; }
      Pages.pedido._abrirParcial(ordenId, estado);
    };
    const ok = await Pages.pedido.enviarCocina(ordenId, seguir);   // si la comanda no sale: aviso con «Reintentar»
    UI.closeModal(ov);
    if (!ok) return;
    seguir();
  };
};

/* estado (opcional): lo que ya se había cargado {sel:{base:n}, descuento, medio, nombre, obs} */
Pages.pedido._abrirParcial = function(ordenId, estado) {
  const sym = App.config().moneda || '$';
  const medios = UI.mediosActivos();
  const st = Object.assign({ sel: {}, descuento: '', modo: '$', medio: medios[0], nombre: '', obs: '' }, estado || {});
  if (!medios.includes(st.medio)) st.medio = medios[0];
  const ov = UI.modal({
    title: 'Cobro parcial', size: 'modal-md pp-modal',
    body: `
      <p class="pp-ayuda">Elegí lo que se paga ahora. El resto queda en la mesa.</p>
      <div class="pp-lista" id="pp-lista"></div>
      <div class="pp-todo-aviso" id="pp-todo-aviso" style="display:none">Elegiste todo lo que queda en la mesa: se cobra con el cobro normal.</div>
      <div class="pp-campos">
        <div class="form-group"><label>Medio de pago</label>
          <div class="pago-tabs pp-medios">${medios.map(m => `<div class="pago-tab${m === st.medio ? ' active' : ''}" data-pago="${m}">${UI.medioNombre(m)}</div>`).join('')}</div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Descuento (opcional)${Pages.pedido._topeEtq(Pages.pedido._topeDesc())}</label>
            <div class="desc-fila">${Pages.pedido._segHtml('pp', st.modo)}
              <input class="form-control" id="pp-desc" type="number" step="0.01" min="0" placeholder="${st.modo === '%' ? '0' : '0.00'}" value="${UI.fmt.esc(st.descuento)}"></div>
            <div class="desc-eq" id="pp-desc-eq"></div></div>
          <div class="form-group"><label>Nombre (opcional)</label>
            <input class="form-control" id="pp-nombre" maxlength="60" placeholder="Quién paga, ej.: Raúl" value="${UI.fmt.esc(st.nombre)}"></div>
        </div>
        <div class="form-group" style="margin-bottom:0"><label>Observaciones</label>
          <input class="form-control" id="pp-obs" maxlength="300" placeholder="Opcional" value="${UI.fmt.esc(st.obs)}"></div>
      </div>`,
    footer: `<div class="pp-totales">
               <div class="pp-linea"><span>Subtotal</span><span id="pp-sub">${UI.money(0, sym)}</span></div>
               <div class="pp-linea" id="pp-desc-l" style="display:none"><span>Descuento</span><span id="pp-desc-v"></span></div>
               <div class="pp-total"><span>Total</span><span id="pp-total">${UI.money(0, sym)}</span></div>
             </div>
             <div class="pp-botones">
               <button class="btn btn-ghost" data-pp="cancelar">Cancelar</button>
               <button class="btn btn-success" id="pp-confirmar" disabled>${UI.icons.check} <span id="pp-confirmar-txt">Confirmar cobro parcial</span></button>
             </div>`
  });
  ov._pp = { ordenId, st };
  ov.querySelector('[data-pp="cancelar"]').onclick = () => UI.closeModal(ov);
  ov.querySelectorAll('.pp-medios .pago-tab').forEach(t => t.onclick = () => {
    ov.querySelectorAll('.pp-medios .pago-tab').forEach(x => x.classList.toggle('active', x === t));
    st.medio = t.dataset.pago;
  });
  ov.querySelector('#pp-desc').oninput = () => Pages.pedido._ppTotales(ov);
  Pages.pedido._descModo(ov.querySelector('#pp-desc-modo'), ov.querySelector('#pp-desc'), () => Pages.pedido._ppTotales(ov));
  ov.querySelector('#pp-confirmar').onclick = () => Pages.pedido._ppConfirmar(ov);
  Pages.pedido._ppLista(ov);
  return ov;
};

/* Dibuja la lista con los grupos de la orden actual, respetando lo elegido. */
Pages.pedido._ppLista = function(ov) {
  const sym = App.config().moneda || '$';
  const ord = Pages.pedido._orden || {};
  const st = ov._pp.st;
  const grupos = ord.grupos || [];
  const vivos = new Set(grupos.map(g => Pages.pedido._baseClave(g.clave)));
  for (const b of Object.keys(st.sel)) if (!vivos.has(b)) delete st.sel[b];
  grupos.forEach(g => { const b = Pages.pedido._baseClave(g.clave); if (st.sel[b] > g.cantidad) st.sel[b] = g.cantidad; });
  ov._pp.grupos = grupos;
  ov.querySelector('#pp-lista').innerHTML = grupos.map((g, i) => {
    const b = Pages.pedido._baseClave(g.clave), n = st.sel[b] || 0;
    return `<div class="pp-item${n ? ' sel' : ''}" data-i="${i}">
      <div class="pp-info">
        <div class="pp-nom">${UI.fmt.esc(g.nombre)}</div>
        ${g.notas ? `<div class="pp-nota">📝 ${UI.fmt.esc(g.notas)}</div>` : ''}
        <div class="pp-precio">${UI.money(g.precio, sym)} c/u</div>
      </div>
      <div class="pp-ctrl">
        <button type="button" class="pp-btn" data-acc="-" aria-label="Menos" ${n ? '' : 'disabled'}>−</button>
        <span class="pp-cant"><b>${n}</b><span class="pp-de"> / ${g.cantidad}</span></span>
        <button type="button" class="pp-btn" data-acc="+" aria-label="Más" ${n < g.cantidad ? '' : 'disabled'}>+</button>
        <button type="button" class="pp-btn pp-btn-todo" data-acc="todo" ${n < g.cantidad ? '' : 'disabled'}>Todo</button>
      </div>
      <div class="pp-imp">${UI.money(n * g.precio, sym)}</div>
    </div>`;
  }).join('') || '<div class="empty-state" style="padding:16px"><p>La mesa no tiene productos</p></div>';
  ov.querySelectorAll('.pp-item').forEach(row => {
    const g = grupos[+row.dataset.i], b = Pages.pedido._baseClave(g.clave);
    row.querySelectorAll('.pp-btn').forEach(btn => btn.onclick = () => {
      const n = st.sel[b] || 0, acc = btn.dataset.acc;
      st.sel[b] = acc === '+' ? Math.min(g.cantidad, n + 1) : acc === '-' ? Math.max(0, n - 1) : g.cantidad;
      if (!st.sel[b]) delete st.sel[b];
      Pages.pedido._ppLista(ov);
    });
  });
  Pages.pedido._ppTotales(ov);
};

Pages.pedido._ppCalculo = function(ov) {
  const st = ov._pp.st, grupos = ov._pp.grupos || [];
  let sub = 0, uds = 0, total_uds = 0;
  const items = [];
  for (const g of grupos) {
    total_uds += g.cantidad;
    const n = st.sel[Pages.pedido._baseClave(g.clave)] || 0;
    if (n > 0) { items.push({ clave: g.clave, cantidad: n }); sub += n * g.precio; uds += n; }
  }
  sub = Math.round(sub * 100) / 100;
  const raw = ov.querySelector('#pp-desc').value;
  const modo = Pages.pedido._modoDe(ov.querySelector('#pp-desc-modo'));
  const tope = Pages.pedido._topeDesc(), subC = Pages.pedido._cent(sub);   // el tope, sobre lo elegido
  if (modo === '%') {
    // % sobre lo elegido, en centavos enteros (como el servidor)
    const d = Pages.pedido._descCalc(subC, '%', raw);
    return { items, sub, uds, todo: uds > 0 && uds >= total_uds, modo, ok: d.ok, pct: d.pct, body: d.body,
             desc: Pages.pedido._pesos(d.desc), total: Pages.pedido._pesos(Math.max(0, subC - d.desc)),
             tope, excede: Pages.pedido._excedeTope(tope, '%', d.ok, d.desc, d.pct, subC) };
  }
  const desc = raw === '' ? 0 : parseFloat(raw), ok = desc >= 0 && desc <= sub;
  return { items, sub, uds, todo: uds > 0 && uds >= total_uds, modo, ok, pct: null, body: desc || 0,
           desc, total: Math.round(Math.max(0, sub - (desc || 0)) * 100) / 100,
           tope, excede: Pages.pedido._excedeTope(tope, '$', ok, Pages.pedido._cent(desc), null, subC) };
};

Pages.pedido._ppTotales = function(ov) {
  const sym = App.config().moneda || '$';
  const c = Pages.pedido._ppCalculo(ov);
  ov.querySelector('#pp-sub').textContent = UI.money(c.sub, sym);
  const descL = ov.querySelector('#pp-desc-l');
  descL.style.display = c.desc > 0 ? '' : 'none';
  descL.firstElementChild.textContent = c.pct ? `Descuento ${Pages.pedido._pctTxt(c.pct)}%` : 'Descuento';
  Pages.pedido._descEq(ov.querySelector('#pp-desc-eq'), c.tope === null
    ? { modo: c.modo, ok: c.ok, pct: c.pct, desc: Pages.pedido._cent(c.desc) }
    : { modo: c.modo, ok: c.ok, pct: c.pct, desc: Pages.pedido._cent(c.desc), sub: Pages.pedido._cent(c.sub), tope: c.tope, excede: c.excede }, sym);
  ov.querySelector('#pp-desc-v').textContent = '- ' + UI.money(c.desc || 0, sym);
  ov.querySelector('#pp-total').textContent = UI.money(c.total, sym);
  // D1: con todo elegido no hay parcial: se ofrece «Cobrar mesa completa» (cobro normal)
  ov.querySelector('#pp-todo-aviso').style.display = c.todo ? '' : 'none';
  ov.querySelector('#pp-confirmar-txt').textContent = c.todo ? 'Cobrar mesa completa' : 'Confirmar cobro parcial';
  ov.querySelector('#pp-confirmar').disabled = c.uds === 0;
};

Pages.pedido._ppEstado = function(ov) {
  const st = ov._pp.st;
  st.descuento = ov.querySelector('#pp-desc').value;
  st.modo = Pages.pedido._modoDe(ov.querySelector('#pp-desc-modo'));
  st.nombre = ov.querySelector('#pp-nombre').value;
  st.obs = ov.querySelector('#pp-obs').value;
  return st;
};

Pages.pedido._ppConfirmar = async function(ov) {
  const sym = App.config().moneda || '$';
  const { ordenId } = ov._pp;
  const st = Pages.pedido._ppEstado(ov);
  const c = Pages.pedido._ppCalculo(ov);
  if (!c.uds) return;
  if (c.excede) { UI.toast(Pages.pedido._msgTope(c.tope), 'error'); return; }
  if (c.modo === '%' && !c.ok) { UI.toast(Pages.pedido._MSG_PCT, 'error'); return; }
  if (c.modo === '$' && (!(c.desc >= 0) || c.desc > c.sub)) {
    UI.toast(`El descuento tiene que estar entre ${UI.money(0, sym)} y el subtotal elegido (${UI.money(c.sub, sym)})`, 'error'); return;
  }
  if (c.todo) return Pages.pedido._cobrarCompletoDesde(ov);
  const btn = ov.querySelector('#pp-confirmar');
  btn.disabled = true;
  try {
    const r = await API.post(`/api/ordenes/${ordenId}/cobrar-parcial`, {
      items: c.items, descuento: c.body, forma_pago: st.medio,
      nombre: st.nombre.trim(), observaciones: st.obs.trim(), total_visto: c.total });
    UI.closeModal(ov);
    UI.toast(`Cobrado ${r.etiqueta}: ${UI.money(r.total, sym)} ✓`, 'ok', 3000);
    // Ticket del parcial («Orden #N · Parcial k»), como el de Cobrar. Se queda en la mesa con el resto.
    API.post(`/api/ordenes/${r.orden_id}/imprimir-ticket`).catch(() => {});
    const ord = await Pages.pedido._recargar();
    if (!ord) App.navigate('mesas');
  } catch (e) {
    btn.disabled = false;
    const d = e.data || {};
    if (e.status === 400 && d.todo) {
      // Otro quitó productos mientras tanto: lo elegido ya es todo lo que queda
      await Pages.pedido._ppRefrescar(ov, 'Ya no queda nada más en la mesa: podés cobrarla completa');
      return;
    }
    if (e.status === 409 && d.pendientes) {
      UI.closeModal(ov);
      Pages.pedido._ofrecerEnviar(ordenId, 0, st);
      return;
    }
    if (e.status === 409 && /probá de nuevo/.test(e.message || '')) { UI.toast(e.message, 'warn'); return; }
    if (e.status === 409 && /cambió/.test(e.message || '')) {
      await Pages.pedido._ppRefrescar(ov, 'La mesa cambió mientras elegías: revisá lo elegido');
      return;
    }
    if (Pages.pedido._topeDelServidor(e, ov, 'pp')) { Pages.pedido._ppTotales(ov); UI.toast(e.message, 'error', 4500); return; }
    if (e.status === 409 || e.status === 404) {
      // La mesa ya no está abierta (la cobró o la canceló otro usuario)
      UI.closeModal(ov);
      UI.toast(e.message, 'error', 4500);
      const ord = await Pages.pedido._recargar().catch(() => null);
      if (!ord) App.navigate('mesas');
      return;
    }
    UI.toast(e.message, 'error');
  }
};

/* Recarga los grupos (la mesa cambió) sin perder lo elegido ni lo escrito. */
Pages.pedido._ppRefrescar = async function(ov, aviso) {
  Pages.pedido._ppEstado(ov);
  let ord = null;
  try { ord = await Pages.pedido._recargar(); } catch (e) { UI.toast(e.message, 'error'); return; }
  if (!ord) { UI.closeModal(ov); UI.toast('La mesa ya no está abierta', 'error'); App.navigate('mesas'); return; }
  if (!Pages.pedido._puedeParcial(ord)) { UI.closeModal(ov); UI.toast('La mesa cambió: ya no alcanza para un cobro parcial', 'warn'); return; }
  Pages.pedido._ppLista(ov);
  UI.toast(aviso, 'warn', 4000);
};

/* D1: todo elegido -> cobro normal con lo ya cargado (medio, descuento, observaciones;
   el nombre pasa a ser la referencia de la mesa). Después, como «Cobrar». */
Pages.pedido._cobrarCompletoDesde = async function(ov) {
  const sym = App.config().moneda || '$';
  const { ordenId } = ov._pp;
  const st = Pages.pedido._ppEstado(ov);
  const c = Pages.pedido._ppCalculo(ov);
  const btn = ov.querySelector('#pp-confirmar');
  btn.disabled = true;
  try {
    const nombre = st.nombre.trim();
    if (nombre && nombre !== (Pages.pedido._ref || '') && !Pages.pedido._esInd) {
      await API.put(`/api/ordenes/${ordenId}/referencia`, { referencia: nombre });
      Pages.pedido._ref = nombre;
    }
    await API.post(`/api/ordenes/${ordenId}/cobrar`, { descuento: c.body, forma_pago: st.medio, observaciones: st.obs.trim(),
                                                       total_visto: c.total });
    UI.closeAllModals();
    UI.toast(`${Pages.pedido._Que()} cobrada ✓ ${UI.money(c.total, sym)}`, 'ok', 2500);
    API.post(`/api/ordenes/${ordenId}/imprimir-ticket`).catch(() => {});
    setTimeout(() => App.navigate('mesas'), 500);
  } catch (e) {
    btn.disabled = false;
    if (Pages.pedido._topeDelServidor(e, ov, 'pp')) { Pages.pedido._ppTotales(ov); UI.toast(e.message, 'error', 4500); return; }
    if (e.status === 409) {
      UI.closeModal(ov); UI.toast(e.message, 'error', 4500);
      const ord = await Pages.pedido._recargar().catch(() => null);
      if (!ord) App.navigate('mesas');
      return;
    }
    UI.toast(e.message, 'error');
  }
};
