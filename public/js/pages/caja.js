/* pages/caja.js */
Pages.caja = async function() {
  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');
  const sym     = App.config().moneda || '$';
  const hoy     = new Date().toLocaleDateString('sv');

  hdrAct.innerHTML = `<button class="btn btn-ghost btn-sm" onclick="Pages.caja()">${UI.icons.reload}</button>`;
  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;

  try {
    const [res, barVentas] = await Promise.all([
      API.get(`/api/resumen?fecha=${hoy}`),
      API.get(`/api/bar/ventas?fecha=${hoy}`)
    ]);

    const ppMap = {};
    for (const pp of (res.por_forma_pago || [])) ppMap[pp.forma_pago] = pp.total;
    // Campo del cierre visible si la forma de pago está activa o si hoy hubo cobros con ella
    const _activos = UI.mediosActivos();
    const verCampo = m => _activos.includes(m) || parseFloat(ppMap[m] || 0) > 0;

    const totalBar      = barVentas.reduce((s, v) => s + parseFloat(v.precio || 0), 0);
    const totalMesas    = (res.detalle || []).reduce((s, d) => s + parseFloat(d.total || 0), 0);
    const totalDelivery = (res.detalle_delivery || []).reduce((s, d) => s + parseFloat(d.total || 0), 0);
    const totalDia      = totalMesas + totalBar + totalDelivery;
    Pages.caja._detalle = res.detalle || [];

    // Si no hay apertura para hoy, mostrar pantalla de abrir turno
    if (App.cajaSinApertura()) {
      const rol        = App.user().rol;
      const puedeAbrir = ['admin','caja','owner'].includes(rol);
      content.innerHTML = `
        <div class="empty-state" style="padding-top:80px">
          <div style="font-size:56px;margin-bottom:12px">🔒</div>
          <h3 style="margin-bottom:8px">Turno sin abrir</h3>
          ${puedeAbrir
            ? `<p style="color:var(--text3);margin-bottom:24px">Abrí el turno para comenzar a operar.</p>
               <button class="btn btn-primary" onclick="App.abrirCaja()">Abrir Turno</button>`
            : `<p style="color:var(--text3)">El cajero aún no abrió el turno del día.</p>`}
        </div>`;
      return;
    }

    // Si hay un cierre activo, mostrar estado cerrado
    const cierre = App.cajaCierre();
    if (cierre) {
      App.setCajaAbierta(false);
      const c            = cierre;
      const rol          = App.user().rol;
      const puedeReabrir = rol === 'admin' || rol === 'caja' || rol === 'owner';
      const fechaHora    = c.created_at ? UI.fmtDateTime(c.created_at) : c.fecha;
      content.innerHTML = `
        <div class="empty-state" style="padding-top:60px">
          <div class="empty-icon" style="font-size:48px">🔒</div>
          <h3 style="color:var(--green);margin-bottom:6px">Caja cerrada</h3>
          <p style="color:var(--text2);margin-bottom:4px">Cerrada: <strong>${fechaHora}</strong></p>
          <p style="color:var(--text3);margin-bottom:8px">Un solo cierre por día: para seguir operando hoy, reabrí este cierre.</p>
          <p style="color:var(--text2);margin-bottom:16px">
            Ventas: <strong>${UI.money(c.total_ventas, sym)}</strong> &nbsp;|&nbsp;
            Gastos: <strong>${UI.money(c.total_gastos, sym)}</strong> &nbsp;|&nbsp;
            Diferencia: <strong>${UI.money(c.diferencia, sym)}</strong>
          </p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
            <button class="btn btn-primary" onclick="App.navigate('reporte')">Ver Reporte del día</button>
            ${puedeReabrir ? `<button class="btn btn-ghost" onclick="Pages.caja._reabrir(${c.id})">Reabrir Caja</button>` : ''}
          </div>
        </div>`;
      return;
    }

    content.innerHTML = `
      <!-- Stats -->
      <div class="stats-row">
        <div class="stat-card">
          <div class="stat-label">Mesas</div>
          <div class="stat-value">${UI.money(totalMesas, sym)}</div>
          <div class="stat-sub">${(res.detalle||[]).length} cobro${(res.detalle||[]).length !== 1 ? 's' : ''}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Barra</div>
          <div class="stat-value" style="color:var(--blue)">${UI.money(totalBar, sym)}</div>
          <div class="stat-sub">${barVentas.length} item${barVentas.length !== 1 ? 's' : ''}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Delivery</div>
          <div class="stat-value" style="color:var(--green)">${UI.money(totalDelivery, sym)}</div>
          <div class="stat-sub">${(res.detalle_delivery||[]).length} pedido${(res.detalle_delivery||[]).length !== 1 ? 's' : ''}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Total del día</div>
          <div class="stat-value" style="color:var(--amber)">${UI.money(totalDia, sym)}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Gastos</div>
          <div class="stat-value" style="color:var(--red)">${UI.money(res.total_gastos, sym)}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Neto</div>
          <div class="stat-value" style="color:${(totalDia - res.total_gastos) >= 0 ? 'var(--green)' : 'var(--red)'}">
            ${UI.money(totalDia - res.total_gastos, sym)}
          </div>
        </div>
      </div>

      <!-- Cuerpo principal + Cierre -->
      <div class="caja-layout" style="display:grid;grid-template-columns:1fr 300px;gap:14px;align-items:start">

        <!-- Columna izquierda: tablas -->
        <div style="display:flex;flex-direction:column;gap:14px">

          <!-- Mesas -->
          <div class="card">
            <div class="card-header">
              <div class="card-title">Mesas cobradas</div>
              <span class="badge badge-amber">${UI.money(totalMesas, sym)}</span>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Mesa</th><th>Hora</th><th>Pago</th><th style="text-align:right">Total</th></tr></thead>
                <tbody>
                  ${(res.detalle||[]).length === 0
                    ? '<tr><td colspan="4" style="text-align:center;color:var(--text3);padding:24px">Sin movimientos</td></tr>'
                    : (res.detalle||[]).map(d => {
                        const fp2  = d.forma_pago2 && d.monto_pago2 > 0;
                        const badge = fp2
                          ? `<span class="badge badge-green">${d.forma_pago}</span> <span style="color:var(--text3);font-size:11px">+</span> <span class="badge badge-green">${d.forma_pago2}</span>`
                          : `<span class="badge badge-green">${d.forma_pago || '—'}</span>`;
                        return `<tr style="cursor:pointer" title="Clic para editar pago"
                                     onclick="Pages.caja._editPago(${d.id},'${sym}')">
                          <td>${d.mesa}</td>
                          <td class="text-muted">${UI.fmtTime(d.cerrada_at)}</td>
                          <td>${badge}</td>
                          <td class="font-mono" style="color:var(--amber);font-weight:700;text-align:right">${UI.money(d.total, sym)}</td>
                        </tr>`;
                      }).join('')}
                </tbody>
              </table>
            </div>
          </div>

          <!-- Delivery -->
          <div class="card">
            <div class="card-header">
              <div class="card-title">🛵 Delivery</div>
              <span class="badge" style="background:var(--green);color:#fff">${UI.money(totalDelivery, sym)}</span>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>#</th><th>Cliente</th><th>Entrega</th><th>Hora cobro</th><th>Pago</th><th style="text-align:right">Total</th></tr></thead>
                <tbody>
                  ${(res.detalle_delivery||[]).length === 0
                    ? '<tr><td colspan="6" style="text-align:center;color:var(--text3);padding:24px">Sin deliveries entregados</td></tr>'
                    : (res.detalle_delivery||[]).map(d => `<tr>
                        <td class="text-muted">#${d.id}</td>
                        <td style="font-weight:600">${d.mesa}</td>
                        <td class="text-muted">${d.hora_entrega || '—'}</td>
                        <td class="text-muted">${UI.fmtTime(d.cerrada_at)}</td>
                        <td><span class="badge badge-green">${d.forma_pago || '—'}</span></td>
                        <td class="font-mono" style="color:var(--green);font-weight:700;text-align:right">${UI.money(d.total, sym)}</td>
                      </tr>`).join('')}
                </tbody>
              </table>
            </div>
          </div>

          <!-- Bar -->
          <div class="card">
            <div class="card-header">
              <div class="card-title">Barra</div>
              <div style="display:flex;gap:6px;align-items:center">
                <span class="badge" style="background:var(--blue);color:#fff">${UI.money(totalBar, sym)}</span>
                <button class="btn btn-ghost btn-sm" onclick="printWindow('/print/bar-resumen?fecha=${hoy}')">${UI.icons.print} Detalle</button>
              </div>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Hora</th><th>Producto</th><th>Operario</th><th style="text-align:right">Precio</th></tr></thead>
                <tbody>
                  ${barVentas.length === 0
                    ? '<tr><td colspan="4" style="text-align:center;color:var(--text3);padding:24px">Sin ventas de bar</td></tr>'
                    : barVentas.map(v => `<tr>
                        <td class="text-muted">${UI.fmtTime(v.created_at)}</td>
                        <td>${v.producto_nombre}</td>
                        <td class="text-muted" style="font-size:11px">${v.usuario_nombre || '—'}</td>
                        <td class="font-mono" style="color:var(--blue);font-weight:700;text-align:right">${UI.money(v.precio, sym)}</td>
                      </tr>`).join('')}
                </tbody>
              </table>
            </div>
          </div>

        </div>

        <!-- Cierre -->
        <div class="card caja-sticky" style="position:sticky;top:14px">
          <div class="card-header"><div class="card-title">Cierre de Caja</div></div>
          <div class="form-group" style="${verCampo('efectivo') ? '' : 'display:none'}"><label>Efectivo contado</label>
            <input class="form-control" id="cc-ef" type="number" step="0.01" placeholder="0.00">
          </div>
          <div class="form-group" style="${verCampo('tarjeta') ? '' : 'display:none'}"><label>Tarjeta</label>
            <input class="form-control" id="cc-tar" type="number" step="0.01" placeholder="0.00">
          </div>
          <div class="form-group" style="${verCampo('transferencia') ? '' : 'display:none'}"><label>Transferencia</label>
            <input class="form-control" id="cc-tra" type="number" step="0.01" placeholder="0.00">
          </div>
          <div class="form-group"><label>Observaciones</label>
            <textarea class="form-control" id="cc-obs" rows="2"></textarea>
          </div>
          <button class="btn btn-primary w-full" style="justify-content:center"
            onclick="Pages.caja._cerrar()">Cerrar Caja y Backup</button>
        </div>

      </div>`;

  } catch(e) {
    content.innerHTML = `<div class="empty-state"><p class="text-red">${e.message}</p></div>`;
  }
};

Pages.caja._editPago = function(id, sym) {
  const detalleArr = Pages.caja._detalle || [];
  const d = detalleArr.find(x => x.id === id);
  if (!d) return;

  const split0 = !!(d.forma_pago2 && parseFloat(d.monto_pago2 || 0) > 0);
  const m2_0   = parseFloat(d.monto_pago2 || 0);
  const m1_0   = d.total - m2_0;
  // Formas de pago activas + las que esta orden ya tenía (aunque hoy estén desactivadas)
  const yaTenia = [d.forma_pago, split0 ? d.forma_pago2 : ''].filter(Boolean);
  const opts = (sel) => UI.mediosOptions(sel, yaTenia);
  const activos = UI.mediosActivos();
  const puedeDividir = split0 || activos.length + yaTenia.filter(m => !activos.includes(m)).length >= 2;
  const m2def = d.forma_pago2 || activos.find(m => m !== (d.forma_pago || activos[0])) || activos[0];

  const tot = d.total;
  // valores iniciales al activar split: mitad/mitad redondeado
  const _halfA = split0 ? m1_0.toFixed(2) : (Math.floor(tot / 2 * 100) / 100).toFixed(2);
  const _halfB = split0 ? m2_0.toFixed(2) : (tot - Math.floor(tot / 2 * 100) / 100).toFixed(2);

  UI.modal({
    title: `${d.mesa} — Modificar pago`,
    size: 'modal-sm',
    body: `
      <p style="color:var(--text3);margin-bottom:16px">
        Total: <strong>${UI.money(tot, sym)}</strong>&nbsp;&nbsp;${UI.fmtTime(d.cerrada_at)}
      </p>
      <div id="ep-single" style="${split0?'display:none':''}">
        <div class="form-group">
          <label>Método de pago</label>
          <select class="form-control" id="ep-m1">${opts(d.forma_pago||activos[0])}</select>
        </div>
      </div>
      <div id="ep-splitrow" style="${split0?'display:flex;flex-direction:column;gap:8px':'display:none'}">
        <div class="form-group" style="margin:0">
          <label style="font-size:12px">Método 1</label>
          <select class="form-control" id="ep-m1b">${opts(d.forma_pago||activos[0])}</select>
        </div>
        <div class="form-group" style="margin:0">
          <label style="font-size:12px">Monto método 1</label>
          <input class="form-control font-mono" type="number" step="0.01" id="ep-mm1"
                 value="${_halfA}"
                 oninput="(function(v){var r=Math.max(0,${tot}-parseFloat(v||0));document.getElementById('ep-mm2').value=r.toFixed(2);document.getElementById('ep-resto').textContent=r<=0?'':'Resta: ${sym}'+r.toLocaleString('es-AR')})(this.value)">
        </div>
        <div class="form-group" style="margin:0">
          <label style="font-size:12px">Método 2</label>
          <select class="form-control" id="ep-m2">${opts(m2def)}</select>
        </div>
        <div class="form-group" style="margin:0">
          <label style="font-size:12px">Monto método 2</label>
          <input class="form-control font-mono" type="number" step="0.01" id="ep-mm2"
                 value="${_halfB}"
                 oninput="(function(v){var r=Math.max(0,${tot}-parseFloat(v||0));document.getElementById('ep-mm1').value=r.toFixed(2);document.getElementById('ep-resto').textContent=r<=0?'':'Resta: ${sym}'+r.toLocaleString('es-AR')})(this.value)">
        </div>
        <div id="ep-resto" style="font-size:11px;color:var(--text3);text-align:right;min-height:14px"></div>
      </div>
      <div style="display:${puedeDividir ? 'flex' : 'none'};align-items:center;gap:8px;margin-top:14px">
        <input type="checkbox" id="ep-chk" ${split0?'checked':''}
          onchange="(function(on){
            document.getElementById('ep-single').style.display=on?'none':'';
            var sr=document.getElementById('ep-splitrow');
            sr.style.cssText=on?'display:flex;flex-direction:column;gap:8px':'display:none';
            if(on){
              document.getElementById('ep-m1b').value=document.getElementById('ep-m1').value;
              var half=Math.floor(${tot}/2*100)/100;
              document.getElementById('ep-mm1').value=half.toFixed(2);
              document.getElementById('ep-mm2').value=(${tot}-half).toFixed(2);
              document.getElementById('ep-mm1').focus();
            }
          })(this.checked)">
        <label for="ep-chk" style="margin:0;cursor:pointer;color:var(--text2);font-size:14px">Pago dividido (dos métodos)</label>
      </div>`,
    footer: `
      <button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
      <button class="btn btn-primary" onclick="Pages.caja._guardarPago(${d.id},${d.total})">Guardar</button>`
  });
};

Pages.caja._guardarPago = async function(id, total) {
  const split = document.getElementById('ep-chk')?.checked;
  let   fp1, fp2 = '', mp2 = 0;
  if (split) {
    fp1 = document.getElementById('ep-m1b')?.value || 'efectivo';
    fp2 = document.getElementById('ep-m2')?.value  || '';
    mp2 = parseFloat(document.getElementById('ep-mm2')?.value || 0);
    if (mp2 <= 0 || mp2 >= total) {
      UI.toast('El segundo monto debe ser mayor a 0 y menor al total', 'error'); return;
    }
    if (fp1 === fp2) {
      UI.toast('Los dos métodos deben ser diferentes', 'error'); return;
    }
  } else {
    fp1 = document.getElementById('ep-m1')?.value || 'efectivo';
  }
  try {
    await API.put(`/api/ordenes/${id}/pago`, { forma_pago: fp1, forma_pago2: fp2, monto_pago2: mp2 });
    UI.closeAllModals();
    UI.toast('Pago actualizado');
    Pages.caja();
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.caja._reabrir = function(cid) {
  UI.confirm(`¿Reabrir la caja? El cierre anterior se conserva y al volver a cerrar se registrará un nuevo cierre.`, async () => {
    try {
      await API.del(`/api/cierre/${cid}`);
      App.setCajaAbierta(true);
      await App.checkCaja();
      UI.toast('Caja reabierta');
      Pages.caja();
    } catch(e) { UI.toast(e.message, 'error'); }
  });
};

Pages.caja._cerrar = async function() {
  const _val = id => { const el = document.getElementById(id);
    return (el && el.closest('.form-group').style.display !== 'none') ? (parseFloat(el.value) || 0) : 0; };
  const ef  = _val('cc-ef');
  const tar = _val('cc-tar');
  const tra = _val('cc-tra');
  const obs = document.getElementById('cc-obs').value;
  const sym = App.config().moneda || '$';

  try {
    const mesas = await API.get('/api/mesas');
    const ocupadas = mesas.filter(m => m.orden_id);
    if (ocupadas.length > 0) {
      const nombres = ocupadas.map(m => m.nombre).join(', ');
      UI.modal({
        title: 'No se puede cerrar la caja', size: 'modal-sm',
        body: `<p style="color:var(--text2);margin-bottom:10px">Hay <strong>${ocupadas.length} mesa${ocupadas.length>1?'s':''} ocupada${ocupadas.length>1?'s':''}</strong>:</p>
               <p style="color:var(--amber);font-weight:600">${nombres}</p>
               <p style="color:var(--text3);font-size:12px;margin-top:10px">Cerrá o cobrá todas las mesas antes de cerrar la caja.</p>`,
        footer: `<button class="btn btn-primary" onclick="UI.closeModal(this)">Entendido</button>`
      });
      return;
    }
  } catch(e) { UI.toast(e.message, 'error'); return; }

  UI.confirm(`¿Cerrar la caja ahora?<br>Se creará un backup. Los datos quedan disponibles en Reporte.`, async () => {
    try {
      const res = await API.post('/api/cierre', { efectivo: ef, tarjeta: tar, transferencia: tra, observaciones: obs });
      App.setCajaAbierta(false);
      await App.checkCaja();
      UI.toast(`Caja cerrada. Diferencia: ${UI.money(res.diferencia, sym)}`);
      Pages.caja();
    } catch(e) { UI.toast(e.message, 'error'); }
  });
};
