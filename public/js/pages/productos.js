/* pages/productos.js */
Pages.productos = async function() {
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
              <thead><tr><th>Imagen</th><th>Nombre</th><th>Precio</th><th>Descripción</th><th></th></tr></thead>
              <tbody>
                ${catProds.map(p => `
                  <tr>
                    <td><img src="${p.imagen||'/img/no-image.svg'}" style="width:44px;height:44px;object-fit:cover;border-radius:6px;border:1px solid var(--border)" onerror="this.src='/img/no-image.svg'"></td>
                    <td style="font-weight:600">${p.nombre}</td>
                    <td class="font-mono" style="color:var(--amber)">${UI.money(p.precio_base ?? p.precio,sym)}</td>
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
      <div class="form-group"><label>Precio *</label><input class="form-control" id="pf-precio" type="number" step="0.01" value="${prod?.precio_base ?? prod?.precio ?? ''}"></div>
    </div>
    <div class="form-group"><label>Descripción</label><input class="form-control" id="pf-desc" value="${prod?.descripcion||''}"></div>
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
    title: 'Nuevo Producto', size: 'modal-md', body,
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
    title: 'Editar Producto', size: 'modal-md', body,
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

  try {
    const url = id ? `/api/productos/${id}` : '/api/productos';
    const method = id ? 'PUT' : 'POST';
    await API.upload(url, fd, method);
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
