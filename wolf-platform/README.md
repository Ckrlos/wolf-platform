# Plataforma WOLF — Prototipo de Auditoría de Fibra Óptica

Prototipo funcional que implementa la solución tecnológica propuesta en el informe
*"Diagnóstico y Optimización del Sistema de Fibra Óptica para Wolf-Industries"*
(Proyecto Integrado TCP408, Unidad 2 — Abraham Aguilar).

## Cómo ejecutarlo

No requiere instalación ni servidor. Dos opciones:

1. **Directo**: doble clic en `index.html` (se abre en el navegador).
2. **Recomendado** (para que `localStorage` persista de forma confiable en todos
   los navegadores): servir la carpeta con un servidor local:
   ```bash
   cd wolf-platform
   python3 -m http.server 8080
   ```
   y abrir `http://localhost:8080` en el navegador.

Los datos se guardan automáticamente en el navegador (`localStorage`). Si los
borras (modo incógnito, "borrar datos de navegación"), la app vuelve a cargar
el caso base del informe (enlace `LNK-WOLF-01-SGO`).

## Qué implementa

Los 6 módulos de la Plataforma WOLF descritos en la Sección 4.1 del informe,
cada uno como una pestaña con lógica real (no datos fijos de pantalla):

| Módulo | Qué hace en el prototipo |
|---|---|
| **1. Inventario** | Alta/edición/eliminación de enlaces (longitud, tipo de fibra, sensibilidad Rx, margen base, conectores). |
| **2. Adquisición** | Registro de mediciones Tx/Rx (DOM), eventos OTDR (atenuación, reflectancia). Incluye botones para cargar los 4 escenarios documentados (T1–T4). |
| **3. Cálculo Óptico** | Calcula en vivo: atenuación nominal (ITU-T G.652.D), atenuación real, presupuesto óptico, margen y % de margen consumido, y verifica cumplimiento normativo (REQ-03). |
| **4. Rendimiento** | Registro de throughput, utilización, latencia y errores CRC, con gráfico de barras por estado (OK / saturación / CRC). |
| **5. Análisis** | Motor de reglas (*Link & Logic*) que correlaciona el estado físico con el lógico y clasifica la causa raíz (física vs. lógica vs. nominal), con botón para **re-ejecutar la validación contra los 4 casos T1–T4** del informe. |
| **6. Reporte** | Genera un informe de texto (resumen, diagnóstico, recomendación), imprimible/exportable a PDF y con historial. |

El **Dashboard** inicial es la vista unificada (REQ-01): margen óptico, atenuación,
errores CRC y antigüedad del dato (`< 5 min` = verde) por cada enlace.

## Motor de reglas (Módulo de Análisis)

La clasificación de causa raíz sigue este orden de prioridad:

1. Reflectancia fuera de norma → **física** (macrocurvatura/daño en conector).
2. Atenuación adicional por evento OTDR ≥ 1.0 dB → **física** (suciedad en conector).
3. Utilización ≥ 85% sin errores CRC → **lógica** (saturación por tráfico burst).
4. Errores CRC > 0 sin evento físico → **lógica** (capa de transporte).
5. Si nada de lo anterior aplica → **nominal**.

Además, si el margen óptico consumido respecto al margen base supera el **50%**,
se genera una alerta preventiva independiente (REQ-04).

Estos umbrales (`UMBRAL_ATEN_SUCIEDAD_DB`, `UMBRAL_UTILIZACION_SATURACION_PCT`,
`UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT`, `TOLERANCIA_INSTALACION_DB`) están al inicio
de `app.js` y pueden ajustarse si el profesor/cliente pide otros valores.

## Validación contra el informe

En la pestaña **5. Análisis → "Ejecutar validación"** se recalculan en vivo los
4 casos T1–T4 de la Sección 4.3 y se comparan con el resultado documentado en el
informe, para demostrar que el motor de software reproduce lo reportado.

## Archivos

- `index.html` — estructura y estilos (tema claro/oscuro automático + manual).
- `app.js` — todo el estado, el motor de cálculo/reglas y el renderizado.
- Sin dependencias externas ni build step.
