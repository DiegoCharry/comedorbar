/* log.js — Panel de actividad reciente */

const ActivityLog = (() => {
  const STORAGE_KEY = 'cb_log_visible';
  let _timer = null;
  let _lastId = 0;

  function isVisible() {
    return localStorage.getItem(STORAGE_KEY) === '1';
  }

  function setVisible(on) {
    if (on && !permitido()) return;
    localStorage.setItem(STORAGE_KEY, on ? '1' : '0');
    const panel = document.getElementById('activity-log');
    const check = document.getElementById('log-toggle');
    if (!panel) return;
    panel.classList.toggle('hidden', !on);
    if (check) check.checked = on;
    if (on) {
      fetch_and_render();
      if (!_timer) _timer = setInterval(fetch_and_render, 8000);
    } else {
      clearInterval(_timer);
      _timer = null;
    }
  }

  // Solo caja, admin y owner ven el log (el servidor da 403 al resto).
  function permitido() {
    const u = (typeof App !== 'undefined' && App.user) ? App.user() : null;
    return !!u && ['caja', 'admin', 'owner'].includes(u.rol);
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  // El color va en un atributo style: solo #hex, si no el de siempre
  function colorSeguro(c) { return /^#[0-9a-fA-F]{3,8}$/.test(String(c || '')) ? c : '#e67e22'; }

  function init() {
    const toggle = document.getElementById('log-toggle');
    const label  = toggle && toggle.closest ? toggle.closest('label') : null;
    if (!permitido()) {                      // mozo: sin toggle, sin panel, sin poll
      if (label) label.style.display = 'none';
      clearInterval(_timer); _timer = null;
      const panel = document.getElementById('activity-log');
      if (panel) panel.classList.add('hidden');
      return;
    }
    if (label) label.style.display = '';
    if (isVisible()) setVisible(true);
    // El checkbox se sincroniza en setVisible; si está oculto no arrancamos el poll
  }

  async function fetch_and_render() {
    try {
      const rows = await API.get('/api/log?limit=7');
      render(rows);
      if (rows.length) _lastId = rows[0].id;
      const ts = document.getElementById('log-ts');
      if (ts) ts.textContent = new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch (_) {}
  }

  function render(rows) {
    const el = document.getElementById('log-entries');
    if (!el) return;
    if (!rows.length) {
      el.innerHTML = '<div class="log-empty">Sin actividad registrada</div>';
      return;
    }
    el.innerHTML = rows.map(r => {
      // Todo el texto se escapa: nombres de clientes, motivos, etc. los escribe la gente
      const hora  = esc(r.created_at ? String(r.created_at).slice(11, 16) : '');
      const ini   = esc((r.usuario_nombre || '?')[0].toUpperCase());
      const color = colorSeguro(r.usuario_color);
      const det   = r.detalle ? `<span class="log-det"> — ${esc(r.detalle)}</span>` : '';
      return `<div class="log-row">
        <span class="log-hora">${hora}</span>
        <span class="log-avatar" style="background:${UI.fmt.esc(color)}">${ini}</span>
        <span class="log-user" style="color:${color}">${esc(r.usuario_nombre)}</span>
        <span class="log-accion">${esc(r.accion)}${det}</span>
      </div>`;
    }).join('');
  }

  return { init, setVisible, isVisible, refresh: fetch_and_render };
})();
