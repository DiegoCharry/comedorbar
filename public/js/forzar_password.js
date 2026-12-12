/* forzar_password.js — cambio obligatorio de contraseña por defecto
 *
 * Se abre cuando el login devuelve must_change_password, o cuando api.js
 * recibe un 403 con ese flag (p. ej. al recargar con un token guardado).
 * El modal no se puede cerrar: solo cambiando la contraseña o cerrando sesión.
 */
const ForzarPassword = (() => {
  let _pendiente = null;   // promesa en curso: evita abrir el modal dos veces

  // Devuelve una promesa que resuelve true al cambiar la contraseña,
  // o false si el usuario elige cerrar sesión.
  function pedir() {
    if (_pendiente) return _pendiente;
    _pendiente = new Promise(resolve => {
      let ov = UI.modal({
        title: 'Cambiar contraseña',
        size: 'modal-sm',
        body: `
          <p class="text-muted mb-16">Estás usando una contraseña por defecto. Por seguridad, tenés que cambiarla antes de continuar.</p>
          <div class="form-group">
            <label>Contraseña actual</label>
            <input class="form-control" id="fp-actual" type="password" autocomplete="current-password">
          </div>
          <div class="form-group">
            <label>Nueva contraseña</label>
            <input class="form-control" id="fp-nueva" type="password" autocomplete="new-password" placeholder="Mínimo 6 caracteres">
          </div>
          <div class="form-group">
            <label>Confirmar nueva contraseña</label>
            <input class="form-control" id="fp-confirmar" type="password" autocomplete="new-password">
          </div>
          <div id="fp-error" class="text-red text-sm mb-8" style="display:none"></div>`,
        footer: `<button class="btn btn-ghost" id="fp-salir">Cerrar sesión</button>
                 <button class="btn btn-primary" id="fp-guardar">Guardar</button>`
      });

      // Modal obligatorio: sin botón de cerrar, sin cierre por click afuera
      // (clonar descarta el listener que agrega UI.modal) y fuera de
      // UI._modals para que ningún closeAllModals() lo cierre.
      ov.querySelector('.modal-close')?.remove();
      const clon = ov.cloneNode(true);
      ov.replaceWith(clon);
      UI._modals = UI._modals.filter(m => m !== ov);
      ov = clon;

      const $ = sel => ov.querySelector(sel);
      const errEl = $('#fp-error');
      const terminar = ok => { ov.remove(); _pendiente = null; resolve(ok); };

      async function guardar() {
        const actual    = $('#fp-actual').value;
        const nueva     = $('#fp-nueva').value;
        const confirmar = $('#fp-confirmar').value;
        errEl.style.display = 'none';
        if (nueva !== confirmar) {
          errEl.textContent = 'La confirmación no coincide con la nueva contraseña';
          errEl.style.display = 'block';
          return;
        }
        const btn = $('#fp-guardar');
        btn.disabled = true;
        try {
          const r = await API.post('/api/auth/cambiar-password', { actual, nueva, repetir: confirmar });
          if (r && r.token) API.setToken(r.token);   // las sesiones anteriores se cerraron
          UI.toast('Contraseña actualizada');
          terminar(true);
        } catch (e) {
          errEl.textContent = e.message;
          errEl.style.display = 'block';
          btn.disabled = false;
        }
      }

      $('#fp-guardar').onclick = guardar;
      ov.querySelectorAll('input').forEach(i =>
        i.addEventListener('keydown', e => { if (e.key === 'Enter') guardar(); }));
      $('#fp-salir').onclick = () => { terminar(false); App?.logout?.(); };
      $('#fp-actual').focus();
    });
    return _pendiente;
  }

  return { pedir };
})();
