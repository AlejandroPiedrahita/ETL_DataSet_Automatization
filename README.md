# Smart Excel ETL & Data Quality Dashboard

Pipeline ETL full-stack para carga, perfilado estadístico, detección de anomalías (nulos, formatos, duplicados y **Outliers por IQR**), limpieza automatizada y resumen ejecutivo con IA, persistiendo el historial de ejecuciones en **Neon PostgreSQL** y desplegado en **Vercel**.

**Autor:** Luis Alejandro Piedrahita Gómez — Software Engineer Full-Stack  
**Demo en producción:** https://smart-excel-etl.vercel.app

---

## Arquitectura

```text
+---------------------------+       HTTPS /api/*        +----------------------------------+
|   Frontend (Angular)      | ------------------------> |  Vercel Serverless Functions (TS)|
|   - Carga .xlsx / .csv    |                           |  - POST /api/etl/upload          |
|   - Gráficas SVG & KPIs   |                           |  - GET  /api/etl/jobs            |
|   - Mapa de Calor         |                           |  - GET  /api/etl/jobs/:id        |
|   - Limpieza & Export     |                           |  - GET  /api/health              |
+---------------------------+                           +----------------+-----------------+
                                                                         |
                                                                         v
                                                        +----------------------------------+
                                                        |   Neon PostgreSQL (Serverless)   |
                                                        |   - etl_jobs                     |
                                                        |   - etl_rows                     |
                                                        |   - etl_anomalies                |
                                                        +----------------------------------+
```

---

## Stack Tecnológico

- **Frontend:** Angular (Standalone Components + Signals), TypeScript, SheetJS (`xlsx`), SVG Charts.
- **Backend:** Vercel Serverless Functions (`@vercel/node`, TypeScript).
- **Base de Datos:** Neon PostgreSQL (`@neondatabase/serverless`) con esquema relacional e índices.
- **IA:** Gemini API (`gemini-2.5-flash`) con fallback determinístico automático si no hay `GEMINI_API_KEY`.

---

## Funcionalidades Principales

1. **Pipeline ETL Paso a Paso (5 etapas):**
   - `1. Extract` → Lectura de archivos `.xlsx`, `.xls` y `.csv` en el navegador.
   - `2. Profile & Normalize` → Perfilado estadístico por columna (tipo, nulos, únicos, min, max, media) y detección de **PII** (`email`, `telefono`, `cedula`, `direccion`).
   - `3. Validate` → Validación de nulos, emails, montos numéricos, duplicados y **Outliers por IQR** (`Q1 - 1.5×IQR`, `Q3 + 1.5×IQR`).
   - `4. AI Summary` → Resumen ejecutivo de anomalías.
   - `5. Load (Neon DB)` → Persistencia de lotes, filas y anomalías en PostgreSQL.
2. **Visualizaciones y Diagnóstico:**
   - **Veredicto Final de Usabilidad:** *Usable para Producción*, *Usable con Limpieza Previa* o *No Usable*.
   - **Gráficas:** Distribución de Calidad (Donut), Anomalías por Tipo y Tendencia histórica de *Quality Score*.
   - **Mapa de Calor por Columna:** Puntos críticos de incidencias (`high`, `medium`, `low`).
3. **Limpieza Automatizada y Exportación (`.xlsx`):**
   - Elimina filas sin clave única (`id`, `cedula`, `dni`, `nit`, `rut`, `factura`, `sku`, etc.).
   - Elimina duplicados exactos o por clave única (`keep='first'`).
   - Imputa nulos numéricos con la **mediana** y textos no críticos con `"Sin Datos"`.
   - Aplica **capping** a outliers por IQR y normaliza nombres en *Title Case*.
4. **Datasets de Prueba Integrados:** Dropdown con 4 escenarios de 100 filas cada uno.

---

## Estructura del Repositorio

```text
01-smart-excel-etl/
├── api/
│   ├── _lib/
│   │   ├── ai.ts            # Resumen ejecutivo con Gemini / fallback
│   │   ├── db.ts            # Cliente Neon (@neondatabase/serverless)
│   │   └── validator.ts     # Motor de reglas ETL, IQR y perfilado
│   ├── etl/
│   │   ├── jobs/
│   │   │   └── [id].ts      # GET /api/etl/jobs/:id
│   │   ├── jobs.ts          # GET /api/etl/jobs
│   │   └── upload.ts        # POST /api/etl/upload
│   ├── health.ts            # GET /api/health
│   └── tsconfig.json        # Configuración CommonJS para Vercel Functions
├── db/
│   └── schema.sql           # Esquema SQL para Neon PostgreSQL
├── src/
│   └── app/
│       ├── core/            # Modelos TypeScript y EtlService (xlsx + HTTP)
│       └── app.*            # Dashboard Angular
├── vercel.json              # Rewrites SPA + rutas /api/*
└── .env.example             # Variables de entorno requeridas
```

---

## Configuración y Despliegue

### 1. Base de Datos (Neon)
Ejecuta el contenido de `db/schema.sql` en el SQL Editor de tu proyecto en Neon para crear las tablas `etl_jobs`, `etl_rows` y `etl_anomalies`.

### 2. Variables de Entorno
```env
DATABASE_URL=postgresql://user:password@host/neondb?sslmode=require
GEMINI_API_KEY= # Opcional
```

### 3. Desarrollo Local y Producción
```bash
npm install
npm run build        # Compila la aplicación Angular
npx vercel --prod    # Despliega frontend + /api/* en Vercel
```
