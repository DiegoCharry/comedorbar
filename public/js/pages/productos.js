/* pages/productos.js */
Pages.productos = async function() {
  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');

  hdrAct.innerHTML = `
    <button class="btn btn-ghost btn-sm" onclick="Pages.productos()">${UI.icons.reload}</button>
    <button class="btn btn-ghost btn-sm" onclick="Pages.productos.nuevaCat()">+ Categoría</button>
    <button class="btn btn-ghost btn-sm" onclick="Pages.productos.catalogoPres()">Presentaciones</button>
    <button class="btn btn-ghost btn-sm" onclick="Pages.productos.subaCategoria()">Suba por categoría %</button>
    <button class="btn btn-primary btn-sm" onclick="Pages.productos.nuevo()">${UI.icons.plus} Producto</button>
  `;
  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;

  try {
    const [cats, prods] = await Promise.all([
      API.get('/api/productos/categorias'),
      API.get('/api/productos')
    ]);
    const sym = App.config().moneda || '$';

    let html = '';
    for (const cat of cats) {
      const catProds = prods.filter(p => p.categoria_id === cat.id);
      html += `
        <div class="card mb-16">
          <div class="card-header">
            <div class="flex-center gap-8">
              <span style="width:10px;height:10px;border-radius:50%;background:${cat.color};display:inline-block"></span>
              <span class="card-title">${cat.nombre}</span>
              <span class="text-muted text-sm">(${catProds.length})</span>
            </div>
            <div class="flex gap-8">
              <button class="btn btn-ghost btn-sm" onclick="Pages.productos.editCat(${cat.id},'${cat.nombre}','${cat.color}',${cat.orden},'${cat.sector||'cocina'}')">${UI.icons.edit}</button>
            </div>
          </div>
          ${catProds.length === 0 ? '<p class="text-muted text-sm">Sin productos</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Imagen</th><th>Nombre</th><th>Precio base</th><th>Presentaciones</th><th>Descripción</th><th></th></tr></thead>
              <tbody>
                ${catProds.map(p => `
                  <tr>
                    <td><img src="${p.imagen||'/img/no-image.svg'}" style="width:44px;height:44px;object-fit:cover;border-radius:6px;border:1px solid var(--border)" onerror="this.src='/img/no-image.svg'"></td>
                    <td style="font-weight:600">${p.nombre}</td>
                    <td class="font-mono" style="color:var(--amber)">${UI.money(p.precio_base ?? p.precio,sym)}</td>
                    <td class="text-sm">${(p.presentaciones || []).length
                      ? p.presentaciones.map(x => `<div style="white-space:nowrap">${UI.pres.esc(x.nombre)} <span class="font-mono">${UI.money(x.precio,sym)}</span>
                          <span class="pres-origen">${x.origen === 'automatico' ? '' : UI.pres.esc(x.origen_txt)}</span></div>`).join('')
                      : '<span class="text-muted">—</span>'}</td>
                    <td class="text-muted text-sm">${p.descripcion||'—'}</td>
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
    content.innerHTML = `<div class="empty-state"><p class="text-red">${e.message}</p></div>`;
  }
};

Pages.productos._formBody = async function(prod = null) {
  const cats = await API.get('/api/productos/categorias');
  return `
    <div class="form-group"><label>Nombre *</label><input class="form-control" id="pf-nombre" value="${prod?.nombre||''}"></div>
    <div class="form-row">
      <div class="form-group"><label>Categoría *</label>
        <select class="form-control" id="pf-cat">
          ${cats.map(c => `<option value="${c.id}" ${prod?.categoria_id==c.id?'selected':''}>${c.nombre}</option>`).join('')}
        </select>
      </div>
      <div class="form-group"><label>Precio base * <span class="pres-origen">(precio de la Pinta / referencia)</span></label><input class="form-control" id="pf-precio" type="number" step="0.01" min="0" value="${prod?.precio_base ?? prod?.precio ?? ''}" oninput="Pages.productos._presCalc()"></div>
    </div>
    <div class="form-group"><label>Descripción</label><input class="form-control" id="pf-desc" value="${prod?.descripcion||''}"></div>
    ${await Pages.productos._presSeccion(prod)}
    <div class="form-group">
      <label>Imagen del producto</label>
      <div style="display:flex;align-items:center;gap:12px">
        <img id="pf-img-preview" src="${prod?.imagen||'/img/no-image.svg'}" class="img-preview" onerror="this.src='/img/no-image.svg'">
        <div>
          <input type="file" id="pf-img-file" accept="image/*" style="display:none" onchange="Pages.productos._previewImg(this)">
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
};

Pages.productos._save = async function(id) {
  const nombre      = document.getElementById('pf-nombre').value.trim();
  const categoria_id= document.getElementById('pf-cat').value;
  const precio      = document.getElementById('pf-precio').value;
  const descripcion = document.getElementById('pf-desc').value.trim();
  const imgFile     = document.getElementById('pf-img-file').files[0];

  if (!nombre || !precio) return UI.toast('Nombre y precio requeridos','warn');

  const fd = new FormData();
  fd.append('nombre', nombre);
  fd.append('categoria_id', categoria_id);
  fd.append('precio', precio);
  fd.append('descripcion', descripcion);
  if (imgFile) fd.append('imagen', imgFile);

  const pres = Pages.productos._presLeer();
  if (pres.error) return UI.toast(pres.error, 'warn');
  try {
    const url = id ? `/api/productos/${id}` : '/api/productos';
    const method = id ? 'PUT' : 'POST';
    const res = await API.upload(url, fd, method);
    const pid = id || res.id;
    // Presentaciones: se guardan todas las filas (el servidor solo registra lo que cambió)
    // (las inactivas en el catalogo no se tocan: quedan como estaban para cuando se reactiven)
    const guardar = pres.lista.filter(x => x._cat).map(({ _cat, ...x }) => x);
    if (pid && guardar.length) await API.put(`/api/productos/${pid}/presentaciones`, { presentaciones: guardar });
    UI.closeAllModals();
    UI.toast(id ? 'Producto actualizado' : 'Producto creado');
    Pages.productos();
  } catch(e) { UI.toast(e.message,'error'); }
};

Pages.productos.del = function(id) {
  UI.confirm('¿Desactivar este producto?', async () => {
    try { await API.del(`/api/productos/${id}`); UI.toast('Producto desactivado'); Pages.productos(); }
    catch(e) { UI.toast(e.message,'error'); }
  });
};

Pages.productos.nuevaCat = function() {
  UI.modal({
    title: 'Nueva Categoría', size: 'modal-sm',
    body: `
      <div class="form-group"><label>Nombre</label><input class="form-control" id="cat-nombre" placeholder="Bebidas Frías"></div>
      <div class="form-row">
        <div class="form-group"><label>Orden</label><input class="form-control" id="cat-orden" type="number" value="0"></div>
        <div class="form-group"><label>Color</label><input class="form-control" id="cat-color" type="color" value="#1a3a5c" style="height:40px;padding:4px"></div>
      </div>
      <div class="form-group"><label>Sector de comanda</label>
        <select class="form-control" id="cat-sector">
          <option value="cocina">Cocina</option>
          <option value="barra">Barra</option>
        </select>
      </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.productos._saveCat(null)">Guardar</button>`
  });
};

Pages.productos.editCat = function(id, nombre, color, orden, sector) {
  sector = sector || 'cocina';
  UI.modal({
    title: 'Editar Categoría', size: 'modal-sm',
    body: `
      <div class="form-group"><label>Nombre</label><input class="form-control" id="cat-nombre" value="${nombre}"></div>
      <div class="form-row">
        <div class="form-group"><label>Orden</label><input class="form-control" id="cat-orden" type="number" value="${orden}"></div>
        <div class="form-group"><label>Color</label><input class="form-control" id="cat-color" type="color" value="${color}" style="height:40px;padding:4px"></div>
      </div>
      <div class="form-group"><label>Sector de comanda</label>
        <select class="form-control" id="cat-sector">
          <option value="cocina" ${sector==='cocina'?'selected':''}>Cocina</option>
          <option value="barra" ${sector==='barra'?'selected':''}>Barra</option>
        </select>
      </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.productos._saveCat(${id})">Guardar</button>`
  });
};

Pages.productos._saveCat = async function(id) {
  const nombre = document.getElementById('cat-nombre').value.trim();
  const orden  = parseInt(document.getElementById('cat-orden').value) || 0;
  const color  = document.getElementById('cat-color').value;
  const sector = document.getElementById('cat-sector').value;
  if (!nombre) return UI.toast('Nombre requerido','warn');
  try {
    if (id) await API.put(`/api/productos/categorias/${id}`, { nombre, orden, color, activa: 1, sector });
    else    await API.post('/api/productos/categorias', { nombre, orden, color, sector });
    UI.closeAllModals();
    UI.toast(id ? 'Categoría actualizada' : 'Categoría creada');
    Pages.productos();
  } catch(e) { UI.toast(e.message,'error'); }
};

/* ── Presentaciones del producto (admin/owner) ───────────────────────────────
   Una fila por presentacion del catalogo: casilla "se vende", recargo % y precio fijo
   opcionales, y el precio resultante EN VIVO calculado por el servidor
   (POST /api/precios/simular, la misma funcion que al vender). */
Pages.productos._pres = [];        // filas del formulario abierto
Pages.productos._presSeccion = async function(prod) {
  let filas;
  try {
    if (prod) filas = (await API.get(`/api/productos/${prod.id}/presentaciones`)).presentaciones;
    else filas = (await API.get('/api/presentaciones')).filter(x => x.activo)
                   .map(x => ({ presentacion_id: x.id, nombre: x.nombre, factor: x.factor, activo: false,
                                activo_catalogo: 1, recargo_pct: null, precio_fijo: null }));
  } catch (e) { return `<p class="text-red text-sm">Presentaciones: ${UI.pres.esc(e.message)}</p>`; }
  Pages.productos._pres = filas;
  if (!filas.length) return '';
  const v = x => x == null ? '' : x;
  setTimeout(() => Pages.productos._presCalc(), 0);
  return `
    <div class="form-group" id="pf-pres">
      <label>Presentaciones <span class="pres-origen">— sin ninguna marcada, se vende como hasta ahora (un solo precio)</span></label>
      <table class="pres-edit">
        <thead><tr><th>Se vende</th><th>Presentación</th><th>Recargo %</th><th>Precio fijo</th><th>Precio de venta</th><th></th></tr></thead>
        <tbody>
          ${filas.map((f, i) => `
          <tr id="pfp-row-${i}" class="${f.activo ? '' : 'off'}">
            <td><input type="checkbox" id="pfp-act-${i}" ${f.activo ? 'checked' : ''} ${f.activo_catalogo ? '' : 'disabled'}
                 onchange="Pages.productos._presCalc()"></td>
            <td><b>${UI.pres.esc(f.nombre)}</b> <span class="pres-origen">× ${f.factor}${f.activo_catalogo ? '' : ' · inactiva en el catálogo'}</span></td>
            <td><input class="form-control" id="pfp-rec-${i}" type="number" step="0.1" min="-100" max="500" placeholder="—"
                 value="${v(f.recargo_pct)}" oninput="Pages.productos._presCalc()"></td>
            <td><input class="form-control" id="pfp-fijo-${i}" type="number" step="0.01" min="0" placeholder="automático"
                 value="${v(f.precio_fijo)}" oninput="Pages.productos._presCalc()"></td>
            <td><div class="font-mono" id="pfp-precio-${i}" style="font-weight:700;color:var(--amber)">…</div>
                <div class="pres-origen" id="pfp-origen-${i}"></div>
                <div class="pres-aviso" id="pfp-aviso-${i}"></div></td>
            <td><button type="button" class="btn btn-ghost btn-sm" id="pfp-auto-${i}" title="Borra el precio fijo"
                 onclick="document.getElementById('pfp-fijo-${i}').value='';Pages.productos._presCalc()">Volver a automático</button></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
};

/* Lee las filas del formulario. {lista:[{presentacion_id, activo, recargo_pct, precio_fijo}]} o {error}. */
Pages.productos._presLeer = function() {
  const lista = [];
  for (let i = 0; i < Pages.productos._pres.length; i++) {
    const f = Pages.productos._pres[i];
    const act = document.getElementById(`pfp-act-${i}`);
    if (!act) continue;
    const rec  = document.getElementById(`pfp-rec-${i}`).value.trim();
    const fijo = document.getElementById(`pfp-fijo-${i}`).value.trim();
    if (rec !== '' && (isNaN(+rec) || +rec < -100 || +rec > 500)) return { error: `${f.nombre}: el recargo tiene que estar entre -100 y 500`, lista };
    if (fijo !== '' && (isNaN(+fijo) || +fijo < 0)) return { error: `${f.nombre}: el precio fijo no puede ser negativo`, lista };
    lista.push({ presentacion_id: f.presentacion_id, activo: act.checked ? 1 : 0, _cat: !!f.activo_catalogo,
                 recargo_pct: rec === '' ? null : +rec, precio_fijo: fijo === '' ? null : +fijo });
  }
  return { lista };
};

Pages.productos._presTimer = null;
Pages.productos._presCalc = function() {
  clearTimeout(Pages.productos._presTimer);
  Pages.productos._presTimer = setTimeout(Pages.productos._presCalcYa, 200);
};
Pages.productos._presCalcYa = async function() {
  const { lista, error } = Pages.productos._presLeer();
  if (!lista.length) return;
  const sym  = App.config().moneda || '$';
  const base = parseFloat(document.getElementById('pf-precio')?.value) || 0;
  lista.forEach((x, i) => {
    document.getElementById(`pfp-row-${i}`)?.classList.toggle('off', !x.activo);
    document.getElementById(`pfp-auto-${i}`).style.visibility = x.precio_fijo == null ? 'hidden' : '';
  });
  if (error) return;
  let res;
  try { res = await API.post('/api/precios/simular', { precio_base: base, presentaciones: lista }); }
  catch (e) { return; }
  res.presentaciones.forEach((r, i) => {
    const el = id => document.getElementById(`${id}-${i}`);
    if (!el('pfp-precio')) return;
    el('pfp-precio').textContent = UI.money(r.precio, sym);
    el('pfp-origen').textContent = r.origen_txt + (r.redondeado ? ` · redondeo ${res.redondeo}` : '');
    // Aviso NO bloqueante: el fijo se aleja mas de 15% del automatico
    const lejos = r.origen === 'fijo' && r.automatico > 0 && Math.abs(r.precio - r.automatico) / r.automatico > 0.15;
    el('pfp-aviso').textContent = lejos ? `⚠ fijo ${UI.money(r.precio, sym)} vs. automático ${UI.money(r.automatico, sym)}` : '';
  });
};

/* ── Catálogo de presentaciones ─────────────────────────────────────────────── */
Pages.productos.catalogoPres = async function() {
  let lista;
  try { lista = await API.get('/api/presentaciones'); } catch (e) { return UI.toast(e.message, 'error'); }
  Pages.productos._catPres = lista;
  const unos = lista.filter(x => x.activo && +x.factor === 1);
  const ov = UI.modal({
    title: 'Presentaciones', size: 'modal-lg',
    body: `
      <p class="text-sm text-muted" style="margin-bottom:10px">El factor multiplica el precio base del producto
        (factor 1 = presentación de referencia). Cada producto elige cuáles vende en su ficha.</p>
      ${unos.length > 1 ? `<p class="pres-aviso" id="cp-aviso-f1" style="font-size:13px;margin-bottom:8px">⚠ Hay ${unos.length} presentaciones activas con factor 1
        (${unos.map(x => UI.pres.esc(x.nombre)).join(', ')}): la de referencia es la primera por orden.</p>` : ''}
      <table class="pres-edit">
        <thead><tr><th>Nombre</th><th>Factor</th><th>Orden</th><th>Activa</th><th>Productos</th><th></th></tr></thead>
        <tbody>
          ${lista.map(x => `
          <tr>
            <td><input class="form-control" id="cp-nom-${x.id}" value="${UI.pres.esc(x.nombre)}" maxlength="40"></td>
            <td><input class="form-control" id="cp-fac-${x.id}" type="number" step="0.01" min="0.01" value="${x.factor}"></td>
            <td><input class="form-control" id="cp-ord-${x.id}" type="number" value="${x.orden}" style="max-width:70px"></td>
            <td><input type="checkbox" id="cp-act-${x.id}" ${x.activo ? 'checked' : ''}></td>
            <td class="text-sm">${x.n_productos ?? 0}</td>
            <td style="white-space:nowrap">
              <button class="btn btn-primary btn-sm" onclick="Pages.productos._guardarPres(${x.id})">Guardar</button>
              <button class="btn btn-ghost btn-sm text-red" onclick="Pages.productos._borrarPres(${x.id})">${UI.icons.trash}</button>
            </td>
          </tr>`).join('')}
          <tr>
            <td><input class="form-control" id="cp-nom-new" placeholder="Nueva (ej: Jarra)" maxlength="40"></td>
            <td><input class="form-control" id="cp-fac-new" type="number" step="0.01" min="0.01" placeholder="2"></td>
            <td><input class="form-control" id="cp-ord-new" type="number" value="${lista.length + 1}" style="max-width:70px"></td>
            <td></td><td></td>
            <td><button class="btn btn-primary btn-sm" onclick="Pages.productos._guardarPres(null)">${UI.icons.plus} Agregar</button></td>
          </tr>
        </tbody>
      </table>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cerrar</button>`
  });
  return ov;
};

Pages.productos._guardarPres = async function(id) {
  const k = id ?? 'new';
  const nombre = document.getElementById(`cp-nom-${k}`).value.trim();
  const factor = parseFloat(document.getElementById(`cp-fac-${k}`).value);
  const orden  = parseInt(document.getElementById(`cp-ord-${k}`).value) || 0;
  const activo = id ? (document.getElementById(`cp-act-${k}`).checked ? 1 : 0) : 1;
  if (!nombre) return UI.toast('Nombre requerido', 'warn');
  if (!(factor > 0)) return UI.toast('El factor tiene que ser mayor que 0', 'warn');
  const guardar = async () => {
    try {
      if (id) await API.put(`/api/presentaciones/${id}`, { nombre, factor, orden, activo });
      else    await API.post('/api/presentaciones', { nombre, factor, orden, activo });
      UI.toast('Presentación guardada');
      UI.closeAllModals();
      Pages.productos();                       // la lista muestra los precios nuevos
      await Pages.productos.catalogoPres();
    } catch (e) { UI.toast(e.message, 'error'); }
  };
  const old = (Pages.productos._catPres || []).find(x => x.id === id);
  if (old && +old.factor !== factor) {
    // Cambiar el factor cambia el precio automatico de todos los productos que la venden
    const n = old.n_productos || 0;
    return UI.confirm(`Cambiar el factor de <b>${UI.pres.esc(old.nombre)}</b> de ${old.factor} a ${factor} cambia el precio
      automático en <b>${n} producto${n === 1 ? '' : 's'}</b> (los precios fijos no cambian). ¿Seguir?`, guardar);
  }
  guardar();
};

Pages.productos._borrarPres = function(id) {
  const x = (Pages.productos._catPres || []).find(p => p.id === id);
  UI.confirm(`¿Borrar la presentación <b>${UI.pres.esc(x?.nombre)}</b>? Si ya se usó en productos o ventas no se puede: desactivala.`, async () => {
    try { await API.del(`/api/presentaciones/${id}`); UI.toast('Presentación borrada'); UI.closeAllModals(); Pages.productos.catalogoPres(); }
    catch (e) { UI.toast(e.message, 'error'); }
  });
};

/* ── Suba masiva por categoría: SOLO el precio base ─────────────────────────── */
Pages.productos.subaCategoria = async function() {
  const cats = await API.get('/api/productos/categorias');
  UI.modal({
    title: 'Suba de precios por categoría', size: 'modal-md',
    body: `
      <p class="text-sm text-muted" style="margin-bottom:10px">Cambia solo el <b>precio base</b> de los productos activos de la categoría
        (redondeado según Configuración). Los precios fijos y los recargos no cambian.</p>
      <div class="form-row">
        <div class="form-group"><label>Categoría</label>
          <select class="form-control" id="sc-cat">${cats.map(c => `<option value="${c.id}">${UI.pres.esc(c.nombre)}</option>`).join('')}</select></div>
        <div class="form-group"><label>Porcentaje (ej: 10 o -5)</label>
          <input class="form-control" id="sc-pct" type="number" step="0.1" placeholder="10"></div>
      </div>
      <button class="btn btn-ghost btn-sm" onclick="Pages.productos._subaPrevia()">Ver vista previa</button>
      <div id="sc-previa" style="margin-top:12px;max-height:320px;overflow:auto"></div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" id="sc-ok" disabled onclick="Pages.productos._subaConfirmar()">Aplicar</button>`
  });
  document.getElementById('sc-cat').onchange = document.getElementById('sc-pct').oninput = () => {
    document.getElementById('sc-ok').disabled = true; document.getElementById('sc-previa').innerHTML = '';
  };
};

Pages.productos._subaDatos = () => ({ cid: document.getElementById('sc-cat').value, pct: parseFloat(document.getElementById('sc-pct').value) });

Pages.productos._subaPrevia = async function() {
  const { cid, pct } = Pages.productos._subaDatos();
  if (!pct) return UI.toast('Indicá el porcentaje', 'warn');
  const sym = App.config().moneda || '$';
  try {
    const r = await API.post(`/api/productos/categorias/${cid}/subir-precio`, { pct });
    document.getElementById('sc-previa').innerHTML = r.productos.length === 0 ? '<p class="text-muted">Sin productos activos</p>' : `
      <table class="pres-edit"><thead><tr><th>Producto</th><th>Base antes</th><th>Base después</th><th>Fijos (no cambian)</th></tr></thead><tbody>
      ${r.productos.map(p => `<tr><td>${UI.pres.esc(p.nombre)}</td><td class="font-mono">${UI.money(p.antes, sym)}</td>
        <td class="font-mono" style="color:var(--amber)">${UI.money(p.despues, sym)}</td>
        <td class="pres-origen">${p.fijos_sin_cambio.map(UI.pres.esc).join(', ') || '—'}</td></tr>`).join('')}
      </tbody></table>
      <p class="pres-origen" style="margin-top:6px">${r.categoria}: ${r.pct > 0 ? '+' : ''}${r.pct}% · redondeo a ${r.redondeo}</p>`;
    document.getElementById('sc-ok').disabled = !r.productos.length;
  } catch (e) { UI.toast(e.message, 'error'); }
};

Pages.productos._subaConfirmar = function() {
  const { cid, pct } = Pages.productos._subaDatos();
  const cat = document.getElementById('sc-cat').selectedOptions[0]?.textContent;
  UI.confirm(`¿Aplicar ${pct > 0 ? '+' : ''}${pct}% al precio base de <b>${UI.pres.esc(cat)}</b>? Queda en el registro.`, async () => {
    try {
      const r = await API.post(`/api/productos/categorias/${cid}/subir-precio`, { pct, confirmar: true });
      UI.closeAllModals(); UI.toast(`Precio base actualizado en ${r.cambiados} producto${r.cambiados === 1 ? '' : 's'}`);
      Pages.productos();
    } catch (e) { UI.toast(e.message, 'error'); }
  });
};
