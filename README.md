# Plataforma WOLF — Auditoría de Fibra Óptica

Software derivado del informe técnico *"Diagnóstico y Optimización del Sistema
de Fibra Óptica para Wolf-Industries"* (Proyecto Integrado TCP408, Unidad 2).

Junta en un solo lugar las mediciones ópticas (potencia Tx/Rx, eventos OTDR)
y de red (throughput, utilización, errores CRC) de un enlace de fibra óptica,
y usa un motor de reglas para diagnosticar automáticamente si una falla es
**física** (cable sucio/doblado) o **lógica** (saturación de red/configuración),
con alertas y reportes técnicos.

Este repo tiene **dos versiones independientes**:

## 1. [`wolf-platform/`](./wolf-platform) — Prototipo

Todo en el navegador (HTML + JS vanilla, datos en `localStorage`). Sin
instalación, sin backend. Pensado para demostrar la lógica del informe
rápido, en una sola pestaña.

```bash
cd wolf-platform
docker compose up -d --build
# abrir http://localhost:8080
```

## 2. [`wolf-platform-pro/`](./wolf-platform-pro) — Versión funcional

Backend real: PostgreSQL + API (Node/Express) + frontend, con login y 3
roles (admin/técnico/viewer), alertas registradas en base de datos, y
reportes exportables a PDF real. Credenciales y secretos configurables por
`.env` (ver `wolf-platform-pro/.env.example`) — nunca se commitean.

```bash
cd wolf-platform-pro
cp .env.example .env   # opcional, ver el README de esa carpeta
docker compose up -d --build
# abrir http://localhost:8081
```

Cada carpeta tiene su propio `README.md` con el detalle completo (qué
implementa cada módulo, cómo correr los tests, variables de entorno, etc.).

## Motor de diagnóstico (ambas versiones)

Las dos comparten la misma lógica de cálculo y las mismas reglas de
correlación física/lógica, validadas contra los 4 casos documentados en el
informe (T1–T4, Sección 4.3):

1. Reflectancia fuera de norma → física (macrocurvatura).
2. Atenuación adicional por evento OTDR ≥ 1 dB → física (suciedad en conector).
3. Utilización ≥ 85% sin errores CRC → lógica (saturación por tráfico burst).
4. Errores CRC sin evento físico → lógica (capa de transporte).
5. Nada de lo anterior → nominal.

Más un umbral de alerta preventiva (REQ-04): margen óptico consumido ≥ 50%
respecto a la línea base de instalación del enlace.
