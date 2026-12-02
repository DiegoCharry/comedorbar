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


    const totalBar      = barVentas.reduce((s, v) => s + parseFloat(v.precio || 0), 0);
    const totalMesas    = (res.detalle || []).reduce((s, d) => s + parseFloat(d.total || 0), 0);
    const totalDelivery = (res.detalle_delivery || []).reduce((s, d) => s + parseFloat(d.total || 0), 0);
    const totalDia      = totalMesas + totalBar + totalDelivery;
    Pages.caja._detalle = res.detalle || [];

    // Turno de una jornada ya terminada que nadie cerro: se puede cerrar (o abrir el de hoy)
    if (App.cajaSinApertura() && App.cajaTurnoVencido()) {
      Pages.caja._renderVencido(content, sym);
      return;
    }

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
          ${c.veces_reabierto ? `<p style="color:var(--amber);font-size:12px;margin-bottom:4px">Reabierto ${c.veces_reabierto} ${c.veces_reabierto === 1 ? 'vez' : 'veces'}: este cierre incluye todo el turno.</p>` : ''}
          <p style="color:var(--text3);margin-bottom:8px">Un solo cierre por jornada: para seguir operando en esta jornada, reabrí este cierre.</p>
          <p style="color:var(--text2);margin-bottom:16px">
            Ventas: <strong>${UI.money(c.total_ventas, sym)}</strong> &nbsp;|&nbsp;
            Gastos: <strong>${UI.money(c.total_gastos, sym)}</strong> &nbsp;|&nbsp;
            ${Pages.caja._difTexto(c, sym)}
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
          ${Pages.caja._avisoSinCerrar()}
          <div id="cc-turno" style="font-size:12px;color:var(--text3);margin-bottom:10px">Cargando turno…</div>
          <div class="form-group"><label>Efectivo contado</label>
            <input class="form-control" id="cc-ef" type="number" step="0.01" min="0" placeholder="Contá el efectivo de la caja">
          </div>
          <div id="cc-medios"></div>
          <div class="form-group"><label>Observaciones</label>
            <textarea class="form-control" id="cc-obs" rows="2"></textarea>
          </div>
          <button class="btn btn-primary w-full" style="justify-content:center"
            onclick="Pages.caja._cerrar()">Cerrar Caja y Backup</button>
        </div>

      </div>`;
    Pages.caja._cargarPrevio(sym);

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
  UI.modal({
    title: '¿Reabrir la caja?', size: 'modal-sm',
    body: `<p style="color:var(--text2);line-height:1.5">Este cierre queda como <b>Reemplazado</b>: no se borra (se ve en el
             historial con su efectivo y su diferencia) pero deja de contar.</p>
           <p style="color:var(--text3);font-size:12px;line-height:1.5;margin:8px 0 12px">Al volver a cerrar, el cierre nuevo incluye
             <b>todo el turno</b> desde el inicio (mismo fondo inicial): contá otra vez todo el efectivo de la caja.</p>
           <div class="form-group"><label>Motivo (opcional)</label>
             <input class="form-control" id="reab-motivo" maxlength="300" placeholder="Ej.: cerré por error, entró una mesa tarde">
           </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.caja._confirmarReabrir(${cid})">Reabrir caja</button>`
  });
  setTimeout(() => document.getElementById('reab-motivo')?.focus(), 100);
};

Pages.caja._confirmarReabrir = async function(cid) {
  const motivo = String(document.getElementById('reab-motivo')?.value || '').trim();
  UI.closeAllModals();
  try {
    await API.del(`/api/cierre/${cid}`, { motivo });
    App.setCajaAbierta(true);
    await App.checkCaja();
    UI.toast('Caja reabierta');
  } catch(e) {
    UI.toast(e.message, 'error', 6000);     // jornada terminada o turno posterior: mensaje del servidor
    await App.checkCaja();
  }
  Pages.caja();
};

/* Texto de la diferencia de un cierre: v2 = solo efectivo; v1 = calculo anterior. */
Pages.caja._difTexto = function(c, sym) {
  if ((c.version_calculo || 1) < 2) return `Diferencia (cálculo anterior): <strong>${UI.money(c.diferencia, sym)}</strong>`;
  if (c.efectivo_no_contado) return `Efectivo: <strong>Sin contar</strong>`;
  const d = parseFloat(c.diferencia || 0);
  return d === 0 ? `Efectivo: <strong>sin diferencia</strong>`
    : `${d < 0 ? 'Faltante' : 'Sobrante'} de efectivo: <strong>${UI.money(Math.abs(d), sym)}</strong>`;
};

const _fh = s => s ? `${s.slice(8,10)}/${s.slice(5,7)} ${s.slice(11,16)}` : '';

/* Lo que el sistema sabe del turno: ventana y cobros por medio ("según el sistema"). */
/* Aviso de jornada anterior sin cerrar (turno de hoy abierto) */
Pages.caja._avisoSinCerrar = function() {
  const j = App.jornadaSinCerrar && App.jornadaSinCerrar();
  return j ? `<div style="color:var(--amber);font-size:12px;margin-bottom:10px">⚠ La jornada del ${j.split('-').reverse().join('/')} quedó sin cerrar: sus ventas no tienen cierre.</div>` : '';
};

/* Turno vencido: la jornada termino y nadie cerro la caja. Se cierra con la misma tarjeta. */
Pages.caja._renderVencido = function(content, sym) {
  const t = App.cajaTurnoVencido();
  const j = String(t.fecha || '').split('-').reverse().join('/');
  const rol = App.user().rol;
  const puede = ['admin','caja','owner'].includes(rol);
  content.innerHTML = `
    <div style="max-width:460px;margin:30px auto">
      <div class="card" style="border-color:var(--amber)">
        <div class="card-header"><div class="card-title" style="color:var(--amber)">⚠ La jornada del ${j} quedó sin cerrar</div></div>
        <p style="color:var(--text2);font-size:13px;line-height:1.5;margin-bottom:12px">Cerrala ahora con el efectivo de esa jornada.
          Después vas a poder abrir el turno de hoy.</p>
        ${puede ? `
        <div id="cc-turno" style="font-size:12px;color:var(--text3);margin-bottom:10px">Cargando turno…</div>
        <div class="form-group"><label>Efectivo contado</label>
          <input class="form-control" id="cc-ef" type="number" step="0.01" min="0" placeholder="Contá el efectivo de la caja">
        </div>
        <div id="cc-medios"></div>
        <div class="form-group"><label>Observaciones</label>
          <textarea class="form-control" id="cc-obs" rows="2"></textarea>
        </div>
        <button class="btn btn-primary w-full" style="justify-content:center" onclick="Pages.caja._cerrar()">Cerrar la jornada del ${j}</button>
        <button class="btn btn-ghost w-full" style="justify-content:center;margin-top:8px" onclick="App.abrirCaja()">Abrir el turno de hoy sin cerrarla</button>`
        : `<p style="color:var(--text3)">Avisale al cajero o al encargado.</p>`}
      </div>
    </div>`;
  if (puede) Pages.caja._cargarPrevio(sym);
};

Pages.caja._cargarPrevio = async function(sym) {
  const box = document.getElementById('cc-turno'), med = document.getElementById('cc-medios');
  if (!box) return;
  try {
    const p = await API.get('/api/cierre/previo');
    Pages.caja._previo = p;
    box.innerHTML = `Jornada del <b>${p.fecha.split('-').reverse().join('/')}</b>, ventas desde ${_fh(p.desde)}`
      + (p.cruza_dias && !p.cortado_en_fin_jornada ? `<div style="color:var(--amber);margin-top:4px">⚠ El turno cruza la medianoche: el cierre incluye las ventas desde ${_fh(p.desde)}.</div>` : '')
      + (p.cortado_en_fin_jornada ? `<div style="color:var(--amber);margin-top:4px">⚠ La jornada terminó el ${_fh(p.fin_jornada)}: el cierre incluye las ventas hasta esa hora. Lo cobrado después es de la jornada siguiente.</div>` : '')
      + (p.fondo_inicial > 0 ? `<div style="margin-top:4px">Fondo inicial: <b>${UI.money(p.fondo_inicial, sym)}</b></div>` : '');
    med.innerHTML = (p.medios_mostrar || []).map(m => `
      <div class="form-group"><label>${UI.medioNombre(m)} <span style="font-weight:400;color:var(--text3)">según el sistema</span></label>
        <input class="form-control font-mono" id="cc-sis-${m}" readonly tabindex="-1" style="opacity:.8" value="${UI.money(p.cobrado[m], sym)}">
        ${m === 'transferencia' && p.qr_como_transferencia > 0
          ? `<div style="font-size:11px;color:var(--text3);margin-top:3px">Incluye ${UI.money(p.qr_como_transferencia, sym)} de cobros QR anteriores.</div>` : ''}
      </div>`).join('');
  } catch(e) { box.textContent = e.message; }
};

Pages.caja._cerrar = async function() {
  const raw = String(document.getElementById('cc-ef').value || '').trim();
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

  // Efectivo vacío NO es cero: hay que confirmar que no se contó.
  if (raw === '') {
    Pages.caja._pend = { no_conte: true, observaciones: obs };
    UI.modal({
      title: 'Falta el efectivo contado', size: 'modal-sm',
      body: `<p style="color:var(--text2);line-height:1.5">No cargaste el efectivo contado. Vacío <b>no</b> se toma como cero.</p>
             <p style="color:var(--text3);font-size:12px;line-height:1.5;margin-top:8px">Si cerrás igual, el cierre queda marcado
             como <b>Sin contar</b> (sin diferencia calculada).</p>`,
      footer: `<button class="btn btn-primary" onclick="UI.closeModal(this);document.getElementById('cc-ef')?.focus()">Cargar el efectivo</button>
               <button class="btn btn-ghost" onclick="Pages.caja._enviarCierre()">No conté el efectivo: cerrar igual</button>`
    });
    return;
  }
  const ef = parseFloat(raw);
  if (isNaN(ef) || ef < 0) { UI.toast('Efectivo contado inválido', 'error'); return; }
  Pages.caja._pend = { efectivo: ef, observaciones: obs };
  UI.confirm(`¿Cerrar la caja ahora?<br>Se creará un backup. Los datos quedan disponibles en Reporte.`, () => Pages.caja._enviarCierre());
};

/* Envía el cierre pendiente. Un 409 con diferencia pide confirmar ESE monto; si mientras
   tanto entró otro cobro, el servidor vuelve a preguntar con el monto nuevo. */
Pages.caja._enviarCierre = async function() {
  const sym  = App.config().moneda || '$';
  const body = Pages.caja._pend;
  if (!body) return;
  try {
    const res = await API.post('/api/cierre', body);
    Pages.caja._pend = null;
    UI.closeAllModals();
    App.setCajaAbierta(false);
    await App.checkCaja();
    const d = parseFloat(res.diferencia || 0);
    UI.toast(res.no_contado ? 'Caja cerrada (efectivo sin contar)'
      : d === 0 ? 'Caja cerrada sin diferencia'
      : `Caja cerrada. ${d < 0 ? 'Faltante' : 'Sobrante'} de efectivo: ${UI.money(Math.abs(d), sym)}`, 'ok', 4000);
    Pages.caja();
  } catch(e) {
    if (e.status === 409 && e.data && e.data.requiere === 'diferencia') return Pages.caja._confirmarDiferencia(e.data);
    UI.toast(e.message, 'error');
  }
};

Pages.caja._confirmarDiferencia = function(r) {
  const sym = App.config().moneda || '$';
  const c = r.calculo || {}, falt = r.tipo === 'faltante', monto = UI.money(Math.abs(r.diferencia), sym);
  const fila = (t, v, fuerte) => `<tr><td style="padding:3px 0;${fuerte ? 'font-weight:700' : 'color:var(--text2)'}">${t}</td>
    <td class="font-mono" style="text-align:right;${fuerte ? 'font-weight:700' : ''}">${v}</td></tr>`;
  Pages.caja._pend = { ...Pages.caja._pend, confirmar_diferencia: r.diferencia };
  UI.closeAllModals();
  UI.modal({
    title: falt ? `Faltante de efectivo: ${monto}` : `Sobrante de efectivo: ${monto}`, size: 'modal-sm',
    body: `<p style="color:${falt ? 'var(--red)' : 'var(--amber)'};font-weight:600;margin-bottom:10px">
             ${falt ? `En la caja hay ${monto} MENOS de lo esperado.` : `En la caja hay ${monto} MÁS de lo esperado.`}</p>
           <table style="width:100%;font-size:13px">
             ${fila('Fondo inicial', UI.money(c.fondo_inicial, sym))}
             ${fila('+ Efectivo cobrado (mesas y delivery)', UI.money((c.cobrado || {}).efectivo, sym))}
             ${fila('= Efectivo esperado', UI.money(c.efectivo_esperado, sym), true)}
             ${fila('Efectivo contado', UI.money(r.efectivo_contado, sym), true)}
           </table>
           ${c.gastos > 0 ? `<p style="color:var(--text3);font-size:12px;margin-top:8px">Gastos del turno: ${UI.money(c.gastos, sym)} (los pagan los dueños, no salen de la caja).</p>` : ''}
           <p style="color:var(--text3);font-size:12px;margin-top:10px">Ventas desde ${_fh(c.desde)} hasta ${_fh(c.hasta)}. Volvé a contar antes de confirmar.</p>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Volver a contar</button>
             <button class="btn ${falt ? 'btn-danger' : 'btn-primary'}" onclick="Pages.caja._enviarCierre()">Cerrar con ${falt ? 'faltante' : 'sobrante'} de ${monto}</button>`
  });
};
