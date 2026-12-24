/* pages/productos.js */
Pages.productos = async function() {
  if (App.user()?.rol === 'caja') return Pages.productos._cajero();
  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');

  hdrAct.innerHTML = `
    <button class="btn btn-ghost btn-sm" onclick="Pages.productos()">${UI.icons.reload}</button>
    <button class="btn btn-ghost btn-sm" onclick="Pages.productos.nuevaCat()">+ Categoría</button>
    <button class="btn btn-primary btn-sm" onclick="Pages.productos.nuevo()">${UI.icons.plus} Producto</button>
  `;
  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;

  try {
    const [cats, prods] = await Promise.all([
      API.get('/api/productos/categorias'),
      API.get('/api/productos')
    ]);
    Pages.productos._cats = cats;
    const sym = App.config().moneda || '$';
    const esc = UI.fmt.esc;

    let html = '';
    for (const cat of cats) {
      const catProds = prods.filter(p => p.categoria_id === cat.id);
      html += `
        <div class="card mb-16">
          <div class="card-header">
            <div class="flex-center gap-8">
              <span style="width:10px;height:10px;border-radius:50%;background:${UI.fmt.esc(cat.color)};display:inline-block"></span>
              <span class="card-title">${esc(cat.nombre)}</span>
              <span class="text-muted text-sm">(${catProds.length})</span>
              ${cat.usa_formatos ? '<span class="badge badge-amber" title="Vender en formatos">Formatos</span>' : ''}
            </div>
            <div class="flex gap-8">
              ${['admin', 'owner'].includes(App.user()?.rol) ? `<button class="btn btn-ghost btn-sm" onclick="Pages.productos.preciosMasivos(${cat.id})" title="Precios masivos de la categoría">Editar precios</button>` : ''}
              <button class="btn btn-ghost btn-sm" onclick="Pages.productos.editCat(${cat.id})">${UI.icons.edit}</button>
            </div>
          </div>
          ${Pages.productos._permisoHtml(cat)}
          ${catProds.length === 0 ? '<p class="text-muted text-sm">Sin productos</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th title="Ubicación en la estantería">Orden</th><th>Imagen</th><th>Nombre</th><th>Precio base</th>${cat.usa_formatos ? '<th>Formatos</th>' : ''}<th>Descripción</th><th></th></tr></thead>
              <tbody>
                ${catProds.map(p => `
                  <tr>
                    <td class="font-mono text-muted" style="text-align:center">${p.orden ?? '—'}</td>
                    <td><img src="${UI.fmt.esc(p.imagen||'/img/no-image.svg')}" style="width:44px;height:44px;object-fit:cover;border-radius:6px;border:1px solid var(--border)" onerror="this.src='/img/no-image.svg'"></td>
                    <td style="font-weight:600">${UI.fmt.esc(p.nombre)}</td>
                    <td class="font-mono" style="color:var(--amber)">${UI.money(p.precio_base ?? p.precio,sym)}</td>
                    ${cat.usa_formatos ? `<td class="text-sm">${(p.formatos || []).length
                      ? p.formatos.map(x => `<div style="white-space:nowrap">${esc(x.nombre)} <span class="font-mono">${UI.money(x.precio,sym)}</span>
                          <span class="pres-origen">${x.origen === 'automatico' ? '' : esc(x.origen_txt)}</span></div>`).join('')
                      : '<span class="text-muted">— (precio único)</span>'}</td>` : ''}
                    <td class="text-muted text-sm">${UI.fmt.esc(p.descripcion||'—')}</td>
                    <td>
                      <div class="flex gap-8">
                        <button class="btn btn-ghost btn-sm" onclick="Pages.productos.edit(${p.id})">${UI.icons.edit}</button>
                        <button class="btn btn-ghost btn-sm text-red" onclick="Pages.productos.del(${p.id})">${UI.icons.trash}</button>
                      </div>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`}
        </div>`;
    }
    content.innerHTML = html || '<div class="empty-state"><p>Sin categorías. Crea una primero.</p></div>';
  } catch(e) {
    content.innerHTML = `<div class="empty-state"><p class="text-red">${UI.fmt.esc(e.message)}</p></div>`;
  }
};

/* ── «Permitir modificar por cajero» (1.0.21) ───────────────────────────────────
   Interruptor por categoría, solo admin/owner. Con formatos no se puede (el servidor valida igual). */
Pages.productos._permisoHtml = cat => `
  <label class="cfg-toggle cat-cajero" ${cat.usa_formatos ? 'title="Esta categoría vende en formatos: no se puede permitir"' : ''}>
    <input type="checkbox" data-cajero="${cat.id}" ${cat.cajero_edita ? 'checked' : ''} ${cat.usa_formatos ? 'disabled' : ''}
      onchange="Pages.productos._permitir(${cat.id}, this)">
    <span class="cfg-toggle-track"></span>
    <span>Permitir modificar por cajero${cat.usa_formatos ? ' <span class="pres-origen">— no disponible con formatos</span>' : ''}</span>
  </label>`;

Pages.productos._permitir = async function(cid, input) {
  input.disabled = true;
  try {
    const r = await API.put(`/api/productos/categorias/${cid}/cajero`, { cajero_edita: input.checked });
    const cat = (Pages.productos._cats || []).find(c => c.id === cid);
    if (cat) cat.cajero_edita = r.cajero_edita ? 1 : 0;
    UI.toast(r.cajero_edita ? 'El cajero puede modificar los productos de esta categoría' : 'El cajero ya no puede modificar esta categoría');
  } catch(e) { input.checked = !input.checked; UI.toast(e.message, 'error', 5000); }
  input.disabled = false;
};

/* ── Productos del cajero: solo las categorías permitidas; crear, nombre y precio, y quitar ── */
Pages.productos._cajero = async function() {
  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');
  const esc = UI.fmt.esc, sym = App.config().moneda || '$';
  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;
  try {
    const [cats, prods] = await Promise.all([API.get('/api/productos/categorias'), API.get('/api/productos')]);
    const mias = cats.filter(c => c.cajero_edita);
    Pages.productos._cats = mias; Pages.productos._prods = prods;
    hdrAct.innerHTML = `<button class="btn btn-ghost btn-sm" onclick="Pages.productos()">${UI.icons.reload}</button>
      ${mias.length ? `<button class="btn btn-primary btn-sm" onclick="Pages.productos._cajeroForm(null)">${UI.icons.plus} Producto</button>` : ''}`;
    content.innerHTML = mias.map(cat => {
      const ps = prods.filter(p => p.categoria_id === cat.id);
      return `<div class="card mb-16">
        <div class="card-header"><div class="flex-center gap-8">
          <span style="width:10px;height:10px;border-radius:50%;background:${esc(cat.color)};display:inline-block"></span>
          <span class="card-title">${esc(cat.nombre)}</span><span class="text-muted text-sm">(${ps.length})</span></div></div>
        ${!ps.length ? '<p class="text-muted text-sm">Sin productos</p>' : `<div class="table-wrap"><table>
          <thead><tr><th>Nombre</th><th style="text-align:right">Precio</th><th></th></tr></thead>
          <tbody>${ps.map(p => `<tr data-pid="${p.id}"><td class="td-nombre" style="font-weight:600">${esc(p.nombre)}</td>
            <td class="font-mono" style="color:var(--amber);text-align:right">${UI.money(p.precio, sym)}</td>
            <td><div class="flex gap-8" style="justify-content:flex-end">
              <button class="btn btn-ghost btn-sm" title="Cambiar nombre o precio" onclick="Pages.productos._cajeroForm(${p.id})">${UI.icons.edit}</button>
              <button class="btn btn-ghost btn-sm text-red" title="Quitar" onclick="Pages.productos._cajeroQuitar(${p.id}, this)">${UI.icons.trash}</button>
            </div></td></tr>`).join('')}</tbody></table></div>`}
      </div>`;
    }).join('') || '<div class="empty-state"><p>No hay categorías que puedas modificar. Las habilita administración, en Productos.</p></div>';
  } catch(e) { content.innerHTML = `<div class="empty-state"><p class="text-red">${esc(e.message)}</p></div>`; }
};

Pages.productos._cajeroForm = function(id) {
  const esc = UI.fmt.esc, p = id ? Pages.productos._prods.find(x => x.id === id) : null;
  if (id && !p) return;
  UI.modal({
    title: p ? 'Cambiar producto' : 'Nuevo producto', size: 'modal-sm',
    body: `<div class="form-group"><label>Nombre *</label><input class="form-control" id="pc-nombre" maxlength="80" value="${esc(p?.nombre || '')}"></div>
      ${p ? '' : `<div class="form-group"><label>Categoría *</label><select class="form-control" id="pc-cat">
        ${Pages.productos._cats.map(c => `<option value="${c.id}">${esc(c.nombre)}</option>`).join('')}</select></div>`}
      <div class="form-group"><label>Precio *</label><input class="form-control" id="pc-precio" type="number" step="0.01" min="0" inputmode="decimal" value="${p?.precio ?? ''}"></div>
      ${p ? '<p class="text-sm text-muted">Lo ya vendido y lo ya cargado en las mesas no cambia.</p>' : ''}`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" id="pc-ok" onclick="Pages.productos._cajeroGuardar(${id || 'null'})">Guardar</button>`
  });
};

Pages.productos._cajeroGuardar = async function(id) {
  const nombre = document.getElementById('pc-nombre').value.trim(), precio = document.getElementById('pc-precio').value;
  if (!nombre || precio === '') return UI.toast('Nombre y precio requeridos', 'warn');
  const fd = new FormData();
  fd.append('nombre', nombre); fd.append('precio', precio);
  if (!id) fd.append('categoria_id', document.getElementById('pc-cat').value);
  const ok = document.getElementById('pc-ok');
  ok.disabled = true;
  try {
    await API.upload(id ? `/api/productos/${id}` : '/api/productos', fd, id ? 'PUT' : 'POST');
    UI.closeAllModals(); UI.toast(id ? 'Producto actualizado' : 'Producto creado'); Pages.productos();
  } catch(e) { ok.disabled = false; UI.toast(e.message, 'error', 5000); }
};

/* Siempre pide confirmación, y dice antes qué va a pasar (lo calcula el servidor). */
Pages.productos._cajeroQuitar = async function(id, btn) {
  let v;
  btn.disabled = true;
  try { v = await API.get(`/api/productos/${id}/quitar`); }
  catch(e) { UI.toast(e.message, 'error', 5000); return Pages.productos(); }
  finally { btn.disabled = false; }
  document.querySelectorAll('#toast-container .toast').forEach(t => t.remove());   // en celular, el cartel del anterior tapaba el aviso
  UI.confirm(`¿Quitar <b>${UI.fmt.esc(v.nombre)}</b>?<br><br>${UI.fmt.esc(v.aviso)}`, async () => {
    try { const r = await API.del(`/api/productos/${id}`); UI.toast(r.mensaje, 'ok', 6000); }
    catch(e) { UI.toast(e.message, 'error', 5000); }
    Pages.productos();
  });
};

Pages.productos._formBody = async function(prod = null) {
  const cats = await API.get('/api/productos/categorias');
  Pages.productos._cats = cats;
  Pages.productos._prod = prod;
  return `
    <div class="form-group"><label>Nombre *</label><input class="form-control" id="pf-nombre" value="${UI.fmt.esc(prod?.nombre||'')}"></div>
    <div class="form-row">
      <div class="form-group"><label>Categoría *</label>
        <select class="form-control" id="pf-cat" onchange="Pages.productos._fmtCargar()">
          ${cats.map(c => `<option value="${c.id}" ${prod?.categoria_id==c.id?'selected':''}>${UI.fmt.esc(c.nombre)}</option>`).join('')}
        </select>
      </div>
      <div class="form-group"><label id="pf-precio-label">Precio *</label><input class="form-control" id="pf-precio" type="number" step="0.01" min="0" value="${prod?.precio_base ?? prod?.precio ?? ''}" oninput="Pages.productos._fmtCalc()"></div>
    </div>
    <div class="form-row">
      <div class="form-group" style="flex:3"><label>Descripción</label><input class="form-control" id="pf-desc" value="${UI.fmt.esc(prod?.descripcion||'')}"></div>
      <div class="form-group" style="flex:1"><label>Orden <span class="pres-origen">(estantería, opcional)</span></label>
        <input class="form-control" id="pf-orden" type="number" min="1" step="1" inputmode="numeric" placeholder="—" value="${prod?.orden ?? ''}"></div>
    </div>
    <div id="pf-formatos"></div>
    <div class="form-group">
      <label>Imagen del producto</label>
      <div style="display:flex;align-items:center;gap:12px">
        <img id="pf-img-preview" src="${UI.fmt.esc(prod?.imagen||'/img/no-image.svg')}" class="img-preview" onerror="this.src='/img/no-image.svg'">
        <div>
          <input type="file" id="pf-img-file" accept="image/png,image/jpeg,image/webp,image/gif" style="display:none" onchange="Pages.productos._previewImg(this)">
          <button class="btn btn-ghost btn-sm" type="button" onclick="document.getElementById('pf-img-file').click()">Seleccionar imagen</button>
          <div class="text-sm text-muted mt-8">JPG, PNG, WebP · máx 2MB</div>
        </div>
      </div>
    </div>`;
};

Pages.productos._previewImg = function(input) {
  const file = input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => document.getElementById('pf-img-preview').src = e.target.result;
  reader.readAsDataURL(file);
};

Pages.productos.nuevo = async function() {
  const body = await Pages.productos._formBody();
  UI.modal({
    title: 'Nuevo Producto', size: 'modal-lg', body,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.productos._save(null)">Guardar</button>`
  });
  Pages.productos._fmtCargar();
};

Pages.productos.edit = async function(id) {
  const prods = await API.get('/api/productos');
  const prod  = prods.find(p => p.id === id);
  if (!prod) return;
  const body = await Pages.productos._formBody(prod);
  UI.modal({
    title: 'Editar Producto', size: 'modal-lg', body,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.productos._save(${id})">Guardar</button>`
  });
  Pages.productos._fmtCargar();
};

Pages.productos._save = async function(id) {
  const nombre      = document.getElementById('pf-nombre').value.trim();
  const categoria_id= document.getElementById('pf-cat').value;
  const precio      = document.getElementById('pf-precio').value;
  const descripcion = document.getElementById('pf-desc').value.trim();
  const orden       = document.getElementById('pf-orden').value.trim();
  const imgFile     = document.getElementById('pf-img-file').files[0];

  if (!nombre || !precio) return UI.toast('Nombre y precio requeridos','warn');
  if (orden && !/^[1-9]\d*$/.test(orden)) return UI.toast('Orden: un número entero mayor que 0, o vacío','warn');

  const fd = new FormData();
  fd.append('nombre', nombre);
  fd.append('categoria_id', categoria_id);
  fd.append('precio', precio);
  fd.append('descripcion', descripcion);
  fd.append('orden', orden);
  if (imgFile) fd.append('imagen', imgFile);

  const fm = Pages.productos._fmtLeer();
  if (fm.error) return UI.toast(fm.error, 'warn');
  try {
    const url = id ? `/api/productos/${id}` : '/api/productos';
    const method = id ? 'PUT' : 'POST';
    const res = await API.upload(url, fd, method);
    const pid = id || res.id;
    // Formatos de la categoria (nueva): se guardan todas las filas; el servidor registra
    // solo lo que cambio. Los inactivos en la categoria no se tocan.
    const guardar = fm.lista.filter(x => x._activoFormato).map(({ _activoFormato, ...x }) => x);
    if (pid && guardar.length) await API.put(`/api/productos/${pid}/formatos`, { formatos: guardar });
    UI.closeAllModals();
    if (res.formatos_descartados?.length)
      UI.toast(`Se descartaron los formatos de la categoría anterior: ${res.formatos_descartados.join(', ')}`, 'warn', 5000);
    else UI.toast(id ? 'Producto actualizado' : 'Producto creado');
    Pages.productos();
  } catch(e) { UI.toast(e.message,'error'); }
};

Pages.productos.del = function(id) {
  UI.confirm('¿Desactivar este producto?', async () => {
    try { await API.del(`/api/productos/${id}`); UI.toast('Producto desactivado'); Pages.productos(); }
    catch(e) { UI.toast(e.message,'error'); }
  });
};

/* ── Formatos del producto (admin/owner) ──────────────────────────────────────
   Solo si la categoria vende en formatos, y solo los de esa categoria. Una fila por
   formato: casilla "se vende", recargo % y precio fijo opcionales, y el precio
   resultante EN VIVO calculado por el servidor (POST /api/precios/simular). */
Pages.productos._fmt = [];          // filas del formulario abierto
Pages.productos._fmtCargar = async function() {
  const box = document.getElementById('pf-formatos');
  if (!box) return;
  const prod = Pages.productos._prod;
  const cid  = +document.getElementById('pf-cat').value;
  const cat  = (Pages.productos._cats || []).find(c => c.id === cid);
  const esc  = UI.fmt.esc;
  let filas = [], ref = null, usa = false;
  try {
    if (prod && prod.categoria_id === cid) {
      const r = await API.get(`/api/productos/${prod.id}/formatos`);
      filas = r.formatos; ref = r.referencia; usa = r.usa_formatos;
    } else {
      const r = await API.get(`/api/productos/categorias/${cid}/formatos`);
      usa = r.usa_formatos; ref = r.referencia;
      filas = usa ? r.formatos.filter(f => f.activo).map(f => ({
        formato_id: f.id, nombre: f.nombre, valor: f.valor, valor_decimal: f.valor_decimal,
        es_referencia: f.es_referencia, activo_formato: true, activo: false, recargo_pct: null, precio_fijo: null })) : [];
    }
  } catch (e) { box.innerHTML = `<p class="text-red text-sm">Formatos: ${esc(e.message)}</p>`; return; }
  // Cambio de categoria de un producto con formatos: se descartan (aviso)
  const teniaFormatos = prod && prod.categoria_id !== cid && (prod.formatos || []).length;
  const anterior = prod && (Pages.productos._cats || []).find(c => c.id === prod.categoria_id);
  const aviso = teniaFormatos
    ? `<p class="pres-aviso" id="pf-aviso-cat" style="font-size:13px">⚠ Al cambiar de categoría se descartan los formatos de ${esc(anterior?.nombre || 'la categoría anterior')}
         (${prod.formatos.map(f => esc(f.nombre)).join(', ')}). Las ventas pasadas no cambian.</p>` : '';
  document.getElementById('pf-precio-label').innerHTML = usa && ref
    ? `Precio base * <span class="pres-origen">(precio de ${esc(ref)})</span>` : 'Precio *';
  Pages.productos._fmt = filas;
  if (!usa || !filas.length) {
    box.innerHTML = aviso + (usa ? `<p class="text-sm text-muted">${esc(cat?.nombre || '')} vende en formatos pero no tiene ninguno activo.</p>` : '');
    return;
  }
  const v = x => x == null ? '' : x;
  box.innerHTML = aviso + `
    <div class="form-group" id="pf-pres">
      <label>Formatos <span class="pres-origen">— de ${esc(cat?.nombre || '')}; sin ninguno marcado se vende como hasta ahora (un solo precio)</span></label>
      <table class="pres-edit">
        <thead><tr><th>Se vende</th><th>Formato</th><th>Recargo %</th><th>Precio fijo</th><th>Precio de venta</th><th></th></tr></thead>
        <tbody>
          ${filas.map((f, i) => `
          <tr id="pfp-row-${i}" class="${f.activo ? '' : 'off'}">
            <td><input type="checkbox" id="pfp-act-${i}" ${f.activo ? 'checked' : ''} ${f.activo_formato ? '' : 'disabled'}
                 onchange="Pages.productos._fmtCalc()"></td>
            <td><b>${esc(f.nombre)}</b> <span class="pres-origen">${esc(f.valor)}${f.es_referencia ? ' · referencia' : ''}${f.activo_formato ? '' : ' · inactivo en la categoría'}</span></td>
            <td><input class="form-control" id="pfp-rec-${i}" type="number" step="0.1" min="-100" max="500" placeholder="—"
                 value="${v(f.recargo_pct)}" oninput="Pages.productos._fmtCalc()"></td>
            <td><input class="form-control" id="pfp-fijo-${i}" type="number" step="0.01" min="0" placeholder="automático"
                 value="${v(f.precio_fijo)}" oninput="Pages.productos._fmtCalc()"></td>
            <td><div class="font-mono" id="pfp-precio-${i}" style="font-weight:700;color:var(--amber)">…</div>
                <div class="pres-origen" id="pfp-origen-${i}"></div>
                <div class="pres-aviso" id="pfp-aviso-${i}"></div></td>
            <td><button type="button" class="btn btn-ghost btn-sm" id="pfp-auto-${i}" title="Borra el precio fijo"
                 onclick="document.getElementById('pfp-fijo-${i}').value='';Pages.productos._fmtCalc()">Volver a automático</button></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
  Pages.productos._fmtCalc();
};

/* Lee las filas. {lista:[{formato_id, activo, recargo_pct, precio_fijo, _activoFormato}]} o {error}. */
Pages.productos._fmtLeer = function() {
  const lista = [];
  for (let i = 0; i < Pages.productos._fmt.length; i++) {
    const f = Pages.productos._fmt[i];
    const act = document.getElementById(`pfp-act-${i}`);
    if (!act) continue;
    const rec  = document.getElementById(`pfp-rec-${i}`).value.trim();
    const fijo = document.getElementById(`pfp-fijo-${i}`).value.trim();
    if (rec !== '' && (isNaN(+rec) || +rec < -100 || +rec > 500)) return { error: `${f.nombre}: el recargo tiene que estar entre -100 y 500`, lista };
    if (fijo !== '' && (isNaN(+fijo) || +fijo < 0)) return { error: `${f.nombre}: el precio fijo no puede ser negativo`, lista };
    lista.push({ formato_id: f.formato_id, activo: act.checked ? 1 : 0, _activoFormato: !!f.activo_formato,
                 recargo_pct: rec === '' ? null : +rec, precio_fijo: fijo === '' ? null : +fijo });
  }
  return { lista };
};

Pages.productos._fmtTimer = null;
Pages.productos._fmtCalc = function() {
  clearTimeout(Pages.productos._fmtTimer);
  Pages.productos._fmtTimer = setTimeout(Pages.productos._fmtCalcYa, 200);
};
Pages.productos._fmtCalcYa = async function() {
  const { lista, error } = Pages.productos._fmtLeer();
  if (!lista.length) return;
  const sym  = App.config().moneda || '$';
  const base = parseFloat(document.getElementById('pf-precio')?.value) || 0;
  lista.forEach((x, i) => {
    document.getElementById(`pfp-row-${i}`)?.classList.toggle('off', !x.activo);
    document.getElementById(`pfp-auto-${i}`).style.visibility = x.precio_fijo == null ? 'hidden' : '';
  });
  if (error) return;
  let res;
  try { res = await API.post('/api/precios/simular', { precio_base: base, formatos: lista.map(({ _activoFormato, ...x }) => x) }); }
  catch (e) { return; }
  res.formatos.forEach((r, i) => {
    const el = id => document.getElementById(`${id}-${i}`);
    if (!el('pfp-precio')) return;
    el('pfp-precio').textContent = UI.money(r.precio, sym);
    el('pfp-origen').textContent = r.origen_txt + (r.redondeado ? ` · redondeo ${res.redondeo}` : '');
    // Aviso NO bloqueante: el fijo se aleja mas de 15% del automatico
    const lejos = r.origen === 'fijo' && r.automatico > 0 && Math.abs(r.precio - r.automatico) / r.automatico > 0.15;
    el('pfp-aviso').textContent = lejos ? `⚠ fijo ${UI.money(r.precio, sym)} vs. automático ${UI.money(r.automatico, sym)}` : '';
  });
};

/* ── Categoría: datos + "Vender en formatos" + lista de formatos ──────────────── */
Pages.productos.nuevaCat = () => Pages.productos.catModal(null);
Pages.productos.editCat  = async function(id) {
  const cats = Pages.productos._cats || await API.get('/api/productos/categorias');
  Pages.productos.catModal(cats.find(c => c.id === id) || null);
};

/* "Equivale a": 1/8, 8/8, 1/3 (fraccion tal cual) o decimal con coma o punto, hasta 4
   cifras (pasa a fraccion exacta). Devuelve {num, den, dec} o null si es invalido. */
Pages.productos._parseValor = function(txt) {
  const s = String(txt ?? '').replace(/\s/g, '');
  let m = /^(\d{1,6})\/(\d{1,6})$/.exec(s);
  if (m) { const n = +m[1], d = +m[2]; return n > 0 && d > 0 ? { num: n, den: d, dec: n / d } : null; }
  m = /^(\d{1,6})(?:[.,](\d{1,4}))?$/.exec(s);
  if (m) { const v = parseFloat(m[1] + '.' + (m[2] || '0')); return v > 0 ? { dec: v } : null; }
  return null;
};
Pages.productos._fmtDec = function(v) {
  const r = Math.round(v * 10000) / 10000;
  return (Math.abs(r - v) > 1e-12 ? '≈ ' : '= ') + r.toLocaleString('es-AR', { maximumFractionDigits: 4 });
};

Pages.productos.catModal = async function(cat) {
  const esc = UI.fmt.esc;
  let info = { usa_formatos: false, formatos: [] };
  if (cat) {
    try { info = await API.get(`/api/productos/categorias/${cat.id}/formatos`); }
    catch (e) { return UI.toast(e.message, 'error'); }
  }
  Pages.productos._catEdit = { cat, info, filas: info.formatos.map(f => ({ ...f })) };
  const sector = cat?.sector || 'cocina';
  const otras = (Pages.productos._cats || []).filter(c => !cat || c.id !== cat.id);
  UI.modal({
    title: cat ? 'Editar Categoría' : 'Nueva Categoría', size: 'modal-lg',
    body: `
      <div class="form-row">
        <div class="form-group"><label>Nombre</label><input class="form-control" id="cat-nombre" value="${esc(cat?.nombre || '')}" placeholder="Pizzas"></div>
        <div class="form-group"><label>Sector de comanda</label>
          <select class="form-control" id="cat-sector">
            <option value="cocina" ${sector === 'cocina' ? 'selected' : ''}>Cocina</option>
            <option value="barra" ${sector === 'barra' ? 'selected' : ''}>Barra</option>
          </select></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Orden</label><input class="form-control" id="cat-orden" type="number" value="${cat?.orden ?? 0}"></div>
        <div class="form-group"><label>Color</label><input class="form-control" id="cat-color" type="color" value="${UI.fmt.esc(cat?.color || '#1a3a5c')}" style="height:40px;padding:4px"></div>
      </div>
      <label class="cfg-toggle" style="gap:10px;margin:6px 0 10px">
        <input type="checkbox" id="cat-usa-formatos" ${info.usa_formatos ? 'checked' : ''} onchange="Pages.productos._catRender()">
        <span class="cfg-toggle-track"></span>
        <span><b>Vender en formatos</b> <span class="pres-origen">— porción / media / completa, media pinta / pinta…</span></span>
      </label>
      <div id="cat-formatos"></div>
      <div class="form-group" id="cat-copiar" style="margin-top:8px">
        <label>Copiar formatos de otra categoría</label>
        <select class="form-control" style="max-width:320px" onchange="Pages.productos._catCopiar(this)">
          <option value="">Elegí una categoría…</option>
          ${otras.map(c => `<option value="${c.id}">${esc(c.nombre)}${c.usa_formatos ? ' (con formatos)' : ''}</option>`).join('')}
        </select>
      </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.productos._saveCat()">Guardar</button>`
  });
  Pages.productos._catRender();
};

/* Lee lo que haya escrito en la tabla antes de re-renderizar (no perder cambios). */
Pages.productos._catLeerFilas = function() {
  const ce = Pages.productos._catEdit;
  ce.filas.forEach((f, i) => {
    const el = id => document.getElementById(`${id}-${i}`);
    if (!el('cf-nom')) return;
    f.nombre = el('cf-nom').value; f.valor = el('cf-val').value; f.orden = el('cf-ord').value;
    f.activo = el('cf-act').checked; f.es_referencia = el('cf-ref').checked;
  });
};

Pages.productos._catRender = function() {
  const ce = Pages.productos._catEdit;
  const box = document.getElementById('cat-formatos');
  if (!box) return;
  const on = document.getElementById('cat-usa-formatos').checked;
  document.getElementById('cat-copiar').style.display = on ? '' : 'none';
  if (!on) {
    const n = (ce.info.formatos || []).reduce((s, f) => Math.max(s, f.n_productos || 0), 0);
    box.innerHTML = ce.info.usa_formatos && n
      ? `<p class="pres-aviso" style="font-size:13px">⚠ Hay productos de esta categoría configurados con formatos: al guardar te vamos a pedir confirmación.
           Se van a vender a su precio base, como antes; las ventas pasadas no cambian.</p>` : '';
    return;
  }
  const esc = UI.fmt.esc;
  const rapidos = ['1/2', '1/4', '1/8', '2', '4'];
  box.innerHTML = `
    <p class="pres-origen" style="margin-bottom:6px">Un formato es la <b>referencia</b> (vale 1): el precio base del producto es su precio.
      Los demás se calculan con su valor: precio base × valor.</p>
    <table class="pres-edit" id="cat-fmt-tabla">
      <thead><tr><th>Nombre</th><th>Equivale a</th><th>Orden</th><th>Activo</th><th>Referencia</th><th></th></tr></thead>
      <tbody>
        ${ce.filas.map((f, i) => {
          const usado = f.usado_en_ventas || f.n_productos > 0;
          return `
        <tr>
          <td><input class="form-control" id="cf-nom-${i}" value="${esc(f.nombre || '')}" maxlength="40" placeholder="Porción"></td>
          <td style="min-width:230px">
            <div style="display:flex;align-items:center;gap:8px">
              <input class="form-control" id="cf-val-${i}" value="${esc(f.valor ?? '')}" placeholder="1/8" style="max-width:90px"
                oninput="Pages.productos._catValor(${i})">
              <span class="pres-origen" id="cf-dec-${i}"></span>
            </div>
            <div style="display:flex;gap:4px;margin-top:4px;flex-wrap:wrap">
              ${rapidos.map(r => `<button type="button" class="btn btn-ghost btn-sm" style="padding:2px 8px"
                 onclick="document.getElementById('cf-val-${i}').value='${r}';Pages.productos._catValor(${i})">${r}</button>`).join('')}
            </div>
          </td>
          <td><input class="form-control" id="cf-ord-${i}" type="number" value="${f.orden ?? i + 1}" style="max-width:64px"></td>
          <td><input type="checkbox" id="cf-act-${i}" ${f.activo !== false ? 'checked' : ''}></td>
          <td><input type="radio" name="cf-ref" id="cf-ref-${i}" ${f.es_referencia ? 'checked' : ''}
               onchange="const v=document.getElementById('cf-val-${i}'); if(!v.value) { v.value='1'; Pages.productos._catValor(${i}); }"></td>
          <td style="white-space:nowrap">
            ${f.n_productos ? `<span class="pres-origen" title="Productos que lo venden">${f.n_productos} prod.</span>` : ''}
            ${usado ? `<span class="pres-origen" title="Ya se usó: desactivalo en lugar de borrarlo">en uso</span>`
                    : `<button type="button" class="btn btn-ghost btn-sm text-red" onclick="Pages.productos._catQuitar(${i})">${UI.icons.trash}</button>`}
          </td>
        </tr>`; }).join('')}
      </tbody>
    </table>
    <p class="pres-origen" style="margin-top:4px">Escribí 1/3 para un tercio exacto; los decimales admiten hasta 4 cifras.</p>
    <button type="button" class="btn btn-ghost btn-sm" style="margin-top:6px" onclick="Pages.productos._catAgregar()">${UI.icons.plus} Agregar formato</button>
    <p class="text-red text-sm" id="cat-fmt-error" style="margin-top:6px"></p>`;
  ce.filas.forEach((_, i) => Pages.productos._catValor(i));
};

Pages.productos._catValor = function(i) {
  const inp = document.getElementById(`cf-val-${i}`), out = document.getElementById(`cf-dec-${i}`);
  if (!inp || !out) return;
  const p = Pages.productos._parseValor(inp.value);
  inp.style.borderColor = inp.value && !p ? 'var(--red)' : '';
  out.textContent = !inp.value ? '' : p ? Pages.productos._fmtDec(p.dec) : 'inválido';
  out.style.color = inp.value && !p ? 'var(--red)' : '';
};

Pages.productos._catAgregar = function() {
  Pages.productos._catLeerFilas();
  const ce = Pages.productos._catEdit;
  ce.filas.push({ id: null, nombre: '', valor: ce.filas.length ? '' : '1', orden: ce.filas.length + 1,
                  activo: true, es_referencia: !ce.filas.some(f => f.es_referencia) });
  Pages.productos._catRender();
  document.getElementById(`cf-nom-${ce.filas.length - 1}`)?.focus();
};

Pages.productos._catQuitar = function(i) {
  Pages.productos._catLeerFilas();
  Pages.productos._catEdit.filas.splice(i, 1);
  Pages.productos._catRender();
};

Pages.productos._catCopiar = async function(sel) {
  const cid = sel.value; sel.value = '';
  if (!cid) return;
  Pages.productos._catLeerFilas();
  const ce = Pages.productos._catEdit;
  try {
    const r = await API.get(`/api/productos/categorias/${cid}/formatos`);
    const ya = new Set(ce.filas.map(f => String(f.nombre || '').trim().toLowerCase()));
    const hayRef = ce.filas.some(f => f.es_referencia);
    let n = 0;
    r.formatos.forEach(f => {
      if (ya.has(f.nombre.toLowerCase())) return;
      ce.filas.push({ id: null, nombre: f.nombre, valor: f.valor, orden: f.orden, activo: f.activo,
                      es_referencia: !hayRef && f.es_referencia });
      n++;
    });
    Pages.productos._catRender();
    UI.toast(n ? `Se copiaron ${n} formato${n === 1 ? '' : 's'} de ${r.categoria}` : `${r.categoria} no tiene formatos nuevos para copiar`, n ? 'ok' : 'warn');
  } catch (e) { UI.toast(e.message, 'error'); }
};

Pages.productos._saveCat = async function(confirmar = false) {
  const ce = Pages.productos._catEdit;
  const nombre = document.getElementById('cat-nombre').value.trim();
  const orden  = parseInt(document.getElementById('cat-orden').value) || 0;
  const color  = document.getElementById('cat-color').value;
  const sector = document.getElementById('cat-sector').value;
  const usa    = document.getElementById('cat-usa-formatos').checked;
  if (!nombre) return UI.toast('Nombre requerido','warn');
  Pages.productos._catLeerFilas();
  const errEl = document.getElementById('cat-fmt-error');
  if (usa) {
    // Validacion en pantalla (el servidor valida igual)
    for (const f of ce.filas) {
      if (!String(f.nombre || '').trim()) return errEl && (errEl.textContent = 'Cada formato necesita un nombre');
      if (!Pages.productos._parseValor(f.valor)) return errEl && (errEl.textContent = `${f.nombre}: el valor «${f.valor || 'vacío'}» no es válido (fracción como 1/3 o número mayor que 0)`);
    }
    if (!ce.filas.length) return errEl && (errEl.textContent = 'Agregá al menos el formato de referencia');
    if (ce.filas.filter(f => f.es_referencia).length !== 1) return errEl && (errEl.textContent = 'Marcá un formato de referencia');
  }
  const formatos = ce.filas.map(f => ({ id: f.id || null, nombre: String(f.nombre).trim(), valor: f.valor,
                                        orden: parseInt(f.orden) || 0, activo: !!f.activo, es_referencia: !!f.es_referencia }));
  try {
    let id = ce.cat?.id;
    if (!confirmar) {
      if (id) await API.put(`/api/productos/categorias/${id}`, { nombre, orden, color, activa: 1, sector });
      else  { id = (await API.post('/api/productos/categorias', { nombre, orden, color, sector })).id; ce.cat = { id, nombre }; }
    }
    // Sin formatos y sin "Vender en formatos" no hace falta tocar nada mas
    if (usa || ce.info.usa_formatos || formatos.length) {
      await API.put(`/api/productos/categorias/${id}/formatos`, { usa_formatos: usa, formatos: usa ? formatos : formatos.filter(f => f.id), confirmar });
    }
    UI.closeAllModals();
    UI.toast(ce.info.categoria_id ? 'Categoría actualizada' : 'Categoría creada');
    Pages.productos();
  } catch (e) {
    if (e.status === 409 && e.data?.requiere === 'confirmar') {
      return UI.confirm(e.data.avisos.map(a => UI.fmt.esc(a)).join('<br><br>') + '<br><br>¿Guardar igual?', () => Pages.productos._saveCat(true));
    }
    if (errEl) errEl.textContent = e.message;
    UI.toast(e.message, 'error');
  }
};

/* ── Precios masivos por categoría: SOLO el precio base ─────────────────────────
   Ventana propia (botón «Editar precios» de cada categoría, solo admin/owner).
   Los precios nuevos los calcula SIEMPRE el servidor (vista previa al cambiar
   porcentaje, sentido o redondeo); las casillas solo filtran de este lado. Al aplicar
   se mandan los ids y los precios vistos: si alguno cambió, el servidor no aplica. */
Pages.productos._pm = null;
Pages.productos.preciosMasivos = function(cid) {
  if (!['admin', 'owner'].includes(App.user()?.rol)) return;
  const cat = (Pages.productos._cats || []).find(c => c.id === cid);
  if (!cat) return;
  const esc = UI.fmt.esc;
  const redCfg = parseInt(App.config().redondeo_precios) || 10;
  const ov = UI.modal({
    title: `Precios masivos – ${esc(cat.nombre)}`, size: 'modal-lg pm-modal', cierre: 'form',
    body: `
      <p class="pm-nota">Cambia solo el <b>precio base</b> de los productos activos tildados. Los precios fijos y los recargos de los formatos no cambian; los formatos automáticos se recalculan solos.</p>
      <div class="pm-ctrl">
        <div class="pm-sentido" role="radiogroup" aria-label="Sentido">
          <label><input type="radio" name="pm-sentido" value="subir" checked><span>Aumentar</span></label>
          <label><input type="radio" name="pm-sentido" value="bajar"><span>Bajar</span></label>
        </div>
        <label class="pm-pct"><input class="form-control" id="pm-pct" type="number" min="0" step="0.1" inputmode="decimal" placeholder="10" autocomplete="off"><span>%</span></label>
        <label class="pm-red"><span>Redondeo</span>
          <select class="form-control" id="pm-red">
            ${[10, 20, 50, 100, 500].map(v => `<option value="${v}" ${v === redCfg ? 'selected' : ''}>$${v}${v === redCfg ? ' (Configuración)' : ''}</option>`).join('')}
            <option value="0">Sin redondeo (peso entero)</option>
          </select></label>
      </div>
      <div class="pm-msg" id="pm-msg"></div>
      <div class="pm-aviso" id="pm-fijos" hidden></div>
      <div class="pm-selbar">
        <button type="button" class="btn btn-ghost btn-sm" id="pm-todos">Seleccionar todos</button>
        <button type="button" class="btn btn-ghost btn-sm" id="pm-ninguno">Ninguno</button>
        <span class="pm-cont" id="pm-cont"></span>
      </div>
      <div class="pm-tabla" id="pm-tabla"><div class="spinner" style="margin:30px auto;display:block"></div></div>`,
    footer: `<span class="pm-motivo" id="pm-motivo"></span>
             <button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" id="pm-ok" disabled>Aplicar</button>`,
    onClose: () => { if (Pages.productos._pm?.ov === ov) Pages.productos._pm = null; },
  });
  const st = Pages.productos._pm = { ov, cid, cat, filas: null, sel: new Set(), iniciado: false, seq: 0, pend: false, timer: null, error: '' };
  const $ = id => ov.querySelector('#' + id);
  const pedir = () => { clearTimeout(st.timer); st.pend = true; Pages.productos._pmPintar(); st.timer = setTimeout(() => Pages.productos._pmPrevia(), 250); };
  $('pm-pct').addEventListener('input', pedir);
  $('pm-red').addEventListener('change', pedir);
  ov.querySelectorAll('input[name="pm-sentido"]').forEach(r => r.addEventListener('change', pedir));
  $('pm-todos').onclick = () => { (st.filas || []).forEach(f => st.sel.add(f.id)); Pages.productos._pmPintar(true); };
  $('pm-ninguno').onclick = () => { st.sel.clear(); Pages.productos._pmPintar(true); };
  $('pm-tabla').addEventListener('change', e => {
    const cb = e.target.closest('input[data-pid]');
    if (!cb) return;
    const id = +cb.dataset.pid;
    cb.checked ? st.sel.add(id) : st.sel.delete(id);
    cb.closest('tr').classList.toggle('off', !cb.checked);
    Pages.productos._pmPintar();
  });
  $('pm-ok').onclick = () => Pages.productos._pmConfirmar();
  Pages.productos._pmPrevia();
  setTimeout(() => $('pm-pct')?.focus(), 80);
};

Pages.productos._pmDatos = function() {
  const st = Pages.productos._pm, ov = st.ov;
  const raw = ov.querySelector('#pm-pct').value.trim();
  const sentido = ov.querySelector('input[name="pm-sentido"]:checked').value;
  const pct = raw === '' ? null : Number(raw);
  const tope = sentido === 'subir' ? 500 : 90;
  let error = '';
  if (raw !== '' && (!Number.isFinite(pct) || pct <= 0)) error = 'El porcentaje tiene que ser un número mayor que 0.';
  else if (pct > tope) error = `Para ${sentido === 'subir' ? 'aumentar' : 'bajar'} el máximo es ${tope} %.`;
  return { pct, sentido, redondeo: parseInt(ov.querySelector('#pm-red').value), valido: raw !== '' && !error, error, vacio: raw === '' };
};

/* Vista previa: con porcentaje válido calcula los nuevos; sin porcentaje (o inválido)
   pide 0,1 % solo para traer la lista y los precios actuales. */
Pages.productos._pmPrevia = async function() {
  const st = Pages.productos._pm;
  if (!st) return;
  const dt = Pages.productos._pmDatos();
  const seq = ++st.seq;
  st.pend = true; Pages.productos._pmPintar();
  try {
    const r = await API.post(`/api/productos/categorias/${st.cid}/subir-precio`,
      { pct: dt.valido ? dt.pct : 0.1, sentido: dt.valido ? dt.sentido : 'subir', redondeo: dt.redondeo });
    if (seq !== st.seq || Pages.productos._pm !== st) return;      // llegó tarde: hay otra en camino
    st.filas = r.productos; st.calc = dt.valido ? { pct: dt.pct, sentido: dt.sentido, redondeo: dt.redondeo } : null;
    if (!st.iniciado) { r.productos.forEach(f => st.sel.add(f.id)); st.iniciado = true; }
    const ids = new Set(r.productos.map(f => f.id));
    [...st.sel].forEach(id => { if (!ids.has(id)) st.sel.delete(id); });
    st.error = ''; st.pend = false;
  } catch (e) {
    if (seq !== st.seq) return;
    st.error = e.message; st.pend = false;
  }
  Pages.productos._pmPintar(true);
};

Pages.productos._pmPintar = function(tabla = false) {
  const st = Pages.productos._pm;
  if (!st) return;
  const ov = st.ov, $ = id => ov.querySelector('#' + id), esc = UI.fmt.esc;
  const sym = App.config().moneda || '$';
  const dt = Pages.productos._pmDatos();
  const filas = st.filas || [];
  const conCalc = !!st.calc && dt.valido && !st.pend
    && st.calc.pct === dt.pct && st.calc.sentido === dt.sentido && st.calc.redondeo === dt.redondeo;
  if (tabla && st.filas) {
    $('pm-tabla').innerHTML = !filas.length ? '<p class="text-muted" style="padding:16px">Esta categoría no tiene productos activos.</p>' : `
      <table><thead><tr><th class="pm-c"></th><th class="pm-o" title="Orden">Ord.</th><th>Producto</th>
        <th class="pm-n">Actual</th><th class="pm-n">Nuevo</th><th class="pm-n pm-dif">Diferencia</th></tr></thead><tbody>
      ${filas.map(f => `<tr class="${st.sel.has(f.id) ? '' : 'off'}" data-row="${f.id}">
        <td class="pm-c"><input type="checkbox" data-pid="${f.id}" ${st.sel.has(f.id) ? 'checked' : ''} aria-label="${esc(f.nombre)}"></td>
        <td class="pm-o">${f.orden ?? ''}</td>
        <td class="pm-nom">${esc(f.nombre)}${f.fijos.length ? ` <span class="pm-fijo" title="Precio fijo (no cambia): ${esc(f.fijos.join(', '))}">fijo</span>` : ''}</td>
        <td class="pm-n">${UI.money(f.antes, sym)}</td>
        <td class="pm-n pm-nuevo" data-nuevo="${f.id}"></td>
        <td class="pm-n pm-dif" data-dif="${f.id}"></td></tr>`).join('')}
      </tbody></table>`;
  }
  // columnas que dependen del cálculo (no se redibuja la tabla: el scroll queda donde estaba)
  const fmtDif = n => `${n > 0 ? '+' : n < 0 ? '−' : ''}${UI.money(Math.abs(n), sym)}`;
  filas.forEach(f => {
    const nu = ov.querySelector(`[data-nuevo="${f.id}"]`), di = ov.querySelector(`[data-dif="${f.id}"]`);
    if (!nu) return;
    const malo = conCalc && st.sel.has(f.id) && f.despues <= 0;
    nu.innerHTML = conCalc ? `<b class="${malo ? 'text-red' : ''}">${UI.money(f.despues, sym)}</b><span class="pm-dif-m">${fmtDif(f.diferencia)}</span>` : '<span class="text-muted">—</span>';
    di.innerHTML = conCalc ? `<span class="${f.diferencia < 0 ? 'pm-baja' : 'pm-sube'}">${fmtDif(f.diferencia)}</span>` : '';
  });
  const sel = filas.filter(f => st.sel.has(f.id));
  $('pm-cont').textContent = filas.length ? `${sel.length} de ${filas.length} seleccionado${filas.length === 1 ? '' : 's'}` : '';
  const fijosSel = sel.filter(f => f.fijos.length).length, fijosCat = filas.filter(f => f.fijos.length).length;
  const av = $('pm-fijos');
  av.hidden = !fijosCat;
  if (fijosCat) av.innerHTML = `${fijosSel === 1 ? '1 producto seleccionado tiene' : `${fijosSel} productos seleccionados tienen`} precio fijo en algún formato`
      + (fijosSel !== fijosCat ? ` (${fijosCat} en la categoría)` : '') + ': esos precios fijos <b>no cambian</b>.';
  $('pm-msg').textContent = st.error || dt.error;
  $('pm-msg').classList.toggle('text-red', !!(st.error || dt.error));
  const ceros = conCalc ? sel.filter(f => f.despues <= 0) : [];
  const motivo = !filas.length ? '' : !sel.length ? 'Elegí al menos un producto.' : dt.vacio ? 'Escribí el porcentaje.'
    : !dt.valido ? '' : st.pend || !conCalc ? 'Calculando…'
    : ceros.length ? `${ceros.length === 1 ? 'Un producto quedaría' : `${ceros.length} productos quedarían`} en $0 o menos: destildalo${ceros.length === 1 ? '' : 's'} o cambiá el porcentaje.` : '';
  $('pm-motivo').textContent = motivo;
  const ok = $('pm-ok');
  ok.disabled = !(conCalc && sel.length && !ceros.length && !st.error);
  ok.textContent = sel.length ? `Aplicar a ${sel.length} producto${sel.length === 1 ? '' : 's'}` : 'Aplicar';
};

Pages.productos._pmConfirmar = function() {
  const st = Pages.productos._pm;
  if (!st || !st.calc) return;
  const sym = App.config().moneda || '$', esc = UI.fmt.esc;
  const sel = st.filas.filter(f => st.sel.has(f.id));
  const { pct, sentido, redondeo } = st.calc;
  const tot = k => sel.reduce((a, f) => a + Number(f[k]), 0);
  const fijos = sel.filter(f => f.fijos.length).length;
  UI.confirm(`<b>${sentido === 'subir' ? 'Aumentar' : 'Bajar'} ${pct} %</b> el precio base de <b>${sel.length} producto${sel.length === 1 ? '' : 's'}</b> de <b>${esc(st.cat.nombre)}</b>
      (${redondeo ? `redondeo a $${redondeo}` : 'sin redondeo, a peso entero'}).<br><br>
      Suma de precios base: ${UI.money(tot('antes'), sym)} → <b>${UI.money(tot('despues'), sym)}</b>.
      ${fijos ? `<br>${fijos} con precio fijo en algún formato: ese precio no cambia.` : ''}<br><br>Queda en el registro.`, async () => {
    try {
      const r = await API.post(`/api/productos/categorias/${st.cid}/subir-precio`, {
        pct, sentido, redondeo, confirmar: true,
        ids: sel.map(f => f.id), esperados: Object.fromEntries(sel.map(f => [f.id, f.antes])),
      });
      UI.closeModal(st.ov);
      UI.toast(`Precio base actualizado en ${r.cambiados} producto${r.cambiados === 1 ? '' : 's'}`);
      Pages.productos();
    } catch (e) {
      UI.toast(e.message, 'error', 6000);
      if (e.status === 409 || e.status === 400) Pages.productos._pmPrevia();   // precios actuales, la selección queda
    }
  });
};
