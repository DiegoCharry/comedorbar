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
├── backups/                  ← Backups automáticos al cerrar caja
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

## Impresión
El sistema genera el ticket y la comanda como HTML optimizado para impresora térmica 80mm.
Al cobrar se abre automáticamente la ventana de impresión del ticket.
Al enviar a cocina se abre la comanda de cocina.
