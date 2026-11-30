# Plataforma WOLF — Versión Funcional (API + PostgreSQL)

Versión "de verdad" de la Plataforma WOLF del informe TCP408: misma lógica de
auditoría que el prototipo (`../wolf-platform/`), pero con backend real,
base de datos persistente, autenticación por rol, alertas automáticas
registradas y PDF real. El prototipo original **no se tocó** — esto vive aparte.

## Cómo levantarlo

```bash
cd wolf-platform-pro
cp .env.example .env     # opcional: edita credenciales/secretos antes de levantar
docker compose up -d --build
```

Si no creas el `.env`, el stack levanta igual con los valores por defecto
documentados en `.env.example` (son solo para la demo del curso).

Servicios:
- **web** (nginx): http://localhost:8081 — frontend + proxy a la API en `/api`.
- **api** (Node/Express): interno, puerto 3000 (expuesto solo dentro de la red Docker).
- **db** (PostgreSQL 16): interno, con volumen persistente `wolf-db-data`.

Para detener: `docker compose down` (agrega `-v` solo si quieres borrar también la base de datos).

## Usuarios (configurables por `.env`)

Se crean automáticamente la primera vez que arranca la API (`api/src/seed.js`),
leyendo las variables de `.env` — si no existe `.env`, usa estos valores por defecto:

| Email por defecto | Password por defecto | Rol | Puede |
|---|---|---|---|
| `admin@wolf.local` | `admin123` | admin | Todo, incluyendo eliminar enlaces |
| `tecnico@wolf.local` | `tecnico123` | tecnico | Registrar mediciones/rendimiento/reportes |
| `viewer@wolf.local` | `viewer123` | viewer | Solo lectura (dashboard, reportes, alertas) |

Para cambiarlos: edita `ADMIN_EMAIL`/`ADMIN_PASSWORD` (y los de `TECNICO_*`/`VIEWER_*`)
en tu `.env` **antes** del primer `docker compose up` — el seed solo corre una vez,
cuando la tabla `usuarios` está vacía. Si ya levantaste el stack y quieres que
tome credenciales nuevas, borra también el volumen de datos:

```bash
docker compose down -v   # ⚠ borra también los enlaces/mediciones guardados
docker compose up -d --build
```

**El `.env` nunca se sube al repositorio** (está en `.gitignore`) — solo
`.env.example`, que no tiene secretos reales.

## Qué es "funcional" aquí que no estaba en el prototipo

| Capacidad | Prototipo (`wolf-platform/`) | Versión funcional (acá) |
|---|---|---|
| Almacenamiento | `localStorage` del navegador | PostgreSQL, compartido entre usuarios |
| Usuarios | Ninguno | Login + 3 roles (admin/técnico/viewer) |
| Motor de cálculo/reglas | En el navegador | En el servidor (`api/src/engine.js`), con **tests automatizados** (Jest) |
| Alertas | Solo visuales en pantalla | Registradas en BD (`/api/alertas`) + webhook opcional (Slack-compatible) |
| Reportes | Texto + `window.print()` | Texto + **PDF real** descargable (`pdfkit`) |
| Cumplimiento normativo (REQ-03) | Comparaba contra fibra teórica (poco realista) | Compara contra **línea base de instalación** (drift), fijada por la primera medición del enlace |

## Variables de entorno (ver `.env.example`)

- `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB`: credenciales de la base de datos.
- `JWT_SECRET`: firma de los tokens de sesión — cambia esto por algo aleatorio antes de cualquier uso real.
- `ALERT_WEBHOOK_URL`: si se define (ej. un webhook de Slack), cada alerta se
  reenvía ahí además de quedar en la BD. Sin esta variable, las alertas solo
  quedan registradas y visibles en la pestaña "Alertas" — no se pierde nada.
- `ADMIN_*` / `TECNICO_*` / `VIEWER_*` (`_NOMBRE`, `_EMAIL`, `_PASSWORD`): datos
  de los 3 usuarios que se siembran al primer arranque.

## Correr los tests del motor

```bash
cd api
npm install
npm test
```

12 tests cubren el cálculo óptico y la clasificación de causa raíz, incluidos
los 4 casos documentados (T1–T4) del informe.

## Qué NO incluye (fuera de alcance deliberado)

- Ingesta automática por SNMP/SFP+ DOM real (el informe lo menciona como meta;
  acá las mediciones se ingresan manualmente o vía API, no hay integración con
  switches/OTDR físicos — requeriría acceso a ese hardware).
- Gestión de usuarios desde la UI (los 3 usuarios se siembran por script).
- Exportación a Excel/CSV (solo PDF y JSON vía API).

## Estructura

```
wolf-platform-pro/
├── docker-compose.yml
├── db/init.sql              # esquema + datos base del informe
├── api/                     # Node/Express + PostgreSQL
│   └── src/
│       ├── engine.js        # cálculo óptico + motor de reglas (puro, testeado)
│       ├── engine.test.js
│       ├── auth.js / seed.js / alerts.js / pdf.js
│       └── routes/*.js
└── web/                     # nginx + frontend estático (fetch a /api)
    ├── nginx.conf
    └── public/{index.html, app.js}
```
