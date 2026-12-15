/* pages/pedido.js */

Pages.pedido = async function(mesaId, ordenId) {
  App.setActivePage('pedido');   // evita que el poll de mesas sobreescriba el contenido

  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');
  const sym     = App.config().moneda || '$';

  document.getElementById('page-title').textContent = 'Cargando...';

  try {
    const [mesas, cats, orden] = await Promise.all([
      API.get('/api/mesas'),
      API.get('/api/productos/categorias'),
      API.get(`/api/ordenes/mesa/${mesaId}`)
    ]);

    const mesa = mesas.find(m => m.id == mesaId) || { nombre: 'Mesa', numero: mesaId };
    document.getElementById('page-title').textContent = mesa.nombre || `Mesa ${mesa.numero}`;

    const ref = orden?.referencia || '';
    Pages.pedido._ref = ref;
    hdrAct.innerHTML = `
      <button class="btn btn-ghost btn-sm" onclick="App.navigate('mesas')">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg> Volver
      </button>
      ${orden ? `
        <button class="btn btn-ghost btn-sm" onclick="Pages.mesas.editarReferencia(${orden.id})">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          <span id="pedido-ref-label">${ref ? UI.fmt.esc(ref) : 'Sin referencia'}</span>
        </button>
        <button class="btn btn-ghost btn-sm" onclick="Pages.pedido.imprimirPreTicket(${orden.id})">${UI.icons.print} Pre-Ticket</button>
        <button class="btn btn-primary btn-sm" onclick="Pages.pedido.cobrar(${orden.id})">${UI.icons.cash} Cobrar</button>
      ` : ''}
    `;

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

      panel.innerHTML = `<div class="orden-panel">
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
          ${desc > 0 ? `<div class="orden-subtotal"><span>Subtotal</span><span>${UI.money(sub,sym)}</span></div>
            <div class="orden-subtotal"><span>Descuento</span><span>- ${UI.money(desc,sym)}</span></div>` : ''}
          <div class="orden-total"><span>Total</span><span>${UI.money(total,sym)}</span></div>
          <div class="orden-actions">
            <button class="btn btn-ghost" onclick="Pages.pedido.imprimirPreTicket(${ord.id})">${UI.icons.print} Pre-Ticket</button>
            <button class="btn btn-primary" onclick="Pages.pedido.cobrar(${ord.id})">${UI.icons.cash} Cobrar</button>
          </div>
          ${Pages.pedido._puedeCancelar(ord) ? `<button class="btn btn-ghost btn-sm" id="btn-cancelar-mesa" style="color:var(--red);margin-top:8px;width:100%"
              onclick="Pages.pedido.cancelarMesa(${ord.id})">Cancelar mesa</button>` : ''}
          ${Pages.pedido._puedeLiberar(ord) ? `<button class="btn btn-ghost btn-sm" id="btn-liberar-mesa" style="margin-top:8px;width:100%"
              onclick="Pages.pedido.liberarMesa(${ord.id})">Liberar mesa</button>` : ''}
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
    UI.toast('Mesa liberada', 'success');
    App.navigate('mesas');
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.pedido.cancelarMesa = function(ordenId) {
  const sym = App.config().moneda || '$';
  const ord = Pages.pedido._orden || {};
  UI.modal({
    title: 'Cancelar mesa', size: 'modal-sm',
    body: `<p style="color:var(--text2);margin-bottom:10px">La mesa se cierra <b>sin cobrar</b> (${UI.money(ord.total || 0, sym)}):
             no cuenta en las ventas, queda registrada con el motivo y el dueño la ve en "Mesas anuladas".</p>
           <div class="form-group"><label>Motivo *</label><input class="form-control" id="cm-motivo" maxlength="300"
             placeholder="Ej.: se fueron sin pagar, mesa cargada por error"></div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Volver</button>
             <button class="btn btn-danger" onclick="Pages.pedido._confirmarCancelar(${ordenId})">Cancelar mesa</button>`
  });
  setTimeout(() => document.getElementById('cm-motivo')?.focus(), 100);
};

Pages.pedido._confirmarCancelar = async function(ordenId) {
  const motivo = String(document.getElementById('cm-motivo')?.value || '').trim();
  if (!motivo) return UI.toast('Indicá el motivo', 'warn');
  try {
    await API.post(`/api/ordenes/${ordenId}/anular`, { motivo });
    UI.closeAllModals();
    UI.toast('Mesa cancelada', 'success');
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

Pages.pedido.changeQty = async function(itemId, delta, ordenId, mesaId) {
  try {
    await API.put(`/api/ordenes/item/${itemId}`, { delta });
    const ord = await API.get(`/api/ordenes/mesa/${mesaId}`);
    Pages.pedido._renderOrden(ord);
  } catch(e) { UI.toast(e.message,'error'); }
};

Pages.pedido.delItem = async function(itemId, ordenId, mesaId) {
  try {
    await API.del(`/api/ordenes/item/${itemId}`);
    const ord = await API.get(`/api/ordenes/mesa/${mesaId}`);
    Pages.pedido._renderOrden(ord);
  } catch(e) { UI.toast(e.message,'error'); }
};

Pages.pedido.enviarCocina = async function(ordenId) {
  try {
    await Pages.pedido.imprimirComanda(ordenId, false);
    await API.post(`/api/ordenes/${ordenId}/enviar-cocina`, {});
    UI.toast('Enviado a cocina');
    const mesaId = Pages.pedido._mesaId;
    const ord = await API.get(`/api/ordenes/mesa/${mesaId}`);
    Pages.pedido._renderOrden(ord);
  } catch(e) { UI.toast(e.message,'error'); }
};

Pages.pedido.imprimirComanda = async function(ordenId, todos = false) {
  try {
    const res = await API.post(`/api/ordenes/${ordenId}/imprimir-comanda`, { todos });
    if (!res.skipped) UI.toast('Comanda enviada a cocina', 'ok', 1500);
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.pedido.imprimirPreTicket = async function(ordenId) {
  try {
    await API.post(`/api/ordenes/${ordenId}/imprimir-ticket`);
    UI.toast('Pre-Ticket enviado', 'ok', 1500);
  } catch(e) { UI.toast(e.message, 'error'); }
};

/* ── Cobrar ────────────────────────────────────────────── */
Pages.pedido.cobrar = function(ordenId) {
  const sym = App.config().moneda || '$';
  const ord = Pages.pedido._orden;
  if (!ord) return;
  if (!(ord.items || []).some(i => (i.cantidad || 0) > 0)) { UI.toast('La mesa no tiene productos: liberala', 'warn'); return; }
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
          <div style="font-size:32px;font-weight:700;color:var(--amber);font-family:var(--mono)">${UI.money(ord.total, sym)}</div>
        </div>
        <div class="form-group"><label>Monto recibido</label>
          <input class="form-control" id="cobro-recibido" type="number" step="0.01" placeholder="${ord.total}" oninput="calcVuelto()">
        </div>
        <div id="cobro-vuelto" style="font-size:15px;color:var(--green);font-weight:600;display:none">Vuelto: <span id="vuelto-val"></span></div>
        <div class="form-group"><label>Descuento (opcional)</label>
          <input class="form-control" id="cobro-desc" type="number" step="0.01" min="0" placeholder="0.00" oninput="calcDesc()">
        </div>
        <div id="cobro-total-final" style="font-size:13px;color:var(--text2)"></div>
      </div>
      <div style="display:${medios.length >= 2 ? 'flex' : 'none'};align-items:center;gap:8px;margin:12px 0 8px">
        <input type="checkbox" id="cobro-split" onchange="toggleSplit(this.checked,${ord.total})">
        <label for="cobro-split" style="margin:0;cursor:pointer;color:var(--text2);font-size:14px">Pago dividido (dos métodos)</label>
      </div>
      <div id="cobro-split-row" style="display:none;background:var(--bg3);padding:12px;border-radius:var(--radius);gap:10px;flex-direction:column">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <div class="form-group" style="margin:0"><label style="font-size:12px">Método 2</label>
            <select class="form-control" id="cobro-m2">${opts2}</select>
          </div>
          <div class="form-group" style="margin:0"><label style="font-size:12px">Monto método 2</label>
            <input class="form-control font-mono" type="number" step="0.01" id="cobro-mm2" placeholder="0.00"
                   oninput="document.getElementById('cobro-mm2-resto').textContent='Método 1: '+UI.money(Math.max(0,${ord.total}-parseFloat(this.value||0)),'${sym}')">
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
  setTimeout(() => document.getElementById('cobro-recibido')?.focus(), 100);
};

window.selectPago = function(el) {
  document.querySelectorAll('.pago-tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
};

window.toggleSplit = function(on, total) {
  const row = document.getElementById('cobro-split-row');
  if (!row) return;
  row.style.display = on ? 'flex' : 'none';
  if (on) {
    document.getElementById('cobro-mm2').value = '';
    document.getElementById('cobro-mm2-resto').textContent = 'Método 1: ' + UI.money(total, App.config().moneda || '$');
    document.getElementById('cobro-recibido').closest('.form-group').style.display = 'none';
    document.getElementById('cobro-vuelto').style.display = 'none';
  } else {
    document.getElementById('cobro-recibido').closest('.form-group').style.display = '';
  }
};

window.calcVuelto = function() {
  const total    = Pages.pedido._orden?.total || 0;
  const recibido = parseFloat(document.getElementById('cobro-recibido').value) || 0;
  const sym      = App.config().moneda || '$';
  const vueltoEl = document.getElementById('cobro-vuelto');
  const vueltoV  = document.getElementById('vuelto-val');
  if (recibido > 0) {
    const v = recibido - total;
    vueltoEl.style.display = 'block';
    vueltoV.textContent    = UI.money(Math.abs(v), sym);
    vueltoEl.style.color   = v >= 0 ? 'var(--green)' : 'var(--red)';
    vueltoEl.textContent   = '';
    vueltoEl.appendChild(document.createTextNode(v >= 0 ? 'Vuelto: ' : 'Falta: '));
    vueltoEl.appendChild(vueltoV);
  } else { vueltoEl.style.display = 'none'; }
};

window.calcDesc = function() {
  const total = Pages.pedido._orden?.total || 0;
  const desc  = parseFloat(document.getElementById('cobro-desc').value) || 0;
  const sym   = App.config().moneda || '$';
  const el    = document.getElementById('cobro-total-final');
  if (desc > 0) el.textContent = `Total con descuento: ${UI.money(total - desc, sym)}`;
  else el.textContent = '';
};

Pages.pedido._confirmarCobro = async function(ordenId) {
  const formaPago = document.querySelector('.pago-tab.active')?.dataset.pago || UI.mediosActivos()[0];
  const descuento = parseFloat(document.getElementById('cobro-desc').value) || 0;
  const obs       = document.getElementById('cobro-obs').value;
  const split     = document.getElementById('cobro-split')?.checked;
  const subtotal  = Pages.pedido._orden?.subtotal || 0;
  if (descuento < 0 || descuento > subtotal) {
    UI.toast(`El descuento tiene que estar entre ${UI.money(0, App.config().moneda || '$')} y el subtotal (${UI.money(subtotal, App.config().moneda || '$')})`, 'error');
    return;
  }
  let   fp2 = '', mp2 = 0;
  if (split) {
    fp2 = document.getElementById('cobro-m2')?.value || '';
    mp2 = parseFloat(document.getElementById('cobro-mm2')?.value || 0);
    if (mp2 <= 0) { UI.toast('Ingresá el monto del segundo método', 'error'); return; }
    const ord = Pages.pedido._orden;
    const totalFinal = Math.max(0, (ord?.total || 0) - descuento);
    if (mp2 >= totalFinal) { UI.toast('El segundo monto debe ser menor al total', 'error'); return; }
    if (fp2 === formaPago) { UI.toast('Los dos métodos deben ser diferentes', 'error'); return; }
  }
  try {
    // El servidor cobra y marca enviados los pendientes en el mismo paso (atómico).
    await API.post(`/api/ordenes/${ordenId}/cobrar`, { descuento, forma_pago: formaPago, forma_pago2: fp2, monto_pago2: mp2, observaciones: obs });
    UI.closeAllModals();
    UI.toast('Mesa cobrada ✓', 'ok', 2500);
    API.post(`/api/ordenes/${ordenId}/imprimir-ticket`).catch(() => {});
    setTimeout(() => App.navigate('mesas'), 500);
  } catch(e) { UI.toast(e.message,'error'); }
};
