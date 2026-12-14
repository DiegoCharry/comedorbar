# Sistema Comedor-Bar

Sistema de gestión para comedor y bar. Funciona 100% local, sin internet.

## Requisitos
- Windows 10/11
- Conexión a internet **solo durante la instalación**
- Python 3.10 o superior: **no hace falta instalarlo a mano**, `INSTALAR.bat` lo
  descarga e instala solo (para el usuario actual, sin permisos de Administrador)
  si no lo encuentra.

## Instalación en una PC nueva
1. En GitHub, abrí el **último Release** y descargá **Source code (zip)**.
2. Antes de extraer: clic derecho sobre el ZIP > **Propiedades** > marcá
   **Desbloquear** > **Aceptar**. (Si no, Windows puede bloquear los scripts.)
3. Extraé el ZIP y dejá la carpeta del sistema en **`C:\comedorbar`**, de modo que
   exista `C:\comedorbar\INSTALAR.bat`. El ZIP trae una carpeta con la versión en el
   nombre (por ejemplo `comedorbar-1.0.3`): renombrala a `comedorbar`.
   **No** la pongas en el Escritorio, en Documentos ni dentro de OneDrive
   (la sincronización bloquea la base de datos y los backups).
4. Doble clic en **`INSTALAR.bat`**. Instala Python si falta, crea el entorno,
   instala las dependencias, crea el acceso directo **"Comedor & Bar"** en el
   Escritorio e inicia el sistema en el navegador.
5. Entrá con un usuario por defecto (ver tabla abajo). El sistema obliga a
   **cambiar la contraseña** en el primer ingreso: cambiá las de `admin`, `caja` y `mozo`.
6. Opcional: para usarlo desde celulares o tablets en la misma red, ejecutá una vez
   **`Habilitar acceso desde celulares.bat`** (pide permiso de Administrador para
   abrir el puerto 3000 en el firewall).

## Inicio rápido (Windows)
Doble clic en el acceso directo **"Comedor & Bar"** del Escritorio, o en
**INICIAR.bat** (si el sistema no está instalado, ofrece ejecutar `INSTALAR.bat`).

## Inicio manual
```bash
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python app.py
```
Luego abrir http://localhost:3000

## Usuarios por defecto
| Usuario | Contraseña | Rol           |
|---------|-----------|---------------|
| admin   | admin123  | Administrador |
| caja    | caja123   | Cajero        |
| mozo    | mozo123   | Mesero        |

> **Importante:** estas contraseñas son públicas y deben cambiarse obligatoriamente
> en el primer ingreso. Hasta que se cambien, el sistema solo muestra la pantalla
> de cambio de contraseña.

### Cómo se guardan las contraseñas
Desde la versión 1.0.16 cada contraseña se guarda como `scrypt$N$r$p$sal$hash`
(scrypt con N=16384, r=8, p=1 y una sal al azar por contraseña), después de pasarla por
HMAC-SHA256 con la clave de la instalación (`instance\secret.key`). Sin ese archivo, las
contraseñas de la base no sirven: no copiar `secret.key` entre instalaciones y no perderlo.

Las contraseñas de versiones anteriores (formato viejo) se siguen aceptando: cada usuario
queda pasado al formato nuevo la primera vez que entra, sin que tenga que hacer nada.

> **Volver a una versión anterior (1.0.15 o menos)** desde la 1.0.16 o posterior: esas
> versiones no entienden el formato nuevo. Toda cuenta que ya haya entrado con la versión
> nueva no va a poder entrar con la vieja hasta restablecer su contraseña por consola,
> una por una: en una consola abierta como administrador, en la carpeta del sistema,
> `.venv\Scripts\python.exe app.py --restablecer-password` (con el código viejo ya puesto).
> Las cuentas que nunca entraron con la versión nueva siguen funcionando igual.

## Estructura de carpetas
```
comedorbar/
├── app.py                    ← Servidor principal (Flask)
├── db/
│   ├── schema.sql            ← Estructura de la base de datos
│   └── comedorbar.db         ← Base de datos SQLite (se crea sola)
├── public/
│   ├── index.html            ← Interfaz web
│   ├── css/app.css
│   ├── js/
│   └── img/
│       ├── logos/            ← Logo del local (se sube desde Configuración)
│       └── productos/        ← Fotos de productos (se suben desde Productos)
├── backups/
│   └── db/                   ← Respaldos automáticos de la base (al iniciar, al cerrar caja,
│                               antes de actualizar y manuales). Se guardan: de los últimos
│                               14 días, el último de cada día y el último cierre de cada día;
│                               de los últimos 6 meses, el último de cada mes; y los últimos
│                               5 previos a una actualización. Ver "Respaldos de la base".
├── requirements.txt
├── INSTALAR.bat              ← Instalación en una PC nueva (una sola vez)
├── INICIAR.bat               ← Inicio con doble clic (Windows)
└── Habilitar acceso desde celulares.bat  ← Regla de firewall (opcional, una vez)
```

## Funciones principales
- **Mesas**: vista por zonas, estados en tiempo real
- **Pedidos**: toma de pedidos con fotos de productos
- **Cocina**: envío de comanda a impresora
- **Cobro**: efectivo, tarjeta, transferencia, mixto
- **Ticket**: preformateado para impresora térmica 80mm
- **Caja**: resumen del día y cierre con backup automático
- **Gastos**: registro de gastos del día
- **Reservas**: agenda con asignación de mesa
- **Productos**: CRUD con fotos y categorías
- **Configuración**: datos del local, logo, usuarios

## Respaldos de la base
El sistema copia la base `db\comedorbar.db` a `backups\db\` usando la API de respaldo
de SQLite (no una copia del archivo, que en modo WAL puede salir incompleta) y verifica
cada copia con `PRAGMA integrity_check`:
- al iniciar el servidor (si el último respaldo tiene más de 1 hora),
- al cerrar la caja,
- antes de aplicar una actualización,
- con el botón **Hacer respaldo ahora** (Configuración → Respaldos, solo administrador).

Los archivos se llaman `comedorbar_AAAA-MM-DD_HHMMSS_<motivo>.db`. Una copia que no pasó
la verificación queda como `.corrupto` y **no se debe usar**. El detalle de cada respaldo
está en `backup_log.txt`. Las copias están en la misma PC: no protegen contra la rotura o
el robo del equipo.

### Cómo restaurar un respaldo
Todo lo que se registró **después** del respaldo elegido se pierde.

1. **Cerrar el servidor.** Corre oculto: abrir el Administrador de tareas (Ctrl+Shift+Esc),
   pestaña **Detalles**, y finalizar `pythonw.exe` (o `python.exe`). Comprobar que
   http://localhost:3000 ya no abre.
2. *(Recomendado)* Guardar en otra carpeta una copia de la base actual `db\comedorbar.db`,
   por si hay que volver atrás.
3. Elegir el respaldo en `backups\db\` (un `.db`; nunca un `.tmp` ni un `.corrupto`).
4. Copiar el respaldo elegido sobre `db\comedorbar.db` (con ese nombre exacto,
   reemplazando el archivo existente).
5. Borrar `db\comedorbar.db-wal` y `db\comedorbar.db-shm` si existen. Son de la base
   anterior: si quedan, SQLite los vuelve a aplicar sobre el respaldo al abrirlo, sin
   avisar. Los cambios que se querían deshacer reaparecen, y la base puede quedar con
   datos mezclados o dañada.
6. Volver a iniciar con **INICIAR.bat** (o el acceso directo del Escritorio).

## Impresión
El sistema genera el ticket y la comanda como HTML optimizado para impresora térmica 80mm.
Al cobrar se abre automáticamente la ventana de impresión del ticket.
Al enviar a cocina se abre la comanda de cocina.
