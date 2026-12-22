/* pages/delivery.js */

Pages.delivery = async function() {
  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');
  const sym     = App.config().moneda || '$';

  if (!App.cajaAbierta()) return Pages._cajaCerrada(content, hdrAct);

  hdrAct.innerHTML = `
    <button class="btn btn-ghost btn-sm" onclick="Pages.delivery()">${UI.icons.reload}</button>
    <button class="btn btn-primary btn-sm" onclick="Pages.delivery.nuevo()">${UI.icons.plus} Nuevo Pedido</button>
  `;
  content.style.overflow = '';
  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;

  try {
    const pedidos   = await API.get('/api/delivery');
    const pendientes = pedidos.filter(p => p.estado === 'pendiente');

    if (pendientes.length === 0) {
      content.innerHTML = `<div class="empty-state">
        <div class="empty-icon">🛵</div>
        <p>Sin pedidos delivery pendientes hoy</p>
        <button class="btn btn-primary" style="margin-top:16px" onclick="Pages.delivery.nuevo()">${UI.icons.plus} Nuevo Pedido</button>
      </div>`;
      return;
    }

    content.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(380px,1fr));gap:16px">
      ${pendientes.map(p => Pages.delivery._card(p, sym)).join('')}
    </div>`;
  } catch(e) {
    content.innerHTML = `<div class="empty-state"><p class="text-red">${UI.fmt.esc(e.message)}</p></div>`;
  }
};

Pages.delivery._timeBadge = function(p) {
  const hora_entrega = p.hora_entrega;
  const diff = Math.round((UI.etaDelivery(p) - new Date()) / 60000);
  if (diff < 0)
    return `<span class="badge badge-red">⚠ ${Math.abs(diff)}min tarde</span>`;
  if (diff <= 30)
    return `<span class="badge badge-amber">⏰ ${diff}min</span>`;
  return `<span class="badge badge-green">⏰ ${hora_entrega}</span>`;
};

Pages.delivery._card = function(p, sym) {
  const items = p.items || [];
  const total = parseFloat(p.total || 0);
  const itemsHtml = items.length === 0
    ? '<div class="text-muted text-sm" style="padding:4px 0">Sin ítems aún — agregá productos</div>'
    : items.map(it => `
        <div style="display:flex;justify-content:space-between;align-items:baseline;font-size:13px;padding:3px 0;gap:8px">
          <div style="flex:1;min-width:0">
            <span class="font-bold">${it.cantidad}x</span> ${UI.fmt.esc(it.nombre_snapshot)}
            ${it.notas ? `<span class="text-muted"> · ${UI.fmt.esc(it.notas)}</span>` : ''}
          </div>
          <span class="font-mono" style="white-space:nowrap">${UI.money(it.cantidad * it.precio_snapshot, sym)}</span>
          <button class="btn btn-icon" style="padding:2px;color:var(--text3)" onclick="Pages.delivery._delItem(${it.id},${p.id})">${UI.icons.trash}</button>
        </div>`).join('');

  return `<div class="card" id="delivery-card-${p.id}">
    <div class="card-header">
      <div>
        <span class="font-bold" style="font-size:15px">Pedido #${p.id}</span>
        <span style="margin-left:8px;color:var(--text2)">${UI.fmt.esc(p.nombre)}</span>
      </div>
      ${Pages.delivery._timeBadge(p)}
    </div>
    <div style="padding:0 16px 8px;display:flex;flex-direction:column;gap:4px">
      ${p.direccion ? `<div class="text-sm">📍 ${UI.fmt.esc(p.direccion)}</div>` : ''}
      ${p.telefono  ? `<div class="text-sm">📞 ${UI.fmt.esc(p.telefono)}</div>`  : ''}
      ${p.observaciones ? `<div class="text-sm text-muted">📝 ${UI.fmt.esc(p.observaciones)}</div>` : ''}
      <div style="margin:10px 0;border-top:1px solid var(--border);padding-top:8px">
        ${itemsHtml}
      </div>
      ${items.length > 0 ? `
        <div style="display:flex;justify-content:space-between;font-weight:700;font-size:15px;border-top:1px solid var(--border);padding-top:6px;margin-top:2px">
          <span>Total</span>
          <span class="font-mono" style="color:var(--amber)">${UI.money(total, sym)}</span>
        </div>` : ''}
      <div class="text-sm" style="margin-top:4px;color:var(--text2)">
        💳 ${p.forma_pago.charAt(0).toUpperCase() + p.forma_pago.slice(1)}
      </div>
    </div>
    <div style="padding:0 16px 16px;display:flex;gap:8px;flex-wrap:wrap;border-top:1px solid var(--border);padding-top:12px;margin-top:4px">
      <button class="btn btn-ghost btn-sm" onclick="Pages.delivery.addItem(${p.id})">${UI.icons.plus} Ítem</button>
      <button class="btn btn-ghost btn-sm" onclick="Pages.delivery.editar(${p.id})">${UI.icons.edit}</button>
      <button class="btn btn-ghost btn-sm" onclick="Pages.delivery.imprimirComanda(${p.id})">${UI.icons.print} Comanda</button>
      <button class="btn btn-success btn-sm" onclick="Pages.delivery.entregar(${p.id},${UI.fmt.jsArg((p.nombre||''))})">${UI.icons.check} Entregar</button>
      ${['caja', 'admin', 'owner'].includes((App.user() || {}).rol) ? `<button class="btn btn-ghost btn-sm" style="color:var(--red);margin-left:auto" title="Cancelar pedido (con motivo)" onclick="Pages.delivery.cancelar(${p.id})">${UI.icons.trash}</button>` : ''}
    </div>
  </div>`;
};

/* ── Nuevo pedido (con selector de ítems inline) ─────────── */
Pages.delivery.nuevo = async function() {
  const sym = App.config().moneda || '$';
  const now = new Date(); now.setMinutes(now.getMinutes() + 60);
  const hh  = String(now.getHours()).padStart(2,'0');
  const mm  = String(now.getMinutes() < 30 ? 0 : 30).padStart(2,'0');

  content_loading: {
    const content = document.getElementById('content');
    const hdrAct  = document.getElementById('header-actions');
    hdrAct.innerHTML  = `<button class="btn btn-ghost btn-sm" onclick="Pages.delivery()">← Volver</button>`;
    content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;
  }

  const [cats, prods] = await Promise.all([
    API.get('/api/productos/categorias'),
    API.get('/api/productos')
  ]);

  Pages.delivery._nuevo_ctx = { items: [] };

  const content = document.getElementById('content');
  content.style.overflow = 'auto';

  content.innerHTML = `
    <div style="display:grid;grid-template-columns:1fr 320px;gap:16px;max-width:1100px;align-items:start">

      <!-- Izquierda: datos + productos -->
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="card">
          <div class="card-header"><div class="card-title">Datos del pedido</div></div>
          <div style="padding:0 16px 16px;display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div class="form-group"><label>Nombre *</label><input class="form-control" id="dv-nombre" placeholder="Juan García" autocomplete="off"></div>
            <div class="form-group"><label>Teléfono</label><input class="form-control" id="dv-tel" type="tel" placeholder="11 2345-6789"></div>
            <div class="form-group" style="grid-column:1/-1"><label>Dirección y referencia</label><input class="form-control" id="dv-dir" placeholder="Av. Corrientes 1234, Piso 3 — casa blanca con rejas grises"></div>
            <div class="form-group"><label>Hora de entrega *</label><input class="form-control" id="dv-hora" type="time" value="${hh}:${mm}"></div>
            <div class="form-group"><label>Forma de pago</label>
              <select class="form-control" id="dv-pago">${UI.mediosOptions(UI.mediosActivos()[0])}</select>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><div class="card-title">Productos</div></div>
          <div style="padding:0 16px 16px">
            <div id="dv-cat-tabs" class="cat-tabs" style="margin-bottom:12px"></div>
            <div id="dv-prod-grid" class="productos-grid"></div>
          </div>
        </div>
      </div>

      <!-- Derecha: resumen del pedido -->
      <div class="card" style="position:sticky;top:0">
        <div class="card-header"><div class="card-title">Pedido</div></div>
        <div id="dv-items-list" style="padding:0 16px;min-height:120px">
          <div class="text-muted text-sm" id="dv-items-empty" style="padding:16px 0">Agregá productos desde el catálogo</div>
        </div>
        <div id="dv-items-footer" style="display:none;padding:12px 16px;border-top:1px solid var(--border)">
          <div style="display:flex;justify-content:space-between;font-weight:700;font-size:16px;margin-bottom:12px">
            <span>Total</span><span id="dv-total" class="font-mono" style="color:var(--amber)"></span>
          </div>
          <button class="btn btn-primary w-full" style="justify-content:center" onclick="Pages.delivery._crear()">${UI.icons.check} Confirmar Pedido</button>
        </div>
        <div id="dv-items-footer-empty" style="padding:12px 16px;border-top:1px solid var(--border)">
          <button class="btn btn-primary w-full" style="justify-content:center;opacity:.5" onclick="Pages.delivery._crear()">${UI.icons.check} Confirmar Pedido</button>
        </div>
      </div>
    </div>`;

  // Categorías
  const tabsEl = document.getElementById('dv-cat-tabs');
  cats.forEach((cat, i) => {
    const btn = document.createElement('button');
    btn.className = `cat-tab${i === 0 ? ' active' : ''}`;
    btn.textContent = cat.nombre;
    btn.style.setProperty('--cat-color', cat.color);
    if (i === 0) btn.style.background = cat.color;
    btn.onclick = () => {
      tabsEl.querySelectorAll('.cat-tab').forEach(b => { b.classList.remove('active'); b.style.background = ''; });
      btn.classList.add('active'); btn.style.background = cat.color;
      catActiva = cat.id;
      renderProds(cat.id);
    };
    tabsEl.appendChild(btn);
  });
  let catActiva = cats[0]?.id, busq = '';
  UI.busca.on('dvnuevo', v => { busq = v; renderProds(catActiva); });
  tabsEl.insertAdjacentHTML('afterbegin', UI.busca.html('dvnuevo'));

  function renderProds(catId) {
    const grid = document.getElementById('dv-prod-grid');
    if (!grid) return;
    const r = UI.busca.filtrar(prods, busq, [catId]);
    const catProds = r ? r.lista : prods.filter(p => p.categoria_id == catId);
    grid.innerHTML = catProds.length === 0
      ? (r ? UI.busca.vacio(busq) : '<div class="empty-state" style="grid-column:1/-1;padding:20px"><p>Sin productos</p></div>')
      : catProds.map(p => `
          <button class="prod-btn" onclick="Pages.delivery._nuevoAddProd(${p.id})">
            ${p.imagen ? `<img class="prod-img" src="${UI.fmt.esc(p.imagen)}" loading="lazy">` : '<div class="prod-img-placeholder">🍽️</div>'}
            ${UI.busca.tag(p)}
            <div class="prod-info">
              ${r ? UI.busca.catTag(p) : ''}
              <div class="prod-name">${UI.fmt.esc(p.nombre)}</div>
              <div class="prod-price">${UI.fmt.etiquetaPrecio(p, sym)}</div>
            </div>
          </button>`).join('');
  }

  Pages.delivery._nuevo_prods = prods;
  if (cats.length) renderProds(cats[0].id);
  document.getElementById('dv-nombre')?.focus();
};

Pages.delivery._nuevoAddProd = async function(prodId) {
  const ctx  = Pages.delivery._nuevo_ctx;
  const prod = Pages.delivery._nuevo_prods.find(p => p.id === prodId);
  if (!prod) return;
  // Con varios formatos: selector (un toque); con uno o ninguno, directo.
  const pres = await UI.fmt.elegir(prod, App.config().moneda || '$');
  if (pres === undefined) return;
  const presId = pres ? pres.id : null;
  const existing = ctx.items.find(it => it.producto_id === prodId && (it.formato_id ?? null) === presId && !it.notas);
  if (existing) { existing.cantidad++; }
  else {
    // nombre y precio solo para mostrar el pedido: al guardar los calcula el servidor
    ctx.items.push({ producto_id: prodId, formato_id: presId,
                     nombre_snapshot: pres ? `${prod.nombre} – ${pres.nombre}` : prod.nombre,
                     precio_snapshot: pres ? pres.precio : prod.precio, cantidad: 1, notas: '' });
  }
  Pages.delivery._renderNuevoItems();
};

Pages.delivery._nuevoDelItem = function(idx) {
  Pages.delivery._nuevo_ctx.items.splice(idx, 1);
  Pages.delivery._renderNuevoItems();
};

Pages.delivery._nuevoChangeQty = function(idx, delta) {
  const ctx    = Pages.delivery._nuevo_ctx;
  const newQty = ctx.items[idx].cantidad + delta;
  if (newQty <= 0) ctx.items.splice(idx, 1);
  else             ctx.items[idx].cantidad = newQty;
  Pages.delivery._renderNuevoItems();
};

Pages.delivery._nuevoSetNota = function(idx, nota) {
  Pages.delivery._nuevo_ctx.items[idx].notas = nota;
};

Pages.delivery._renderNuevoItems = function() {
  const ctx  = Pages.delivery._nuevo_ctx;
  const sym  = App.config().moneda || '$';
  const list = document.getElementById('dv-items-list');
  const empty= document.getElementById('dv-items-empty');
  const foot = document.getElementById('dv-items-footer');
  const foot2= document.getElementById('dv-items-footer-empty');
  const totEl= document.getElementById('dv-total');
  if (!list) return;

  if (ctx.items.length === 0) {
    if (empty) empty.style.display = '';
    if (foot)  foot.style.display  = 'none';
    if (foot2) foot2.style.display = '';
    return;
  }
  if (empty) empty.style.display = 'none';
  if (foot)  foot.style.display  = '';
  if (foot2) foot2.style.display = 'none';

  const total = ctx.items.reduce((s, it) => s + it.cantidad * it.precio_snapshot, 0);
  if (totEl) totEl.textContent = UI.money(total, sym);

  list.innerHTML = ctx.items.map((it, i) => `
    <div style="padding:8px 0;border-bottom:1px solid var(--border)">
      <div style="display:flex;align-items:center;gap:6px">
        <button class="qty-btn" style="width:24px;height:24px;font-size:16px" onclick="Pages.delivery._nuevoChangeQty(${i},-1)">−</button>
        <span style="min-width:20px;text-align:center;font-weight:700">${it.cantidad}</span>
        <button class="qty-btn" style="width:24px;height:24px;font-size:16px" onclick="Pages.delivery._nuevoChangeQty(${i},+1)">+</button>
        <span style="flex:1;font-size:13px">${UI.fmt.esc(it.nombre_snapshot)}</span>
        <span class="font-mono text-sm">${UI.money(it.cantidad * it.precio_snapshot, sym)}</span>
        <button class="btn btn-icon" onclick="Pages.delivery._nuevoDelItem(${i})" style="color:var(--text3)">${UI.icons.trash}</button>
      </div>
      <input class="form-control" style="margin-top:4px;font-size:12px;height:28px" placeholder="Nota (sin sal, extra queso...)"
        value="${UI.fmt.esc(it.notas)}" oninput="Pages.delivery._nuevoSetNota(${i},this.value)">
    </div>`).join('');
};

Pages.delivery._crear = async function() {
  const nombre       = document.getElementById('dv-nombre')?.value.trim();
  const telefono     = document.getElementById('dv-tel')?.value.trim();
  const direccion    = document.getElementById('dv-dir')?.value.trim();
  const hora_entrega = document.getElementById('dv-hora')?.value;
  const forma_pago   = document.getElementById('dv-pago')?.value;
  const ctx          = Pages.delivery._nuevo_ctx || { items: [] };

  if (!nombre)       return UI.toast('Nombre requerido', 'warn');
  if (!hora_entrega) return UI.toast('Hora de entrega requerida', 'warn');

  try {
    const res = await API.post('/api/delivery', {
      nombre, telefono, direccion, hora_entrega, forma_pago,
      items: ctx.items
    });
    UI.toast(`Pedido #${res.id} creado`);
    Pages.delivery();
  } catch(e) { UI.toast(e.message, 'error'); }
};

/* ── Editar pedido ───────────────────────────────────────── */
Pages.delivery.editar = async function(pid) {
  const pedidos = await API.get('/api/delivery');
  const p = pedidos.find(x => x.id === pid); if (!p) return;
  UI.modal({
    title: `Editar Pedido #${pid}`, size: 'modal-md',
    body: `
      <div class="form-row">
        <div class="form-group"><label>Nombre *</label><input class="form-control" id="dv-nombre" value="${UI.fmt.esc(p.nombre)}"></div>
        <div class="form-group"><label>Teléfono</label><input class="form-control" id="dv-tel" value="${UI.fmt.esc(p.telefono||'')}"></div>
      </div>
      <div class="form-group"><label>Dirección</label><input class="form-control" id="dv-dir" value="${UI.fmt.esc(p.direccion||'')}"></div>
      <div class="form-row">
        <div class="form-group"><label>Hora de entrega *</label><input class="form-control" id="dv-hora" type="time" value="${p.hora_entrega}"></div>
        <div class="form-group"><label>Forma de pago</label>
          <select class="form-control" id="dv-pago">${UI.mediosOptions(p.forma_pago)}</select>
          ${UI.mediosActivos().includes(p.forma_pago) ? '' :
            `<div style="font-size:11px;color:var(--amber);margin-top:4px">${UI.medioNombre(p.forma_pago)} está desactivada: elegí otra forma de pago.</div>`}
        </div>
      </div>
      <div class="form-group"><label>Observaciones</label><input class="form-control" id="dv-obs" value="${UI.fmt.esc(p.observaciones||'')}"></div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.delivery._guardarEdicion(${pid})">Guardar</button>`
  });
};

Pages.delivery._guardarEdicion = async function(pid) {
  const nombre       = document.getElementById('dv-nombre').value.trim();
  const hora_entrega = document.getElementById('dv-hora').value;
  if (!nombre) return UI.toast('Nombre requerido','warn');
  try {
    await API.put(`/api/delivery/${pid}`, {
      nombre, telefono: document.getElementById('dv-tel').value.trim(),
      direccion: document.getElementById('dv-dir').value.trim(),
      hora_entrega, forma_pago: document.getElementById('dv-pago').value,
      observaciones: document.getElementById('dv-obs').value.trim()
    });
    UI.closeAllModals(); UI.toast('Pedido actualizado'); Pages.delivery();
  } catch(e) { UI.toast(e.message,'error'); }
};

/* ── Agregar ítem ────────────────────────────────────────── */
Pages.delivery._ctx = { pedidoId: null, prod: null, prods: [] };

Pages.delivery.addItem = async function(pedidoId) {
  const sym = App.config().moneda || '$';
  const [cats, prods] = await Promise.all([
    API.get('/api/productos/categorias'),
    API.get('/api/productos')
  ]);
  Pages.delivery._ctx = { pedidoId, prod: null, prods };

  const firstCat = cats[0]?.id;

  UI.modal({
    title: 'Agregar Ítem', size: 'modal-md', cierre: 'fuera',
    body: `
      <div id="dv-cat-tabs" class="cat-tabs" style="margin-bottom:12px"></div>
      <div id="dv-prod-grid" class="productos-grid" style="max-height:260px;overflow-y:auto"></div>
      <div id="dv-item-form" style="display:none;margin-top:12px;border-top:1px solid var(--border);padding-top:12px">
        <div id="dv-pres" class="form-group" style="display:none"></div>
        <div class="form-row">
          <div class="form-group"><label>Cantidad</label>
            <div style="display:flex;align-items:center;gap:8px">
              <button class="qty-btn" onclick="document.getElementById('dv-qty').value=Math.max(1,+document.getElementById('dv-qty').value-1)">−</button>
              <input class="form-control" id="dv-qty" type="number" min="1" value="1" style="text-align:center;max-width:60px;font-size:18px;font-weight:700">
              <button class="qty-btn" onclick="document.getElementById('dv-qty').value=+document.getElementById('dv-qty').value+1">+</button>
            </div>
          </div>
          <div class="form-group"><label>Nota (opcional)</label><input class="form-control" id="dv-nota" placeholder="Sin sal, extra..."></div>
        </div>
      </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" id="dv-add-btn" disabled onclick="Pages.delivery._confirmAdd()">Agregar</button>`
  });

  // Render tabs
  const tabsEl = document.getElementById('dv-cat-tabs');
  cats.forEach((cat, i) => {
    const btn = document.createElement('button');
    btn.className = `cat-tab${i === 0 ? ' active' : ''}`;
    btn.textContent = cat.nombre;
    btn.style.setProperty('--cat-color', cat.color);
    if (i === 0) btn.style.background = cat.color;
    btn.onclick = () => {
      tabsEl.querySelectorAll('.cat-tab').forEach(b => { b.classList.remove('active'); b.style.background=''; });
      btn.classList.add('active'); btn.style.background = cat.color;
      catActiva = cat.id;
      renderProds(cat.id);
    };
    tabsEl.appendChild(btn);
  });
  let catActiva = firstCat, busq = '';
  UI.busca.on('dvadd', v => { busq = v; renderProds(catActiva); });
  tabsEl.insertAdjacentHTML('afterbegin', UI.busca.html('dvadd'));

  function renderProds(catId) {
    const grid = document.getElementById('dv-prod-grid');
    if (!grid) return;
    const r = UI.busca.filtrar(prods, busq, [catId]);
    const catProds = r ? r.lista : prods.filter(p => p.categoria_id == catId);
    grid.innerHTML = catProds.length === 0
      ? (r ? UI.busca.vacio(busq) : '<div class="empty-state" style="grid-column:1/-1;padding:20px"><p>Sin productos</p></div>')
      : catProds.map(p => `
        <button class="prod-btn" data-pid="${p.id}" onclick="Pages.delivery._selectProd(${p.id})">
          ${p.imagen ? `<img class="prod-img" src="${UI.fmt.esc(p.imagen)}" loading="lazy">` : '<div class="prod-img-placeholder">🍽️</div>'}
          ${UI.busca.tag(p)}
          <div class="prod-info">
            ${r ? UI.busca.catTag(p) : ''}
            <div class="prod-name">${UI.fmt.esc(p.nombre)}</div>
            <div class="prod-price">${UI.fmt.etiquetaPrecio(p, sym)}</div>
          </div>
        </button>`).join('');
  }

  if (firstCat) renderProds(firstCat);
};

Pages.delivery._selectProd = function(prodId) {
  const ctx = Pages.delivery._ctx;
  ctx.prod  = ctx.prods.find(p => p.id === prodId);
  // Formato: botones grandes arriba de cantidad si el producto tiene varios
  const presBox = document.getElementById('dv-pres');
  if (presBox) {
    const varias = ctx.prod && UI.fmt.directa(ctx.prod) === undefined;
    presBox.innerHTML = varias ? `<label>Formato</label>${UI.fmt.botonesHtml(ctx.prod, App.config().moneda || '$', 'dvadd')}` : '';
    presBox.style.display = varias ? '' : 'none';
  }
  document.querySelectorAll('#dv-prod-grid .prod-btn').forEach(b => {
    b.style.outline = b.dataset.pid == prodId ? '2px solid var(--amber)' : '';
  });
  const form = document.getElementById('dv-item-form');
  if (form) form.style.display = '';
  const btn = document.getElementById('dv-add-btn');
  if (btn) btn.disabled = false;
};

Pages.delivery._confirmAdd = async function() {
  const ctx      = Pages.delivery._ctx;
  const cantidad = parseInt(document.getElementById('dv-qty').value) || 1;
  const notas    = document.getElementById('dv-nota').value.trim();
  if (!ctx.prod) return UI.toast('Seleccioná un producto','warn');
  try {
    const formato_id = UI.fmt.seleccionada(null, 'dvadd') ?? (UI.fmt.directa(ctx.prod)?.id ?? null);
    await API.post(`/api/delivery/${ctx.pedidoId}/item`, { producto_id: ctx.prod.id, cantidad, notas, formato_id });
    UI.closeAllModals();
    UI.toast('Ítem agregado');
    Pages.delivery();
  } catch(e) { UI.toast(e.message,'error'); }
};

/* ── Eliminar ítem ───────────────────────────────────────── */
Pages.delivery._delItem = async function(itemId, pedidoId) {
  try {
    await API.del(`/api/delivery/item/${itemId}`);
    Pages.delivery();
  } catch(e) { UI.toast(e.message,'error'); }
};

/* ── Imprimir comanda ────────────────────────────────────── */
Pages.delivery.imprimirComanda = async function(pid) {
  try {
    const res = await API.post(`/api/delivery/${pid}/imprimir-comanda`);
    UI.toast(res.skipped ? 'Sin ítems para imprimir' : 'Comanda enviada', res.skipped ? 'warn' : 'ok', 1800);
  } catch(e) { UI.toast(UI.errImpresion(e, 'la comanda'), 'error', 6000); }
};

/* ── Entregar ────────────────────────────────────────────── */
Pages.delivery.entregar = function(pid, nombre) {
  UI.confirm(`¿El pedido #${pid} de <strong>${UI.fmt.esc(nombre)}</strong> está listo para entregar?\n\nSe imprimirá el ticket y pasará al registro de caja.`, async () => {
    try {
      await API.post(`/api/delivery/${pid}/imprimir-ticket`);
      await API.post(`/api/delivery/${pid}/entregar`);
      UI.toast(`Pedido #${pid} entregado ✓`, 'ok', 2500);
      Pages.delivery();
    } catch(e) { UI.toast(UI.errImpresion(e, 'el ticket'), 'error', 6000); }
  });
};

/* ── Cancelar ────────────────────────────────────────────── */
/* Cancelar un pedido pendiente: motivo obligatorio. No se borra: queda cancelado con
   motivo, usuario y hora, en el log y en "Deliveries cancelados" (no suma). */
Pages.delivery.cancelar = function(pid) {
  UI.modal({
    title: `Cancelar pedido #${pid}`, size: 'modal-sm',
    body: `<p style="color:var(--text2);margin-bottom:10px">El pedido queda <b>cancelado</b> (no se borra): no cuenta en las ventas,
             queda registrado con el motivo y el dueño lo ve en "Deliveries cancelados".</p>
           <div class="form-group"><label>Motivo *</label><input class="form-control" id="dc-motivo" maxlength="300"
             placeholder="Ej.: el cliente lo canceló, pedido duplicado"></div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Volver</button>
             <button class="btn btn-danger" onclick="Pages.delivery._confirmarCancelar(${pid})">Cancelar pedido</button>`
  });
  setTimeout(() => document.getElementById('dc-motivo')?.focus(), 100);
};

Pages.delivery._confirmarCancelar = async function(pid) {
  const motivo = String(document.getElementById('dc-motivo')?.value || '').trim();
  if (!motivo) return UI.toast('Indicá el motivo', 'warn');
  try {
    await API.post(`/api/delivery/${pid}/cancelar`, { motivo });
    UI.closeAllModals();
    UI.toast('Pedido cancelado');
    Pages.delivery();
  } catch(e) { UI.toast(e.message, 'error'); }
};
