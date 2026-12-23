/* pages/config.js */
Pages.config = async function() {
  const content = document.getElementById('content');
  const hdrAct  = document.getElementById('header-actions');
  hdrAct.innerHTML = `<button class="btn btn-ghost btn-sm" onclick="Pages.config._recargar()">${UI.icons.reload}</button>`;
  content.innerHTML = `<div class="spinner" style="margin:40px auto;display:block"></div>`;

  try {
    const [cfg, zonas, cats, users, netInfo] = await Promise.all([
      API.get('/api/config'),
      API.get('/api/zonas'),
      API.get('/api/productos/categorias'),
      API.get('/api/auth'),
      API.get('/api/local-ip').catch(e => ({ url: '', error: e.message })),
    ]);
    Pages.config._zonas = zonas;
    Pages.config._cats  = cats;
    Pages.config._users = users;
    Pages.config._cfg   = cfg;

    // URL de la carta con la IP de la red (nunca localhost): si no hay red, mensaje en vez de QR
    const cartaUrl = netInfo.url || '';
    Pages.config._cartaUrl = cartaUrl;

    const CHV = `<svg class="cfg-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`;
    const _st = () => JSON.parse(localStorage.getItem('cfg-sections') || '{}');
    const _isOpen = id => { const s = _st(); return s[id] !== undefined ? s[id] : (id === 'local'); };
    const _secHdr = (id, title, actionBtn = '') => `
      <div class="card-header cfg-section-header ${_isOpen(id) ? 'cfg-section-open' : ''}" onclick="Pages.config._toggle('${id}')">
        <div></div>
        <div class="card-title">${title}</div>
        <div class="cfg-sec-right">
          ${actionBtn ? `<span class="cfg-action-btn" onclick="event.stopPropagation()">${actionBtn}</span>` : ''}
          <svg class="cfg-chevron ${_isOpen(id) ? 'open' : ''}" id="cfg-chv-${id}" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
        </div>
      </div>
      <div class="cfg-section-body" id="cfg-body-${id}" style="max-height:${_isOpen(id) ? '3000px' : '0'}">
        <div style="padding:0 16px 16px">`;

    content.innerHTML = `

      <!-- ── Info del local ─────────────────────────── -->
      <div class="card mb-16">
        ${_secHdr('local', 'Información del local')}
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div class="form-group"><label>Nombre del local</label>
              <input class="form-control" id="cfg-nombre" value="${UI.fmt.esc(cfg.nombre_local || '')}">
            </div>
            <div class="form-group"><label>Teléfono</label>
              <input class="form-control" id="cfg-tel" value="${UI.fmt.esc(cfg.telefono || '')}">
            </div>
            <div class="form-group"><label>Dirección</label>
              <input class="form-control" id="cfg-dir" value="${UI.fmt.esc(cfg.direccion || '')}">
            </div>
            <div class="form-group"><label>Moneda (símbolo)</label>
              <input class="form-control" id="cfg-moneda" value="${UI.fmt.esc(cfg.moneda || '$')}">
            </div>
            <div class="form-group" style="grid-column:1/-1"><label>Pie de ticket</label>
              <input class="form-control" id="cfg-pie" value="${UI.fmt.esc(cfg.ticket_pie || '')}">
            </div>
            <div class="form-group"><label>Alias para transferencias</label>
              <input class="form-control" id="cfg-alias" maxlength="40" autocomplete="off" spellcheck="false" placeholder="ej: mi.local.mp"
                value="${UI.fmt.esc(cfg.alias_transferencia || '')}" oninput="Pages.config._avisoAlias()">
              <div class="pres-aviso" id="cfg-alias-aviso"></div>
            </div>
            <div class="form-group"><label>Titular <span style="font-weight:400;color:var(--text3)">(opcional)</span></label>
              <input class="form-control" id="cfg-titular" maxlength="40" autocomplete="off" placeholder="ej: Juan Pérez"
                value="${UI.fmt.esc(cfg.titular_transferencia || '')}">
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:12px;margin-top:4px;padding:10px 12px;background:var(--bg3);border-radius:var(--radius);border:1px solid var(--border)">
            <label class="cfg-toggle" style="margin:0">
              <input type="checkbox" id="cfg-mostrar-alias" ${cfg.mostrar_alias_pre_ticket === '1' ? 'checked' : ''}>
              <span class="cfg-toggle-track"></span>
            </label>
            <div>
              <div style="font-size:13px;font-weight:600;color:var(--text)">Mostrar el alias en el pre-ticket</div>
              <div style="font-size:11px;color:var(--text3);margin-top:2px">Debajo del total: «Transferencias: alias» y el titular si lo cargás. No sale en el ticket final, delivery ni fichas</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:12px;margin-top:8px;padding:10px 12px;background:var(--bg3);border-radius:var(--radius);border:1px solid var(--border)">
            <label class="cfg-toggle" style="margin:0">
              <input type="checkbox" id="cfg-mostrar-nombre" ${cfg.mostrar_nombre !== '0' ? 'checked' : ''}>
              <span class="cfg-toggle-track"></span>
            </label>
            <div>
              <div style="font-size:13px;font-weight:600;color:var(--text)">Mostrar nombre del local</div>
              <div style="font-size:11px;color:var(--text3);margin-top:2px">Visible en el sistema, tickets, carta y reportes</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:12px;margin-top:8px;padding:10px 12px;background:var(--bg3);border-radius:var(--radius);border:1px solid var(--border)">
            <label class="cfg-toggle" style="margin:0">
              <input type="checkbox" id="cfg-mostrar-orden" ${cfg.mostrar_orden !== '0' ? 'checked' : ''}>
              <span class="cfg-toggle-track"></span>
            </label>
            <div>
              <div style="font-size:13px;font-weight:600;color:var(--text)">Mostrar el orden en las grillas de venta</div>
              <div style="font-size:11px;color:var(--text3);margin-top:2px">Insignia con el número en la esquina de la tarjeta (ubicación en la estantería). No sale en comandas ni tickets</div>
            </div>
          </div>
          <button class="btn btn-primary mt-8" onclick="Pages.config._guardarLocal()">Guardar</button>
        </div>
      </div>
      </div>

      <!-- ── Precios: redondeo de formatos ─────────────── -->
      <div class="card mb-16">
        ${_secHdr('precios', 'Precios y formatos')}
          <p class="text-sm text-muted" style="margin-bottom:10px">Redondeo de los precios automáticos de los formatos
            (porción, media pinta, rober, o con recargo). El de referencia sin recargo y los precios fijos no se redondean.</p>
          <div style="display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap">
            <div class="form-group" style="margin:0"><label>Redondear al múltiplo de</label>
              <select class="form-control" id="cfg-redondeo" onchange="Pages.config._redondeoPrevia()" style="min-width:120px">
                ${[10, 20, 50, 100, 500].map(v => `<option value="${v}" ${String(cfg.redondeo_precios || '10') === String(v) ? 'selected' : ''}>$${v}</option>`).join('')}
              </select></div>
            <button class="btn btn-primary" onclick="Pages.config._guardarRedondeo()">Guardar</button>
          </div>
          <div id="cfg-redondeo-previa" style="margin-top:12px"></div>
        </div>
      </div>
      </div>

      <!-- ── Logos ────────────────────────────────────── -->
      <div class="card mb-16">
        ${_secHdr('logos', 'Logos')}
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px">
            <div>
              <p style="font-size:12px;font-weight:600;color:var(--text2);text-transform:uppercase;letter-spacing:.5px;margin-bottom:10px">Logo del sistema</p>
              <div style="display:flex;align-items:center;gap:12px">
                <img id="prev-logo" src="${UI.fmt.esc(cfg.logo || '/img/no-image.svg')}"
                  style="width:72px;height:72px;object-fit:contain;border-radius:8px;border:1px solid var(--border);background:var(--bg3)"
                  onerror="this.src='/img/no-image.svg'">
                <div>
                  <input type="file" id="file-logo" accept="image/png,image/jpeg,image/webp,image/gif" style="display:none"
                    onchange="Pages.config._uploadLogo('logo')">
                  <button class="btn btn-ghost btn-sm" onclick="document.getElementById('file-logo').click()">Seleccionar logo</button>
                </div>
              </div>
            </div>
            <div>
              <p style="font-size:12px;font-weight:600;color:var(--text2);text-transform:uppercase;letter-spacing:.5px;margin-bottom:10px">Logo del ticket</p>
              <div style="display:flex;align-items:center;gap:12px">
                <img id="prev-logo-ticket" src="${UI.fmt.esc(cfg.logo_ticket || '/img/no-image.svg')}"
                  style="width:72px;height:72px;object-fit:contain;border-radius:8px;border:1px solid var(--border);background:var(--bg3)"
                  onerror="this.src='/img/no-image.svg'">
                <div>
                  <input type="file" id="file-logo-ticket" accept="image/png,image/jpeg,image/webp,image/gif" style="display:none"
                    onchange="Pages.config._uploadLogo('logo_ticket')">
                  <button class="btn btn-ghost btn-sm" onclick="document.getElementById('file-logo-ticket').click()">Seleccionar logo</button>
                  <p style="font-size:11px;color:var(--text3);margin-top:6px;line-height:1.4">
                    Logo exclusivo para el <strong>ticket de impresión</strong>.<br>Si no se define, se usa el logo del local.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      </div>

      <!-- ── Sectores de Comanda ───────────────────────── -->
      <div class="card mb-16">
        ${_secHdr('sectores', 'Sectores de Comanda')}
          <div id="cfg-tabla-fila" style="display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:16px;padding:12px 14px;background:var(--bg3);border:1px solid var(--border);border-radius:var(--radius)">
            <div class="form-group" style="margin:0;flex:1 1 240px;min-width:0">
              <label for="cfg-tabla-caracteres">TABLA DE CARACTERES DE LA IMPRESORA</label>
              <select class="form-control" id="cfg-tabla-caracteres">
                <option value="pc850" ${cfg.impresora_tabla !== 'sin_cambios' ? 'selected' : ''}>PC850 (recomendada)</option>
                <option value="sin_cambios" ${cfg.impresora_tabla === 'sin_cambios' ? 'selected' : ''}>Sin cambios (como hoy)</option>
              </select>
              <div style="font-size:11px;color:var(--text3);margin-top:4px;line-height:1.4">Para cocina y barra. Con PC850, acentos, ñ, ¡ y ¿ salen bien en impresoras que traen modo chino de fábrica. «Sin cambios» imprime como hasta ahora</div>
            </div>
            <button class="btn btn-primary btn-sm" onclick="Pages.config._guardarTabla()">Guardar</button>
          </div>
          <div id="cfg-sectores-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px">
            <div style="background:var(--bg3);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px">
                <label class="cfg-toggle">
                  <input type="checkbox" id="cfg-cocina-activa" ${cfg.cocina_activa !== '0' ? 'checked' : ''}
                    onchange="Pages.config._toggleSector('cocina',this.checked)">
                  <span class="cfg-toggle-track"></span>
                </label>
                <span style="font-size:15px;font-weight:700">Cocina</span>
              </div>
              <div style="display:flex;align-items:center;gap:12px;margin:-4px 0 14px;padding:10px 12px;background:var(--bg2);border-radius:var(--radius);border:1px solid var(--border)">
                <label class="cfg-toggle" style="margin:0;flex-shrink:0">
                  <input type="checkbox" id="cfg-cliente-cocina" ${cfg.comanda_cliente_cocina === '1' ? 'checked' : ''}>
                  <span class="cfg-toggle-track"></span>
                </label>
                <label for="cfg-cliente-cocina" style="cursor:pointer;min-width:0">
                  <div style="font-size:13px;font-weight:600;color:var(--text)">Imprimir el nombre del cliente en la comanda de cocina</div>
                  <div style="font-size:11px;color:var(--text3);margin-top:2px">«Cliente: nombre» debajo de la mesa, si la mesa tiene nombre. Se guarda con Guardar. No cambia delivery ni fichas</div>
                </label>
              </div>
              <div class="form-group"><label>IP DE RED (VACÍO = USB)</label>
                <input class="form-control" id="cfg-printer-ip" value="${UI.fmt.esc(cfg.printer_ip || '')}" placeholder="192.168.1.100">
              </div>
              <div class="form-group"><label>NOMBRE IMPRESORA WINDOWS</label>
                <input class="form-control" id="cfg-printer-nom" value="${UI.fmt.esc(cfg.printer_nombre || '')}" placeholder="POS-80C">
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button class="btn btn-ghost btn-sm" onclick="Pages.config._testImpresora('cocina')">Imprimir prueba</button>
                <button class="btn btn-ghost btn-sm" onclick="Pages.config._verImpresoras()">Ver impresoras</button>
                <button class="btn btn-primary btn-sm" onclick="Pages.config._guardarSector('cocina')">Guardar</button>
              </div>
            </div>
            <div style="background:var(--bg3);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px">
                <label class="cfg-toggle">
                  <input type="checkbox" id="cfg-barra-activa" ${cfg.barra_activa !== '0' ? 'checked' : ''}
                    onchange="Pages.config._toggleSector('barra',this.checked)">
                  <span class="cfg-toggle-track"></span>
                </label>
                <span style="font-size:15px;font-weight:700">Barra</span>
              </div>
              <div style="display:flex;align-items:center;gap:12px;margin:-4px 0 14px;padding:10px 12px;background:var(--bg2);border-radius:var(--radius);border:1px solid var(--border)">
                <label class="cfg-toggle" style="margin:0;flex-shrink:0">
                  <input type="checkbox" id="cfg-cliente-barra" ${cfg.comanda_cliente_barra === '1' ? 'checked' : ''}>
                  <span class="cfg-toggle-track"></span>
                </label>
                <label for="cfg-cliente-barra" style="cursor:pointer;min-width:0">
                  <div style="font-size:13px;font-weight:600;color:var(--text)">Imprimir el nombre del cliente en la comanda de barra</div>
                  <div style="font-size:11px;color:var(--text3);margin-top:2px">«Cliente: nombre» debajo de la mesa, si la mesa tiene nombre. Se guarda con Guardar. No cambia delivery ni fichas</div>
                </label>
              </div>
              <div class="form-group"><label>IP DE RED (VACÍO = MISMA QUE COCINA)</label>
                <input class="form-control" id="cfg-printer-ip-barra" value="${UI.fmt.esc(cfg.printer_ip_barra || '')}" placeholder="192.168.1.101">
              </div>
              <div class="form-group"><label>NOMBRE IMPRESORA WINDOWS (VACÍO = MISMA QUE COCINA)</label>
                <input class="form-control" id="cfg-printer-nom-barra" value="${UI.fmt.esc(cfg.printer_nombre_barra || '')}" placeholder="POS-80C">
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button class="btn btn-ghost btn-sm" onclick="Pages.config._testImpresora('barra')">Imprimir prueba</button>
                <button class="btn btn-primary btn-sm" onclick="Pages.config._guardarSector('barra')">Guardar</button>
              </div>
            </div>
          </div>
          <div id="cfg-caja-imp" style="display:flex;align-items:center;gap:12px 16px;flex-wrap:wrap;margin-top:16px;padding:12px 14px;background:var(--bg3);border:1px solid var(--border);border-radius:var(--radius)">
            <label class="cfg-toggle" style="margin:0;flex-shrink:0">
              <input type="checkbox" id="cfg-imprimir-caja" ${cfg.imprimir_caja !== '0' ? 'checked' : ''}
                onchange="Pages.config._guardarCaja(this, 'imprimir_caja', this.checked ? '1' : '0')">
              <span class="cfg-toggle-track"></span>
            </label>
            <label for="cfg-imprimir-caja" style="cursor:pointer;flex:1 1 220px;min-width:0">
              <div style="font-size:13px;font-weight:600;color:var(--text)">Imprimir apertura y cierre de caja</div>
              <div style="font-size:11px;color:var(--text3);margin-top:2px">También la reapertura. Se guarda al tocarlo</div>
            </label>
            <div class="form-group" style="margin:0;flex:1 1 200px;min-width:0">
              <label for="cfg-impresora-caja">IMPRESORA DE CAJA</label>
              <select class="form-control" id="cfg-impresora-caja" onchange="Pages.config._guardarCaja(this, 'impresora_caja', this.value)">
                <option value="principal" ${cfg.impresora_caja !== 'barra' ? 'selected' : ''}>Principal (la de cocina)</option>
                <option value="barra" ${cfg.impresora_caja === 'barra' ? 'selected' : ''}>Barra</option>
              </select>
            </div>
          </div>
        </div>
      </div>
      </div>

      <!-- ── Productos: Importar / Exportar ────────────── -->
      <div class="card mb-16">
        ${_secHdr('importexport', 'Productos — Importar / Exportar')}
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">
            <div>
              <a href="/api/productos/export" class="btn btn-ghost" download>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                Exportar a Excel
              </a>
              <p style="font-size:12px;color:var(--text2);margin-top:8px;line-height:1.5">
                Descarga el listado actual de productos ordenado por categoría.
              </p>
            </div>
            <div>
              <input type="file" id="import-excel" accept=".xlsx" style="display:none"
                onchange="Pages.config._importarExcel(this)">
              <button class="btn btn-ghost" onclick="Pages.config._elegirExcel()">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                Importar desde Excel
              </button>
              <p style="font-size:12px;color:var(--text2);margin-top:8px;line-height:1.5">
                Cada hoja = una categoría. Columnas: <strong>Nombre | Precio | Descripción | Imagen</strong>.<br>
                Los productos existentes (mismo nombre) se actualizan. Imagen: nombre de archivo en <code>/img/productos/</code>.
              </p>
            </div>
          </div>
        </div>
      </div>
      </div>

      <!-- ── Categorías de Productos ───────────────────── -->
      <div class="card mb-16">
        ${_secHdr('categorias', 'Categorías de Productos', '<button class="btn btn-primary btn-sm" onclick="Pages.config._nuevaCat()">+ Categoría</button>')}
          <div class="table-wrap">
            <table>
              <thead><tr><th>Nombre</th><th style="text-align:center">Color</th><th style="text-align:center">Orden</th><th style="text-align:center">Sector</th><th></th></tr></thead>
              <tbody id="cats-tbody">${Pages.config._renderCats(cats)}</tbody>
            </table>
          </div>
        </div>
      </div>
      </div>

      <!-- ── Zonas de Mesas ─────────────────────────────── -->
      <div class="card mb-16">
        ${_secHdr('zonas', 'Zonas de Mesas', '<button class="btn btn-primary btn-sm" onclick="Pages.config._nuevaZona()">+ Zona</button>')}
          <div class="table-wrap">
            <table>
              <thead><tr><th>Nombre</th><th></th></tr></thead>
              <tbody id="zonas-tbody">${Pages.config._renderZonas(zonas)}</tbody>
            </table>
          </div>
        </div>
      </div>
      </div>

      <!-- ── Usuarios ───────────────────────────────────── -->
      <div class="card mb-16">
        ${_secHdr('usuarios', 'Usuarios', '<button class="btn btn-primary btn-sm" onclick="Pages.config._nuevoUsuario()">+ Usuario</button>')}
          <div class="table-wrap">
            <table>
              <thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Estado</th><th></th></tr></thead>
              <tbody id="users-tbody">${Pages.config._renderUsers(users)}</tbody>
            </table>
          </div>
        </div>
      </div>
      </div>

      <!-- ── Acceso desde celulares (solo admin/owner) ──── -->
      ${['admin', 'owner'].includes(App.user()?.rol) ? `
      <div class="card mb-16" id="cfg-acceso-movil">
        ${_secHdr('acceso', 'Acceso desde celulares')}
          <p style="font-size:13px;color:var(--text2);margin-bottom:12px;line-height:1.5">
            Para usar el sistema desde un celular o tablet del local (en la misma red): mostrá el QR,
            escanealo con la cámara y después, en el navegador, menú ⋮ → Agregar a pantalla de inicio.
          </p>
          <button class="btn btn-primary btn-sm" id="cfg-btn-qr-acceso" onclick="Pages.mesas.qrAcceso()">${UI.icons.qr} Mostrar QR de acceso</button>
          <p style="font-size:11px;color:var(--text3);margin-top:10px;line-height:1.4">
            Si el celular no abre la dirección, ejecutá una vez 'Habilitar acceso desde celulares.bat' en la PC
            (abre el puerto del sistema en el firewall de Windows).
          </p>
        </div>
      </div>
      </div>` : ''}

      <!-- ── Carta QR ───────────────────────────────────── -->
      <div class="card mb-16">
        ${_secHdr('qr', 'Carta digital (QR)')}
          <p style="font-size:13px;color:var(--text2);margin-bottom:14px;line-height:1.5">
            URL pública sin contraseña. Compartila por WhatsApp o imprimí el QR.
          </p>
          <div style="display:flex;gap:14px;align-items:flex-start">
            ${cartaUrl
              ? `<div id="carta-qr" style="width:120px;height:120px;border-radius:8px;background:#fff;flex-shrink:0;line-height:0;overflow:hidden">${UI.qrSvg(cartaUrl, 120)}</div>`
              : `<div id="carta-qr-error" style="width:120px;flex-shrink:0;font-size:12px;color:var(--red);line-height:1.4">${(netInfo.error || 'No se detectó la red local').replace(/[&<>"']/g, '')}</div>`}
            <div style="flex:1;min-width:0">
              <div style="display:flex;gap:6px;margin-bottom:8px">
                <input class="form-control" id="carta-url" value="${cartaUrl}" placeholder="Sin red local" readonly style="font-size:11px;background:var(--bg3)">
                <button class="btn btn-ghost btn-sm" onclick="Pages.config._copiarUrl()" title="Copiar">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
                </button>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                <a href="/carta" target="_blank" class="btn btn-ghost btn-sm" style="text-decoration:none">↗ Abrir</a>
                <button class="btn btn-ghost btn-sm" onclick="Pages.config._imprimirQr()">🖨 Imprimir QR</button>
              </div>
            </div>
          </div>
        </div>
      </div>
      </div>

      <!-- ── Formas de pago (solo admin/owner) ──────────── -->
      ${['admin', 'owner'].includes(App.user()?.rol) ? `
      <div class="card mb-16">
        ${_secHdr('medios', 'Formas de pago')}
          <p style="font-size:13px;color:var(--text2);margin-bottom:12px;line-height:1.5">
            Solo las formas de pago activas aparecen al cobrar. Desactivar una no borra
            nada: los cobros anteriores con ella se siguen viendo en Caja y Reportes.
          </p>
          <div id="medios-pago-lista" style="display:flex;flex-wrap:wrap;gap:16px">
            ${UI.MEDIOS.map(m => `
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;margin:0">
                <input type="checkbox" data-medio="${m}" ${UI.mediosActivos().includes(m) ? 'checked' : ''}
                       onchange="Pages.config._toggleMedio(this)">
                ${UI.medioNombre(m)}
              </label>`).join('')}
          </div>
          <div style="font-size:12px;color:var(--text3);margin-top:8px">Tiene que quedar al menos una activa. El cobro por QR se registra como Transferencia.</div>
        </div>
      </div>
      </div>` : ''}

      <!-- ── Descuentos: tope de los mozos (solo admin/owner) ── -->
      ${['admin', 'owner'].includes(App.user()?.rol) ? `
      <div class="card mb-16">
        ${_secHdr('descuentos', 'Descuentos')}
          <p style="font-size:13px;color:var(--text2);margin-bottom:12px;line-height:1.5">
            Tope del descuento que puede aplicar un usuario con rol Mozo al cobrar (también en cobros parciales y
            cuentas individuales). Un descuento en $ cuenta como su % del subtotal. Caja, administración y owner no
            tienen tope. Con 100 no hay tope.
          </p>
          <div style="display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap">
            <div class="form-group" style="margin:0"><label for="cfg-desc-max-mesero">Descuento máximo para mozos (%)</label>
              <input class="form-control" id="cfg-desc-max-mesero" type="number" min="0" max="100" step="0.01" inputmode="decimal"
                style="max-width:160px" value="${UI.fmt.esc(cfg.descuento_max_mesero || '100')}"
                oninput="document.getElementById('cfg-desc-max-error').textContent=''"></div>
            <button class="btn btn-primary" onclick="Pages.config._guardarDescMax()">Guardar</button>
          </div>
          <div class="desc-eq desc-eq-error" id="cfg-desc-max-error"></div>
        </div>
      </div>
      </div>` : ''}

      <!-- ── Cierre de caja (solo admin/owner) ────────────── -->
      ${['admin', 'owner'].includes(App.user()?.rol) ? `
      <div class="card mb-16">
        ${_secHdr('cierre', 'Cierre de caja')}
          <div id="cfg-cierre" style="display:flex;align-items:center;gap:12px 16px;padding:12px 14px;background:var(--bg3);border:1px solid var(--border);border-radius:var(--radius)">
            <label class="cfg-toggle" style="margin:0;flex-shrink:0">
              <input type="checkbox" id="cfg-cierre-esperado" ${cfg.cierre_mostrar_esperado === '1' ? 'checked' : ''}
                onchange="Pages.config._guardarCaja(this, 'cierre_mostrar_esperado', this.checked ? '1' : '0')">
              <span class="cfg-toggle-track"></span>
            </label>
            <label for="cfg-cierre-esperado" style="cursor:pointer;flex:1;min-width:0">
              <div style="font-size:13px;font-weight:600;color:var(--text)">Mostrar efectivo esperado al cierre de caja</div>
              <div style="font-size:11px;color:var(--text3);margin-top:2px;line-height:1.4">Fondo inicial + efectivo cobrado, sin restar gastos. Lo ven caja, administración y owner antes de contar, y sale en el impreso del cierre. Se guarda al tocarlo</div>
            </label>
          </div>
        </div>
      </div>
      </div>` : ''}

      <!-- ── Respaldos (solo admin/owner) ────────────────── -->
      ${['admin', 'owner'].includes(App.user()?.rol) ? `
      <div class="card mb-16">
        ${_secHdr('respaldos', 'Respaldos', '<span id="backup-hdr-alerta"></span>')}
          <div id="backup-status"><div class="spinner" style="width:16px;height:16px"></div></div>
          <div style="font-size:12px;color:var(--text3);margin-top:8px">
            Las copias están en esta misma PC. Falta una copia externa.
          </div>
          <div style="display:flex;align-items:center;gap:10px;margin-top:14px">
            <button class="btn btn-primary btn-sm" id="btn-backup-ahora" onclick="Pages.config._respaldoAhora()">
              Hacer respaldo ahora
            </button>
          </div>
        </div>
      </div>
      </div>` : ''}

      <!-- ── Sistema ────────────────────────────────────── -->
      <div class="card mb-16">
        ${_secHdr('sistema', 'Sistema')}
          <p style="font-size:13px;color:var(--text2);margin-bottom:14px;line-height:1.5">
            Acceso directo en el escritorio para abrir el sistema con doble clic.
          </p>
          <button class="btn btn-ghost" onclick="Pages.config._shortcut()">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
            Crear acceso directo en escritorio
          </button>
          <hr style="border:none;border-top:1px solid var(--border);margin:18px 0">
          <div id="version-status"></div>
          <div style="font-size:13px;font-weight:600;color:var(--text1);margin-bottom:12px">🔄 Actualizaciones</div>
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px">
            <button class="btn btn-primary btn-sm" id="btn-check-update" onclick="Pages.config._checkUpdate()">
              Verificar actualizaciones
            </button>
          </div>
          <div id="update-status"></div>
        </div>
      </div>
      </div>`;
    Pages.config._base = Pages.config._valores();   // lo que vino del servidor
    Pages.config._checkVersion();
    Pages.config._cargarRespaldos();
    Pages.config._redondeoPrevia();
    Pages.config._avisoAlias();

  } catch(e) {
    content.innerHTML = `<div class="empty-state"><p class="text-red">${UI.fmt.esc(e.message)}</p></div>`;
  }
};

/* ── Toggle secciones colapsables ──────────────────────── */
Pages.config._toggle = function(id) {
  const body = document.getElementById('cfg-body-' + id);
  const chv  = document.getElementById('cfg-chv-' + id);
  if (!body) return;
  const opening = body.style.maxHeight === '0px' || body.style.maxHeight === '0';
  body.style.maxHeight = opening ? '3000px' : '0';
  if (chv) chv.classList.toggle('open', opening);
  const hdr = body.previousElementSibling;
  if (hdr) hdr.classList.toggle('cfg-section-open', opening);
  const st = JSON.parse(localStorage.getItem('cfg-sections') || '{}');
  st[id] = opening;
  localStorage.setItem('cfg-sections', JSON.stringify(st));
};

/* ── Render helpers ─────────────────────────────────────── */
Pages.config._renderCats = function(cats) {
  if (!cats.length) return '<tr><td colspan="5" style="text-align:center;color:var(--text3);padding:20px">Sin categorías</td></tr>';
  const sectorBadge = s => s === 'barra'
    ? '<span class="badge badge-blue">Barra</span>'
    : '<span class="badge badge-amber">Cocina</span>';
  return cats.map(c => `
    <tr>
      <td style="font-weight:600">${UI.fmt.esc(c.nombre)}</td>
      <td style="text-align:center">
        <div style="display:inline-flex;align-items:center;gap:8px">
          <span style="width:14px;height:14px;border-radius:50%;background:${UI.fmt.esc(c.color)};display:inline-block;flex-shrink:0"></span>
          <span class="text-muted text-sm font-mono">${UI.fmt.esc(c.color)}</span>
        </div>
      </td>
      <td class="text-muted" style="text-align:center">${c.orden}</td>
      <td style="text-align:center">${sectorBadge(c.sector)}</td>
      <td>
        <div class="flex gap-8">
          <button class="btn btn-ghost btn-sm" onclick="Pages.config._editCat(${c.id})">${UI.icons.edit}</button>
          <button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="Pages.config._delCat(${c.id},${UI.fmt.jsArg(c.nombre)})">
            ${UI.icons.trash}
          </button>
        </div>
      </td>
    </tr>`).join('');
};

Pages.config._renderZonas = function(zonas) {
  if (!zonas.length) return '<tr><td colspan="2" style="text-align:center;color:var(--text3);padding:20px">Sin zonas definidas</td></tr>';
  return zonas.map(z => `
    <tr>
      <td style="font-weight:500">${UI.fmt.esc(z)}</td>
      <td>
        <div class="flex gap-8">
          <button class="btn btn-ghost btn-sm" onclick="Pages.config._editarZona(${UI.fmt.jsArg(z)})">
            ${UI.icons.edit}
          </button>
          <button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="Pages.config._eliminarZona(${UI.fmt.jsArg(z)})">
            ${UI.icons.trash}
          </button>
        </div>
      </td>
    </tr>`).join('');
};

Pages.config._renderUsers = function(users) {
  if (!users.length) return '<tr><td colspan="5" style="text-align:center;color:var(--text3);padding:20px">Sin usuarios</td></tr>';
  const rolBadge = r => ({
    owner:  '<span class="badge" style="background:var(--purple);color:#fff">owner</span>',
    admin:  '<span class="badge badge-red">admin</span>',
    caja:   '<span class="badge badge-amber">caja</span>',
    mesero: '<span class="badge badge-blue">mesero</span>',
  }[r] || r);
  return users.map(u => `
    <tr>
      <td class="font-mono text-sm">
        <div style="display:flex;align-items:center;gap:7px">
          <span style="width:22px;height:22px;border-radius:50%;background:${UI.fmt.esc(u.color||'#e67e22')};flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff">${UI.fmt.esc((u.nombre||u.username||'?')[0].toUpperCase())}</span>
          ${UI.fmt.esc(u.username)}
        </div>
      </td>
      <td style="font-weight:500">${UI.fmt.esc(u.nombre)}</td>
      <td>${rolBadge(u.rol)}</td>
      <td>${u.activo ? '<span class="badge badge-green">Activo</span>' : '<span class="badge badge-red">Inactivo</span>'}</td>
      <td>
        <div class="flex gap-8">
          ${(u.rol !== 'owner' || App.user()?.rol === 'owner') ? `<button class="btn btn-ghost btn-sm" onclick="Pages.config._editUsuario(${u.id})">${UI.icons.edit}</button>` : ''}
          ${u.rol !== 'owner' ? `<button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="Pages.config._delUsuario(${u.id},${UI.fmt.jsArg(u.username)})">
            ${UI.icons.trash}
          </button>` : ''}
        </div>
      </td>
    </tr>`).join('');
};

/* ── Info del local ─────────────────────────────────────── */
Pages.config._guardarLocal = async function() {
  try {
    await API.put('/api/config', {
      nombre_local:   document.getElementById('cfg-nombre').value.trim(),
      direccion:      document.getElementById('cfg-dir').value.trim(),
      telefono:       document.getElementById('cfg-tel').value.trim(),
      moneda:         document.getElementById('cfg-moneda').value.trim() || '$',
      ticket_pie:     document.getElementById('cfg-pie').value.trim(),
      mostrar_nombre: document.getElementById('cfg-mostrar-nombre').checked ? '1' : '0',
      mostrar_orden:  document.getElementById('cfg-mostrar-orden').checked ? '1' : '0',
      alias_transferencia:      Pages.config._unaLinea(document.getElementById('cfg-alias').value),
      titular_transferencia:    Pages.config._unaLinea(document.getElementById('cfg-titular').value),
      mostrar_alias_pre_ticket: document.getElementById('cfg-mostrar-alias').checked ? '1' : '0',
    });
    UI.toast('Configuración guardada');
    Pages.config._guardado('local');
    App.reloadConfig();
  } catch(e) { UI.toast(e.message, 'error'); }
};

/* Alias para transferencias: una línea, espacios recortados (el servidor hace lo mismo
   y corta en 40). Aviso sin bloquear si tiene espacios o símbolos poco habituales
   (los alias de banco/billetera usan letras, números, puntos y guiones). */
Pages.config._unaLinea = v => String(v || '').split(/\s+/).filter(Boolean).join(' ');
Pages.config._avisoAlias = function() {
  const el = document.getElementById('cfg-alias'), av = document.getElementById('cfg-alias-aviso');
  if (!el || !av) return;
  const v = el.value.trim();
  const raros = [...new Set(v.replace(/\s/g, '').replace(/[A-Za-z0-9.\-]/g, ''))];
  const avisos = [];
  if (/\s/.test(v)) avisos.push('tiene espacios');
  if (raros.length) avisos.push(`tiene símbolos poco habituales (${raros.join(' ')})`);
  av.textContent = avisos.length ? `Revisá el alias: ${avisos.join(' y ')}. Se guarda igual.` : '';
};

/* ── Logos ──────────────────────────────────────────────── */
Pages.config._uploadLogo = async function(tipo) {
  const inputId = tipo === 'logo' ? 'file-logo' : 'file-logo-ticket';
  const prevId  = tipo === 'logo' ? 'prev-logo'  : 'prev-logo-ticket';
  const file    = document.getElementById(inputId)?.files[0];
  if (!file) return;
  const fd = new FormData();
  fd.append('logo', file);
  const url = tipo === 'logo' ? '/api/productos/logo' : '/api/productos/logo-ticket';
  try {
    const res = await API.upload(url, fd, 'POST');
    document.getElementById(prevId).src = (res.ruta || res.url || res.logo || '') + '?t=' + Date.now();
    UI.toast('Logo actualizado');
    App.reloadConfig();
  } catch(e) { UI.toast(e.message, 'error'); }
};

/* ── Formas de pago ─────────────────────────────────────── */
Pages.config._toggleMedio = async function(chk) {
  const boxes   = [...document.querySelectorAll('#medios-pago-lista input[data-medio]')];
  const activos = boxes.filter(b => b.checked).map(b => b.dataset.medio);
  if (!activos.length) {
    chk.checked = true;
    UI.toast('Tiene que quedar al menos una forma de pago activa', 'warn');
    return;
  }
  boxes.forEach(b => b.disabled = true);
  try {
    await API.put('/api/config', { medios_pago: activos.join(',') });
    await App.reloadConfig();
    UI.toast(`${UI.medioNombre(chk.dataset.medio)} ${chk.checked ? 'activada' : 'desactivada'}`);
  } catch(e) {
    chk.checked = !chk.checked;
    UI.toast(e.message, 'error');
  } finally {
    boxes.forEach(b => b.disabled = false);
  }
};

/* ── Sectores de comanda ────────────────────────────────── */
Pages.config._toggleSector = async function(sector, activa) {
  const key = sector === 'cocina' ? 'cocina_activa' : 'barra_activa';
  try {
    await API.put('/api/config', { [key]: activa ? '1' : '0' });
    UI.toast(`Sector ${sector} ${activa ? 'activado' : 'desactivado'}`);
  } catch(e) { UI.toast(e.message, 'error'); }
};

/* Impresos y cierre de caja: se guardan al tocarlos; si el servidor no los guarda, el control vuelve atrás. */
Pages.config._guardarCaja = async function(el, clave, valor) {
  try {
    await API.put('/api/config', { [clave]: valor });
    UI.toast(clave === 'impresora_caja' ? 'Impresora de caja guardada'
      : clave === 'cierre_mostrar_esperado' ? `Efectivo esperado al cierre: ${valor === '1' ? 'se muestra' : 'no se muestra'}`
      : `Impresión de apertura y cierre ${valor === '1' ? 'activada' : 'desactivada'}`);
  } catch(e) {
    if (el.type === 'checkbox') el.checked = !el.checked;
    else el.value = valor === 'barra' ? 'principal' : 'barra';
    UI.toast(e.message, 'error');
  }
};

Pages.config._guardarSector = async function(sector) {
  const body = sector === 'cocina'
    ? { printer_ip: document.getElementById('cfg-printer-ip').value.trim(),
        printer_nombre: document.getElementById('cfg-printer-nom').value.trim(),
        comanda_cliente_cocina: document.getElementById('cfg-cliente-cocina').checked ? '1' : '0' }
    : { printer_ip_barra: document.getElementById('cfg-printer-ip-barra').value.trim(),
        printer_nombre_barra: document.getElementById('cfg-printer-nom-barra').value.trim(),
        comanda_cliente_barra: document.getElementById('cfg-cliente-barra').checked ? '1' : '0' };
  try {
    await API.put('/api/config', body);
    UI.toast(`Impresora ${sector} guardada`);
    Pages.config._guardado(sector);
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.config._guardarTabla = async function() {
  const v = document.getElementById('cfg-tabla-caracteres').value;
  try {
    await API.put('/api/config', { impresora_tabla: v });
    UI.toast('Tabla de caracteres guardada');
    Pages.config._guardado('tabla');
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.config._testImpresora = async function(sector) {
  const url = sector === 'cocina' ? '/api/bar/test-impresora' : '/api/bar/test-impresora-barra';
  try { await API.post(url); UI.toast(`Prueba enviada a ${sector}`); }
  catch(e) { UI.toast(UI.errImpresion(e, 'la prueba'), 'error', 6000); }
};

Pages.config._verImpresoras = async function() {
  try {
    const res = await API.get('/api/bar/impresoras');
    const lista = (res.impresoras || []);
    UI.modal({
      title: 'Impresoras disponibles', size: 'modal-sm', cierre: 'fuera',
      body: lista.length
        ? `<ul style="list-style:none;display:flex;flex-direction:column;gap:6px">
            ${lista.map(p => `<li style="padding:8px 12px;background:var(--bg3);border-radius:6px;font-size:13px;cursor:pointer;border:1px solid var(--border)"
              onclick="document.getElementById('cfg-printer-nom').value=${UI.fmt.jsArg(p)};UI.closeAllModals();UI.toast('Impresora seleccionada')">${UI.fmt.esc(p)}</li>`).join('')}
           </ul>`
        : '<p style="color:var(--text3);font-size:13px">No se encontraron impresoras Windows.' + (res.error ? `<br><small>${UI.fmt.esc(res.error)}</small>` : '') + '</p>',
      footer: `<button class="btn btn-ghost" onclick="UI.closeAllModals()">Cerrar</button>`
    });
  } catch(e) { UI.toast(e.message, 'error'); }
};

/* ── Actualizaciones ────────────────────────────────────
   Desde 1.0.19 el servidor no usa la API de GitHub: lee la versión de la página
   pública de releases y descarga el zip del tag. Entre una consulta real y la
   siguiente pasan al menos 60 s (el servidor responde con el último resultado y el
   botón queda bloqueado con cuenta regresiva). No hay chequeos automáticos. */
Pages.config._bloquearVerificar = function(seg) {
  const btn = document.getElementById('btn-check-update');
  if (!btn) return;
  clearInterval(Pages.config._timerUpd);
  let resta = Math.max(0, Math.round(Number(seg) || 0));
  const pintar = () => {
    const b = document.getElementById('btn-check-update');
    if (!b) { clearInterval(Pages.config._timerUpd); return; }
    if (resta <= 0) {
      clearInterval(Pages.config._timerUpd);
      b.disabled = false; b.textContent = 'Verificar actualizaciones';
      return;
    }
    b.disabled = true; b.textContent = `Verificar de nuevo en ${resta} s`;
    resta--;
  };
  pintar();
  if (resta >= 0) Pages.config._timerUpd = setInterval(pintar, 1000);
};

Pages.config._linkNovedades = function(res) {
  const url = String(res.novedades_url || '');
  if (!/^https?:\/\//.test(url)) return '';
  return `<a href="${Pages.config._esc(url)}" target="_blank" rel="noopener noreferrer"
    style="font-size:12px;color:var(--accent,var(--amber));text-decoration:underline">Ver novedades</a>`;
};

Pages.config._checkUpdate = async function() {
  const btn = document.getElementById('btn-check-update');
  const box = document.getElementById('update-status');
  if (!box) return;
  const esc = Pages.config._esc;

  btn.disabled = true;
  box.innerHTML = `<div style="display:flex;align-items:center;gap:8px;color:var(--text2);font-size:13px">
    <div class="spinner" style="width:16px;height:16px"></div> Consultando GitHub…</div>`;

  let espera = 60;
  try {
    const res = await API.get('/api/update/check');
    Pages.config._updateInfo = res;
    if (res.espera) espera = res.espera;

    if (!res.hay_update) {
      box.innerHTML = `
        <div style="display:flex;align-items:center;gap:8px;padding:10px 12px;
          background:var(--bg3);border-radius:var(--radius);border:1px solid var(--border)">
          <span style="color:var(--green);font-size:18px">✓</span>
          <div>
            <div style="font-size:13px;font-weight:600">Ya tenés la última versión</div>
            <div style="font-size:11px;color:var(--text3)">${esc(res.version_local)}${res.local_mas_nueva
              ? ` · la última publicada es ${esc(res.version_remota)}` : ''}</div>
          </div>
        </div>`;
    } else {
      box.innerHTML = `
        <div style="padding:14px;background:var(--bg3);border-radius:var(--radius);
          border:1.5px solid var(--amber)">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
              <span style="font-size:13px;font-weight:700;color:var(--amber)">
                Nueva versión disponible: ${esc(res.version_remota)}
              </span>
              ${Pages.config._linkNovedades(res)}
            </div>
            <span style="font-size:11px;color:var(--text3)">Actual: ${esc(res.version_local)}</span>
          </div>
          <button class="btn btn-primary btn-sm" onclick="Pages.config._applyUpdate()">
            ⬇️ Aplicar actualización ${esc(res.version_remota)}
          </button>
        </div>`;
    }
  } catch(e) {
    if (e && e.data && e.data.espera) espera = e.data.espera;
    box.innerHTML = `<div style="color:var(--red);font-size:13px">⚠️ ${esc(e.message)}</div>`;
  } finally {
    Pages.config._bloquearVerificar(espera);
  }
};

Pages.config._applyUpdate = async function() {
  const info = Pages.config._updateInfo;
  if (!info) return;
  const box  = document.getElementById('update-status');
  const esc  = Pages.config._esc;

  UI.confirm(
    `¿Aplicar la actualización <strong>${esc(info.version_remota)}</strong>?<br>
     <span style="font-size:12px;color:var(--text3)">
       Antes se hace un respaldo de la base. El servidor se reiniciará automáticamente
       y la página se recargará en ~15 segundos.
     </span>`,
    async () => {
      box.innerHTML = `<div style="display:flex;align-items:center;gap:8px;color:var(--amber);font-size:13px">
        <div class="spinner" style="width:16px;height:16px"></div> Descargando, verificando y aplicando…</div>`;

      try {
        // Solo la versión: la URL de descarga la arma el servidor
        const res = await API.post('/api/update/apply', { version: info.version_remota });

        if (!res.reiniciando) {
          // Archivos actualizados pero el reinicio automático no arrancó: el
          // servidor sigue vivo con la versión anterior.
          box.innerHTML = `<div style="color:var(--amber);font-size:13px">⚠️ ${esc(res.aviso || 'No se pudo reiniciar automáticamente.')}</div>`;
          Pages.config._checkVersion();
          return;
        }

        box.innerHTML = `<div style="display:flex;align-items:center;gap:8px;color:var(--green);font-size:13px">
          <div class="spinner" style="width:16px;height:16px"></div>
          Actualización aplicada. Reiniciando servidor…</div>`;

        // Esperar a que vuelva corriendo la versión nueva, luego recargar
        Pages.config._pollRestart(info.version_remota, 'update-status');

      } catch(e) {
        box.innerHTML = `<div style="color:var(--red);font-size:13px">⚠️ ${esc(e.message)}</div>`;
      }
    }
  );
};

/* Espera a que el servidor vuelva corriendo la versión `target`. El reinicio
   puede tardar (espera del servidor viejo + health-check + rollback si falla):
   hasta 60 intentos de 2 s. Si el servidor vuelve pero con OTRA versión,
   hubo rollback (o el reinicio no cargó el código nuevo).
   `prefijo` (opcional): HTML ya escapado que queda arriba de cada mensaje; si
   viene, al terminar bien NO se recarga sola sino que muestra un botón. */
Pages.config._pollRestart = async function(target, boxId, prefijo = '') {
  const msg = html => { const b = document.getElementById(boxId); if (b) b.innerHTML = prefijo + html; };
  let caido = false;
  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, 2000));
    let v;
    try { v = await API.get('/api/version'); }   // público, no requiere auth
    catch { caido = true; continue; }
    if (v.running === target) {
      if (!prefijo) { location.reload(); return; }
      msg(`<div style="color:var(--green);font-size:13px;margin-bottom:10px">✅ El sistema ya corre la versión
        <b>${Pages.config._esc(v.running)}</b>.</div>
        <button class="btn btn-primary btn-sm" onclick="location.reload()">Recargar</button>`);
      return;
    }
    if (caido) {
      msg(`<div style="color:var(--red);font-size:13px">⚠️ El sistema volvió con la versión
        <b>${Pages.config._esc(v.running)}</b>, no con ${Pages.config._esc(target)}: la versión nueva no pudo
        arrancar y se restauró la anterior. Detalle en <b>restart_log.txt</b> (carpeta del sistema).</div>`);
      return;
    }
  }
  msg(`<div style="color:var(--red);font-size:13px">⚠️ El servidor tardó demasiado en volver.
    Recargá la página; si no responde, abrí el sistema con INICIAR.bat y revisá restart_log.txt.</div>`);
};

Pages.config._esc = s => String(s ?? '').replace(/[&<>"']/g,
  c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* Aviso si version.txt (disco) no coincide con la versión que está corriendo */
Pages.config._checkVersion = async function() {
  const box = document.getElementById('version-status');
  if (!box) return;
  let v;
  try { v = await API.get('/api/version'); } catch { return; }
  if (!v.running || v.running === v.disk) { box.innerHTML = ''; return; }
  const esAdmin = ['admin', 'owner'].includes(App.user()?.rol);
  box.innerHTML = `
    <div style="padding:14px;margin-bottom:16px;background:var(--bg3);border-radius:var(--radius);border:2px solid var(--red)">
      <div style="font-size:14px;font-weight:700;color:var(--red);margin-bottom:6px">
        ⚠️ Hay una actualización aplicada pero el sistema no se reinició
      </div>
      <div style="font-size:12px;color:var(--text2);line-height:1.5;margin-bottom:10px">
        En ejecución: <b>${Pages.config._esc(v.running)}</b> · En disco: <b>${Pages.config._esc(v.disk)}</b>.
        Hasta reiniciar, el sistema sigue funcionando con la versión anterior.
      </div>
      ${esAdmin
        ? `<button class="btn btn-primary btn-sm" onclick="Pages.config._reiniciar()">Reiniciar sistema</button>`
        : `<div style="font-size:12px;color:var(--text3)">Pedile a un administrador que reinicie el sistema.</div>`}
    </div>`;
};

/* ── Respaldos de la base ──────────────────────────────── */
Pages.config._haceCuanto = function(horas) {
  if (horas == null) return '';
  if (horas < 1)  return `hace ${Math.max(0, Math.round(horas * 60))} min`;
  if (horas < 48) return `hace ${Math.round(horas)} h`;
  return `hace ${Math.floor(horas / 24)} días`;
};

Pages.config._tamano = function(b) {
  b = Number(b) || 0;
  if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
  return Math.max(1, Math.round(b / 1024)) + ' KB';
};

Pages.config._renderRespaldos = function(e) {
  const box = document.getElementById('backup-status');
  const hdr = document.getElementById('backup-hdr-alerta');
  const btn = document.getElementById('btn-backup-ahora');
  if (!box) return;
  const esc = Pages.config._esc;
  const vencido = !e.ultimo || e.antiguedad_horas > 48;
  const alerta  = vencido || e.ultimo_intento_fallo;
  let html = '';
  if (alerta) {
    const motivos = [];
    if (!e.ultimo) motivos.push('No hay ningún respaldo de la base.');
    else if (vencido) motivos.push(`El último respaldo es de ${esc(Pages.config._haceCuanto(e.antiguedad_horas))} (más de 48 h).`);
    if (e.ultimo_intento_fallo) {
      const it = e.ultimo_intento || {};
      motivos.push(`Falló el último intento (${esc(it.motivo)}, ${esc(it.fecha)}): ${esc(it.error)}`);
    }
    html += `
      <div style="padding:12px 14px;margin-bottom:14px;background:var(--bg3);border-radius:var(--radius);border:2px solid var(--red)">
        <div style="font-size:14px;font-weight:700;color:var(--red);margin-bottom:6px">⚠️ Atención con los respaldos</div>
        <div style="font-size:12px;color:var(--text2);line-height:1.5">${motivos.join('<br>')}<br>
          Hacé un respaldo ahora y, si vuelve a fallar, revisá <b>backup_log.txt</b>.</div>
      </div>`;
  }
  if (e.ultimo) {
    const u = e.ultimo;
    html += `
      <div style="font-size:13px;color:var(--text2);line-height:1.7">
        Último respaldo: <b>${esc(u.fecha)}</b> (${esc(Pages.config._haceCuanto(e.antiguedad_horas))})<br>
        Motivo: <b>${esc(u.motivo)}</b> · Tamaño: <b>${esc(Pages.config._tamano(u.tamano))}</b><br>
        Respaldos guardados: <b>${esc(e.cantidad)}</b>
      </div>`;
  }
  html += `<div style="font-size:11px;color:var(--text3);margin-top:6px">Carpeta: ${esc(e.carpeta)}</div>`;
  if (e.en_curso) {
    html += `<div style="display:flex;align-items:center;gap:8px;color:var(--amber);font-size:13px;margin-top:10px">
      <div class="spinner" style="width:16px;height:16px"></div> Respaldo en curso…</div>`;
  }
  box.innerHTML = html;
  if (hdr) hdr.innerHTML = alerta
    ? `<span style="color:var(--red);font-size:12px;font-weight:700">⚠️ Revisar</span>` : '';
  if (btn) btn.disabled = !!e.en_curso;
};

Pages.config._cargarRespaldos = async function() {
  const box = document.getElementById('backup-status');
  if (!box) return null;
  try {
    const e = await API.get('/api/backup/estado');
    Pages.config._renderRespaldos(e);
    return e;
  } catch(err) {
    box.innerHTML = `<div style="color:var(--red);font-size:13px">⚠️ No se pudo leer el estado de los respaldos: ${Pages.config._esc(err.message)}</div>`;
    return null;
  }
};

Pages.config._respaldoAhora = async function() {
  const btn = document.getElementById('btn-backup-ahora');
  if (btn) btn.disabled = true;
  try {
    await API.post('/api/backup/ahora');
  } catch(err) {
    UI.toast(err.message, 'error', 6000);
    Pages.config._cargarRespaldos();
    Pages.config._redondeoPrevia();
    return;
  }
  // El respaldo corre en segundo plano: consultar el estado hasta que termine.
  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, i === 0 ? 400 : 1500));
    const e = await Pages.config._cargarRespaldos();
    if (!e) return;
    if (!e.en_curso) {
      if (e.ultimo_intento_fallo) UI.toast('El respaldo falló. Ver detalle en la tarjeta.', 'error', 6000);
      else UI.toast('Respaldo hecho');
      return;
    }
  }
};

Pages.config._reiniciar = function() {
  UI.confirm(
    `¿Reiniciar el sistema ahora?<br>
     <span style="font-size:12px;color:var(--text3)">
       Se corta unos segundos para todos los equipos. La página se recarga sola.
     </span>`,
    async () => {
      const box = document.getElementById('version-status');
      try {
        const v = await API.get('/api/version');
        await API.post('/api/restart');
        if (box) box.innerHTML = `<div style="display:flex;align-items:center;gap:8px;color:var(--amber);font-size:13px;margin-bottom:16px">
          <div class="spinner" style="width:16px;height:16px"></div> Reiniciando el sistema…</div>`;
        Pages.config._pollRestart(v.disk, 'version-status');
      } catch(e) {
        UI.toast(e.message, 'error', 8000);
      }
    }
  );
};

Pages.config._updateInfo = null;

/* ── Importar Excel ─────────────────────────────────────── */
Pages.config._importarExcel = async function(input) {
  const file = input.files[0];
  if (!file) return;
  const fd = new FormData();
  fd.append('archivo', file);
  try {
    const res = await API.upload('/api/productos/import', fd, 'POST');
    input.value = '';
    Pages.config();   // recargar para mostrar categorías y productos nuevos
    Pages.config._resultadoImport(res);
  } catch(e) { UI.toast(e.message, 'error'); input.value = ''; }
};

/* Resultado de importar: toast si salió todo; si hubo filas rechazadas, la lista. */
Pages.config._resultadoImport = function(res) {
  const esc = UI.fmt.esc;
  const partes = [`${res.creados} nuevos`, `${res.actualizados} actualizados`];
  if (res.renombrados) partes.push(`${res.renombrados} renombrados`);
  if (res.imagenes_faltantes) partes.push(`${res.imagenes_faltantes} imágenes no encontradas`);
  if (res.errores) partes.push(`${res.errores} con error`);
  const rech = res.rechazadas || [];
  if (!rech.length && !res.ids_ignorados) {
    return UI.toast('Importados: ' + partes.join(', '), res.imagenes_faltantes || res.errores ? 'warn' : 'ok', 6000);
  }
  UI.modal({
    title: 'Importación de productos', size: 'modal-lg', cierre: 'fuera',
    body: `<p style="margin-bottom:10px">${esc(partes.join(' · '))}</p>
      ${res.ids_ignorados ? `<p class="pres-aviso" style="font-size:13px;margin-bottom:10px">⚠ El Excel es de otra instalación: la columna ID se ignoró y los productos se identificaron por nombre.</p>` : ''}
      ${rech.length ? `<p style="font-weight:600;margin-bottom:6px">${rech.length} fila${rech.length === 1 ? '' : 's'} no se aplicaron (el resto sí):</p>
        <ul style="margin:0 0 0 18px;font-size:13px;line-height:1.6">${rech.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`,
    footer: `<button class="btn btn-primary" onclick="UI.closeModal(this)">Entendido</button>`
  });
};

/* ── Categorías ─────────────────────────────────────────── */
Pages.config._catModal = function(cat = null) {
  UI.modal({
    title: cat ? 'Editar Categoría' : 'Nueva Categoría', size: 'modal-sm',
    body: `
      <div class="form-group"><label>Nombre</label>
        <input class="form-control" id="cat-nombre" value="${UI.fmt.esc(cat?.nombre || '')}" placeholder="Bebidas Frías">
      </div>
      <div class="form-row">
        <div class="form-group"><label>Orden</label>
          <input class="form-control" id="cat-orden" type="number" value="${cat?.orden ?? 0}">
        </div>
        <div class="form-group"><label>Color</label>
          <input class="form-control" id="cat-color" type="color" value="${UI.fmt.esc(cat?.color || '#1a3a5c')}" style="height:40px;padding:4px">
        </div>
      </div>
      <div class="form-group"><label>Sector de comanda</label>
        <select class="form-control" id="cat-sector">
          <option value="cocina" ${(cat?.sector||'cocina')==='cocina'?'selected':''}>Cocina</option>
          <option value="barra"  ${cat?.sector==='barra'?'selected':''}>Barra</option>
        </select>
      </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.config._saveCat(${cat?.id||'null'})">
               ${cat ? 'Guardar' : 'Crear'}
             </button>`
  });
  setTimeout(() => document.getElementById('cat-nombre')?.focus(), 100);
};

Pages.config._nuevaCat = () => Pages.config._catModal(null);
Pages.config._editCat  = function(id) {
  const cat = Pages.config._cats.find(c => c.id === id);
  if (cat) Pages.config._catModal(cat);
};

Pages.config._saveCat = async function(id) {
  const nombre = document.getElementById('cat-nombre').value.trim();
  const orden  = parseInt(document.getElementById('cat-orden').value) || 0;
  const color  = document.getElementById('cat-color').value;
  const sector = document.getElementById('cat-sector').value;
  if (!nombre) return UI.toast('Nombre requerido', 'warn');
  try {
    if (id) await API.put(`/api/productos/categorias/${id}`, { nombre, orden, color, activa: 1, sector });
    else    await API.post('/api/productos/categorias', { nombre, orden, color, sector });
    UI.closeAllModals();
    UI.toast(id ? 'Categoría actualizada' : 'Categoría creada');
    const cats = await API.get('/api/productos/categorias');
    Pages.config._cats = cats;
    const tbody = document.getElementById('cats-tbody');
    if (tbody) tbody.innerHTML = Pages.config._renderCats(cats);
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.config._delCat = function(id, nombre) {
  UI.confirm(`¿Eliminar la categoría "${UI.fmt.esc(nombre)}"? Sus productos pasarán a "Sin Categoría".`, async () => {
    try {
      await API.del(`/api/productos/categorias/${id}`);
      UI.toast('Categoría eliminada');
      const cats = await API.get('/api/productos/categorias');
      Pages.config._cats = cats;
      const tbody = document.getElementById('cats-tbody');
      if (tbody) tbody.innerHTML = Pages.config._renderCats(cats);
    } catch(e) { UI.toast(e.message, 'error'); }
  });
};

/* ── Zonas ──────────────────────────────────────────────── */
Pages.config._nuevaZona = function() {
  UI.modal({
    title: 'Nueva Zona', size: 'modal-sm',
    body: `<div class="form-group"><label>Nombre</label>
             <input class="form-control" id="zona-nombre" placeholder="ej: Terraza, Salón VIP">
           </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.config._guardarZona(null)">Crear</button>`
  });
  setTimeout(() => document.getElementById('zona-nombre')?.focus(), 100);
};

Pages.config._editarZona = function(nombre) {
  UI.modal({
    title: 'Renombrar Zona', size: 'modal-sm',
    body: `<div class="form-group"><label>Nuevo nombre</label>
             <input class="form-control" id="zona-nombre" value="${UI.fmt.esc(nombre)}">
           </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.config._guardarZona(${UI.fmt.jsArg(nombre)})">Renombrar</button>`
  });
  setTimeout(() => { const el = document.getElementById('zona-nombre'); el?.focus(); el?.select(); }, 100);
};

Pages.config._guardarZona = async function(viejo) {
  const nombre = document.getElementById('zona-nombre')?.value.trim();
  if (!nombre) return UI.toast('Ingresá un nombre', 'warn');
  try {
    if (viejo) await API.put('/api/zonas', { old: viejo, new: nombre });
    else       await API.post('/api/zonas', { nombre });
    UI.closeAllModals();
    UI.toast(viejo ? 'Zona renombrada' : 'Zona creada');
    const zonas = await API.get('/api/zonas');
    Pages.config._zonas = zonas;
    const tbody = document.getElementById('zonas-tbody');
    if (tbody) tbody.innerHTML = Pages.config._renderZonas(zonas);
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.config._eliminarZona = function(nombre) {
  UI.confirm(`¿Eliminar la zona "${UI.fmt.esc(nombre)}"? Las mesas de esa zona quedarán sin zona.`, async () => {
    try {
      await API.del(`/api/zonas/${encodeURIComponent(nombre)}`);
      UI.toast('Zona eliminada');
      const zonas = await API.get('/api/zonas');
      Pages.config._zonas = zonas;
      const tbody = document.getElementById('zonas-tbody');
      if (tbody) tbody.innerHTML = Pages.config._renderZonas(zonas);
    } catch(e) { UI.toast(e.message, 'error'); }
  });
};

/* ── Usuarios ───────────────────────────────────────────── */
Pages.config._userModal = function(u = null) {
  const _SWATCHES = ['#e67e22','#e74c3c','#e91e63','#9b59b6','#3498db','#1abc9c','#2ecc71','#f1c40f','#00bcd4','#34495e','#795548','#607d8b'];
  const swatchHtml = _SWATCHES.map(c =>
    `<span onclick="document.getElementById('usr-color').value='${c}';this.parentNode.querySelectorAll('.usr-swatch').forEach(s=>s.style.outline='none');this.style.outline='2px solid #fff'"
      class="usr-swatch"
      style="width:20px;height:20px;border-radius:50%;background:${c};cursor:pointer;display:inline-block;flex-shrink:0;outline:${(u?.color||'#e67e22')===c?'2px solid #fff':'none'};outline-offset:2px"
      title="${c}"></span>`
  ).join('');
  UI.modal({
    title: u ? `Editar ${UI.fmt.esc(u.username)}` : 'Nuevo Usuario', size: 'modal-sm',
    body: `
      <div class="form-group"><label>Usuario</label>
        <input class="form-control" id="usr-username" value="${UI.fmt.esc(u?.username || '')}" ${u ? 'readonly style="opacity:.6"' : ''}>
      </div>
      <div class="form-group"><label>Nombre</label>
        <input class="form-control" id="usr-nombre" value="${UI.fmt.esc(u?.nombre || '')}">
      </div>
      <div class="form-group"><label>${u ? 'Nueva contraseña (vacío = no cambiar)' : 'Contraseña *'}</label>
        ${UI.clave('usr-pass', { placeholder: `Mínimo ${UI.CLAVE_MIN} caracteres`, oninput: 'Pages.config._usrClaveCambia()' })}
      </div>
      <div class="form-group" id="usr-pass2-box" style="${u ? 'display:none' : ''}"><label>Repetir contraseña *</label>
        ${UI.clave('usr-pass2', { placeholder: 'La misma otra vez', oninput: 'Pages.config._usrClaveCambia()' })}
        <div class="clave-aviso" id="usr-pass-aviso"></div>
      </div>
      ${u ? `<div class="form-group clave-confirma" id="usr-admin-box" style="display:none">
        <label>${u.id === App.user()?.id ? 'Tu contraseña actual' : `Tu contraseña (${UI.fmt.esc(App.user()?.username || '')})`} *</label>
        ${UI.clave('usr-admin', { placeholder: 'Para confirmar el cambio', autocomplete: 'current-password' })}
      </div>` : ''}
      <div class="form-row">
        <div class="form-group"><label>Rol</label>
          <select class="form-control" id="usr-rol" data-original-rol="${u?.rol||'mesero'}"
            ${u?.rol==='owner' && App.user()?.rol!=='owner' ? 'disabled' : ''}>
            <option value="mesero" ${u?.rol==='mesero'?'selected':''}>Mesero</option>
            <option value="caja"   ${u?.rol==='caja'  ?'selected':''}>Cajero</option>
            <option value="admin"  ${u?.rol==='admin' ?'selected':''}>Administrador</option>
            ${(App.user()?.rol==='owner' || u?.rol==='owner') ? `<option value="owner" ${u?.rol==='owner'?'selected':''}>Owner</option>` : ''}
          </select>
        </div>
        ${u ? `<div class="form-group"><label>Estado</label>
          <select class="form-control" id="usr-activo">
            <option value="1" ${u.activo?'selected':''}>Activo</option>
            <option value="0" ${!u.activo?'selected':''}>Inactivo</option>
          </select>
        </div>` : ''}
      </div>
      <div class="form-group">
        <label>Color de avatar</label>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <input type="color" id="usr-color" value="${UI.fmt.esc(u?.color||'#e67e22')}"
            style="width:32px;height:32px;border:2px solid var(--border);border-radius:50%;padding:2px;cursor:pointer;background:none;flex-shrink:0"
            oninput="this.parentNode.querySelectorAll('.usr-swatch').forEach(s=>s.style.outline='none')">
          <div style="display:flex;gap:6px;flex-wrap:wrap">${swatchHtml}</div>
        </div>
      </div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-primary" onclick="Pages.config._saveUser(${u?.id||'null'})">${u ? 'Guardar' : 'Crear'}</button>`
  });
  setTimeout(() => document.getElementById(u ? 'usr-nombre' : 'usr-username')?.focus(), 100);
};

/* Al escribir una contraseña nueva aparecen «Repetir» y (al editar) «Tu contraseña»;
   debajo, el aviso de largo mínimo o de que no coinciden. */
Pages.config._usrClaveCambia = function() {
  const p1 = document.getElementById('usr-pass')?.value || '';
  const p2 = document.getElementById('usr-pass2')?.value || '';
  const box2 = document.getElementById('usr-pass2-box');
  const adm  = document.getElementById('usr-admin-box');
  const edit = !!adm;
  if (edit) { box2.style.display = p1 ? '' : 'none'; adm.style.display = p1 ? '' : 'none'; }
  const av = document.getElementById('usr-pass-aviso');
  if (!av) return;
  const msg = !p1 ? '' : p1.length < UI.CLAVE_MIN ? `Faltan ${UI.CLAVE_MIN - p1.length} caracteres (mínimo ${UI.CLAVE_MIN})`
            : p2 && p2 !== p1 ? 'No coinciden' : p2 ? '✓ Coinciden' : '';
  av.textContent = msg;
  av.className = 'clave-aviso' + (msg.startsWith('✓') ? ' ok' : msg ? ' mal' : '');
};

Pages.config._nuevoUsuario = () => Pages.config._userModal(null);
Pages.config._editUsuario  = function(id) {
  const u = Pages.config._users.find(u => u.id === id);
  if (u) Pages.config._userModal(u);
};

Pages.config._saveUser = async function(id) {
  const nombre   = document.getElementById('usr-nombre').value.trim();
  const password = document.getElementById('usr-pass').value;
  const rolEl    = document.getElementById('usr-rol');
  const rol      = rolEl.disabled ? (rolEl.dataset.originalRol || rolEl.value) : rolEl.value;
  const activo   = id ? parseInt(document.getElementById('usr-activo')?.value ?? '1') : 1;
  const color    = document.getElementById('usr-color')?.value || '#e67e22';
  const password2 = document.getElementById('usr-pass2')?.value || '';
  const claveAdmin = document.getElementById('usr-admin')?.value || '';
  if (!nombre) return UI.toast('Nombre requerido', 'warn');
  if (!id && !password) return UI.toast('Contraseña requerida', 'warn');
  if (password) {
    if (password.length < UI.CLAVE_MIN) return UI.toast(`La contraseña debe tener al menos ${UI.CLAVE_MIN} caracteres`, 'warn');
    if (password !== password2) return UI.toast('Las contraseñas no coinciden', 'warn');
    if (id && !claveAdmin) return UI.toast('Escribí tu contraseña para confirmar el cambio', 'warn');
  }
  try {
    if (id) {
      const body = { nombre, rol, activo, color };
      if (password) Object.assign(body, { password, password2, clave_admin: claveAdmin });
      const r = await API.put(`/api/auth/${id}`, body);
      // Cambió SU contraseña: las otras sesiones se cerraron; esta sigue con un token nuevo.
      if (r && r.token) API.setToken(r.token);
    } else {
      const username = document.getElementById('usr-username').value.trim();
      if (!username) return UI.toast('Usuario requerido', 'warn');
      await API.post('/api/auth', { username, nombre, password, password2, rol, color });
    }
    UI.closeAllModals();
    UI.toast(id ? (password ? 'Usuario actualizado (contraseña cambiada)' : 'Usuario actualizado') : 'Usuario creado');
    const users = await API.get('/api/auth');
    Pages.config._users = users;
    const tbody = document.getElementById('users-tbody');
    if (tbody) tbody.innerHTML = Pages.config._renderUsers(users);
  } catch(e) { UI.toast(e.message, 'error'); }
};

Pages.config._delUsuario = function(id, username) {
  const u = (Pages.config._users || []).find(x => x.id === id);
  if (u && u.rol === 'admin') return Pages.config._delAdmin(id, username);
  UI.confirm(`¿Eliminar el usuario "${UI.fmt.esc(username)}"?`, async () => {
    try {
      await API.del(`/api/auth/${id}`);
      UI.toast('Usuario eliminado');
      const users = await API.get('/api/auth');
      Pages.config._users = users;
      const tbody = document.getElementById('users-tbody');
      if (tbody) tbody.innerHTML = Pages.config._renderUsers(users);
    } catch(e) { UI.toast(e.message, 'error'); }
  });
};

/* Eliminar un administrador: pide la contraseña de quien elimina (la valida el servidor). */
Pages.config._delAdmin = function(id, username) {
  const ov = UI.modal({
    title: `Eliminar al administrador "${UI.fmt.esc(username)}"`, size: 'modal-sm',
    body: `<p style="color:var(--text2);line-height:1.5;margin-bottom:12px">Para eliminar un administrador escribí tu contraseña.</p>
           <div class="form-group"><label>Tu contraseña</label>${UI.clave('del-admin-clave', { autocomplete: 'current-password' })}</div>`,
    footer: `<button class="btn btn-ghost" onclick="UI.closeModal(this)">Cancelar</button>
             <button class="btn btn-danger" id="del-admin-ok">Eliminar</button>`
  });
  setTimeout(() => document.getElementById('del-admin-clave')?.focus(), 80);
  ov.querySelector('#del-admin-ok').onclick = async () => {
    const password = document.getElementById('del-admin-clave').value;
    if (!password) return UI.toast('Escribí tu contraseña', 'warn');
    try {
      await API.del(`/api/auth/${id}`, { password });
      UI.closeModal(ov); UI.toast('Usuario eliminado');
      const users = await API.get('/api/auth');
      Pages.config._users = users;
      const tbody = document.getElementById('users-tbody');
      if (tbody) tbody.innerHTML = Pages.config._renderUsers(users);
    } catch (e) { UI.toast(e.message, 'error'); }
  };
};

/* ── Carta QR ───────────────────────────────────────────── */
Pages.config._copiarUrl = function() {
  const v = document.getElementById('carta-url')?.value;
  if (!v) return;
  navigator.clipboard.writeText(v).then(() => UI.toast('URL copiada')).catch(() => {
    document.getElementById('carta-url').select(); document.execCommand('copy'); UI.toast('URL copiada');
  });
};

Pages.config._imprimirQr = function() {
  const url    = Pages.config._cartaUrl;            // la IP de la red, igual que el QR en pantalla
  if (!url) { UI.toast('No se detectó la red local de esta PC: no se puede imprimir el QR de la carta', 'error'); return; }
  const qr     = UI.qrSvg(url, 220);          // generador local: sin internet
  const nombre = App.config().nombre_local || 'Comedor & Bar';
  const win    = window.open('', '_blank', 'width=420,height=520');
  win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>QR Carta</title>
    <style>body{font-family:system-ui,sans-serif;text-align:center;padding:40px;background:#fff;color:#111}
    h2{margin:0 0 6px;font-size:20px}p{color:#555;font-size:13px;margin:0 0 20px}
    svg{width:220px;height:220px;display:block;margin:0 auto 14px}
    small{font-size:11px;color:#888;word-break:break-all}
    @media print{button{display:none}}</style></head><body>
    <h2>${UI.fmt.esc(nombre)}</h2><p>Escaneá para ver nuestra carta</p>
    ${qr}<small>${UI.fmt.esc(url)}</small><br><br>
    <button onclick="window.print()">🖨️ Imprimir</button></body></html>`);
  win.document.close();
};

/* ── Sistema ────────────────────────────────────────────── */
Pages.config._shortcut = async function() {
  try { await API.post('/api/shortcut'); UI.toast('Acceso directo creado en el escritorio'); }
  catch(e) { UI.toast(e.message, 'error'); }
};

/* ── Redondeo de precios con vista previa (antes/después) ───────────────────── */
Pages.config._redondeoPrevia = async function() {
  const box = document.getElementById('cfg-redondeo-previa');
  const sel = document.getElementById('cfg-redondeo');
  if (!box || !sel) return;
  const sym = Pages.config._cfg?.moneda || '$';
  try {
    const r = await API.post('/api/precios/simular', { redondeo: +sel.value, muestra: 4 });
    box.innerHTML = r.muestra.length === 0
      ? '<p class="text-sm text-muted">Ningún producto vende en formatos todavía.</p>'
      : `<table class="pres-edit" style="max-width:560px"><thead><tr><th>Producto</th><th>Con $${r.redondeo_actual} (actual)</th><th>Con $${r.redondeo}</th></tr></thead><tbody>
         ${r.muestra.map(x => `<tr><td>${Pages.config._esc(x.nombre)} <span class="pres-origen">${Pages.config._esc(x.origen)}</span></td>
           <td class="font-mono">${UI.money(x.antes, sym)}</td>
           <td class="font-mono" style="color:${x.antes !== x.despues ? 'var(--amber)' : 'inherit'}">${UI.money(x.despues, sym)}</td></tr>`).join('')}
         </tbody></table>`;
  } catch (e) { box.innerHTML = `<p class="text-red text-sm">${Pages.config._esc(e.message)}</p>`; }
};

Pages.config._guardarRedondeo = async function() {
  const v = +document.getElementById('cfg-redondeo').value;
  try {
    await API.put('/api/config', { redondeo_precios: String(v) });   // el servidor solo acepta texto
    Pages.config._cfg.redondeo_precios = String(v);
    UI.toast(`Redondeo: múltiplo de $${v}`);
    Pages.config._guardado('precios');
    Pages.config._redondeoPrevia();
  } catch (e) { UI.toast(e.message, 'error'); }
};

/* ── Descuento máximo para mozos (0 a 100, hasta 2 decimales; 100 = sin tope) ─────── */
Pages.config._guardarDescMax = async function() {
  const inp = document.getElementById('cfg-desc-max-mesero');
  const err = document.getElementById('cfg-desc-max-error');
  const v = String(inp.value || '').trim().replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(v) || parseFloat(v) > 100) {
    err.textContent = 'Usá un número de 0 a 100, con hasta 2 decimales (100 = sin tope)';
    inp.focus(); return;
  }
  try {
    await API.put('/api/config', { descuento_max_mesero: v });      // el servidor solo acepta texto
    const n = String(parseFloat(v));
    Pages.config._cfg.descuento_max_mesero = n;
    inp.value = n;
    UI.toast(parseFloat(v) >= 100 ? 'Descuento de los mozos: sin tope' : `Descuento máximo para mozos: ${n.replace('.', ',')}%`);
    Pages.config._guardado('descmax');
  } catch (e) { err.textContent = e.message; }
};

/* ── Cambios sin guardar ────────────────────────────────────
   Los campos que se guardan con un botón Guardar (el resto se guarda solo al
   tocarlo: interruptores de sector, formas de pago, logos). Al dibujar la página se
   toma la foto de lo que vino del servidor; cada Guardar exitoso actualiza la de su
   grupo. Salir a otra pantalla, ⟳ o importar el Excel vuelven a dibujar la página:
   con cambios pendientes preguntan «¿Descartar los cambios?». */
Pages.config._GRUPOS = {
  local:   { nombre: 'Información del local', ids: ['cfg-nombre', 'cfg-tel', 'cfg-dir', 'cfg-moneda', 'cfg-pie', 'cfg-alias', 'cfg-titular', 'cfg-mostrar-alias', 'cfg-mostrar-nombre', 'cfg-mostrar-orden'] },
  precios: { nombre: 'Redondeo de precios',   ids: ['cfg-redondeo'] },
  cocina:  { nombre: 'Impresora de cocina',   ids: ['cfg-printer-ip', 'cfg-printer-nom', 'cfg-cliente-cocina'] },
  barra:   { nombre: 'Impresora de barra',    ids: ['cfg-printer-ip-barra', 'cfg-printer-nom-barra', 'cfg-cliente-barra'] },
  tabla:   { nombre: 'Tabla de caracteres de la impresora', ids: ['cfg-tabla-caracteres'] },
  descmax: { nombre: 'Descuento máximo para mozos', ids: ['cfg-desc-max-mesero'] },
};
Pages.config._valorGrupo = function(g) {
  return Pages.config._GRUPOS[g].ids.map(id => {
    const el = document.getElementById(id);
    return !el ? '' : el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value;
  }).join('\u0001');
};
Pages.config._valores = function() {
  const v = {};
  for (const g in Pages.config._GRUPOS) v[g] = Pages.config._valorGrupo(g);
  return v;
};
Pages.config._guardado = function(g) {
  if (Pages.config._base) Pages.config._base[g] = Pages.config._valorGrupo(g);
};
/* Nombres de los grupos con cambios sin guardar ([] si no hay o no está la página). */
Pages.config._pendientes = function() {
  const base = Pages.config._base;
  if (!base || !document.getElementById('cfg-nombre')) return [];
  return Object.keys(Pages.config._GRUPOS)
    .filter(g => base[g] !== undefined && Pages.config._valorGrupo(g) !== base[g])
    .map(g => Pages.config._GRUPOS[g].nombre);
};
/* Ejecuta accion() si no hay cambios pendientes o si eligen descartarlos; si eligen
   seguir editando no pasa nada (la página y lo escrito quedan como estaban). */
Pages.config._salir = function(accion) {
  const p = Pages.config._pendientes();
  if (!p.length) return accion();
  const esc = UI.fmt.esc;
  UI.descartar(accion,
    `Hay cambios sin guardar en <b>${p.map(esc).join('</b>, <b>')}</b>. Si seguís, se pierden.`);
};
Pages.config._recargar = function() { Pages.config._salir(() => Pages.config()); };
/* Importar vuelve a dibujar la página: se pregunta antes de elegir el archivo. */
Pages.config._elegirExcel = function() {
  Pages.config._salir(() => document.getElementById('import-excel')?.click());
};
