# Sistema Comedor-Bar

Sistema de gestión para comedor y bar. Funciona 100% local, sin internet.

## Requisitos
- Python 3.10 o superior
- Windows 10/11 (o Linux/Mac)

## Inicio rápido (Windows)
Doble clic en **INICIAR.bat**

## Inicio manual
```bash
pip install flask flask-cors
python app.py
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
└── INICIAR.bat               ← Inicio con doble clic (Windows)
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
