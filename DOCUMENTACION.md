# Documentación de Listraductor

Diccionario web local de **inglés → definiciones en inglés + traducción al español**. Funciona sin conexión una vez construida la base de datos y está pensado como motor de referencia para **LisTranslator**.

---

## Índice

1. [Qué es](#1-qué-es)
2. [Requisitos para ejecución local](#2-requisitos-para-ejecución-local)
3. [Instalación y arranque](#3-instalación-y-arranque)
4. [Guía de uso](#4-guía-de-uso)
5. [Arquitectura](#5-arquitectura)
6. [Datos y base de datos](#6-datos-y-base-de-datos)
7. [Capa de consultas](#7-capa-de-consultas)
8. [API HTTP](#8-api-http)
9. [Desarrollo y pruebas](#9-desarrollo-y-pruebas)
10. [Integración con LisTranslator](#10-integración-con-listranslator)
11. [Copyright, créditos y licencia](#11-copyright-créditos-y-licencia)
12. [Solución de problemas](#12-solución-de-problemas)

---

## 1. Qué es

Listraductor busca **palabras en inglés** y muestra:

- Definiciones (glosas), etiquetas de uso y ejemplos: **en inglés**.
- Pronunciación IPA (UK/US) y botón de audio (se descarga de Wikimedia bajo demanda): **en inglés**.
- Formas flexivas (*running*, *dictionaries*…): **en inglés**.
- La **traducción al español** de la palabra/acepción: lo único en español del contenido.

La interfaz está íntegramente en inglés. No se buscan palabras en español ni se muestran definiciones en español. Las traducciones proceden de las tablas de traducciones de Wiktionary: el vocabulario común suele tenerlas, pero alguna entrada rara puede no tener ninguna (en ese caso la tarjeta lo indica).

| Aspecto | Valor |
|---|---|
| Nombre | Listraductor |
| Ubicación | carpeta `listraductor/` del proyecto |
| Tipo | Aplicación web local (SSR) servida por Node.js |
| Stack | Node 24 + TypeScript, Astro 7 (`@astrojs/node`, modo standalone), Tailwind CSS v4, SQLite + FTS5 vía `node:sqlite` |
| Fuente de datos | Wiktionary (edición inglesa) mediante Wiktextract/Kaikki |
| Tamaño de la BD completa | ~814 MB · 1.497.309 entradas · 1.793.119 acepciones · 68.700 entradas con traducción al español |
| Licencia de los datos | CC BY-SA 4.0 |
| Favicon | Flor de lis dorada (`#E0B84C`) sobre azul marino (`#1D2A57`) |

---

## 2. Requisitos para ejecución local

### 2.1 Mínimos

| Requisito | Detalle |
|---|---|
| **Node.js 24 o superior** | Obligatorio. Listraductor ejecuta TypeScript directamente (sin compilador) y usa `node:sqlite` con FTS5, disponible en Node 24. **No** hacen falta Visual Studio Build Tools, Python, compilador C ni `sqlite3` instalado en el sistema. |
| **npm** | Incluido con Node.js (probado con npm 11.12). |
| **Sistema operativo** | Windows 10/11 (x64) o Linux (x64). |
| **Puerto libre** | `4321` por defecto (configurable con la variable `PORT`). |
| **Disco** | ~600 MB si ya se incluye `data/dict.db` (proyecto + `node_modules` ≈ 250 MB, BD ≈ 814 MB). |
| **RAM** | ~1 GB recomendado (la ingesta usa una caché SQLite de ~200 MB). |
| **Red** | Solo la primera vez: descarga de datos (~3,4 GB) si la BD no existe y `npm install`. El audio de pronunciación requiere internet cada vez que se pulsa; el resto funciona offline. |
| **Tiempo** | Primera vez desde cero: descarga 2–10 min + construcción de BD ~4 min + build ~15 s. Arranques posteriores: segundos. |

### 2.2 Requisitos según el escenario

| Escenario | Disco libre | Red | Tiempo aproximado |
|---|---|---|---|
| Proyecto ya con `data/dict.db` | ~600 MB | Solo para `npm install` y audio | ~30 s |
| Primera vez completo (sin BD ni JSONL) | ~5 GB | Sí (~3,4 GB de descarga) | 7–15 min |
| Primera vez en modo muestra (`--sample`) | ~1 GB | Sí (~120 MB de descarga) | 1–2 min |

> **Cómo comprobar Node:** `node -v` debe mostrar `v24.x` o superior. El proyecto fija la versión en `.nvmrc` (`24`) y en `package.json` → `"engines": { "node": ">=24" }`.

---

## 3. Instalación y arranque

### 3.1 Scripts todo-en-uno (recomendado)

Dos scripts equivalentes en la raíz del proyecto dejan **todo al día** (requisitos, dependencias, base de datos, build) y arrancan la app:

| Sistema | Comando |
|---|---|
| Windows (cmd o doble clic en Explorador) | `run.cmd` |
| Linux / macOS / Git Bash | `./run.sh` (dar permiso una vez: `chmod +x run.sh`) |

**Qué hace el script, en orden:**

1. Comprueba que `node` exista y sea **≥ 24**; si no, muestra cómo instalarlo y termina.
2. Ejecuta `npm install` para instalar/actualizar dependencias.
3. Comprueba `data/dict.db`:
   - Si existe, no hace nada (arranque rápido).
   - Si no existe y falta el JSONL, lo descarga (reanudable) y construye la BD.
   - Si no existe y ya hay JSONL en `data/raw/`, solo construye la BD.
4. Compila la app (`npm run build`).
5. Arranca el servidor de producción en `http://localhost:4321` (o `HOST`/`PORT` definidos).

**Opciones:**

| Flag | Efecto |
|---|---|
| *(ninguno)* | Flujo completo: dependencias + BD + build + servidor de producción. |
| `--sample` | No descarga los 3,4 GB: baja solo 120 MB a `data/raw/sample.jsonl` y crea una BD de ~1.500 entradas. Ideal para probar. |
| `--dev` | Arranca el servidor de desarrollo de Astro (recarga en caliente) en lugar de producción. |
| `--no-start` | Deja dependencias, BD y build listos, pero no arranca el servidor. |
| `--rebuild-db` | Borra y reconstruye `data/dict.db` aunque ya exista. |
| `-h`, `--help` | Muestra la ayuda. |

**Variables de entorno:**

| Variable | Por defecto | Uso |
|---|---|---|
| `HOST` | `127.0.0.1` | Dirección de escucha del servidor. Usa `0.0.0.0` para aceptar conexiones de otros equipos de la red local. |
| `PORT` | `4321` | Puerto HTTP (afecta a `run.cmd`/`run.sh`, `npm run dev` y `npm start`). |
| `LISTRADUCTOR_DB` | `data/dict.db` | Ruta a otra base de datos (por ejemplo `data/sample.db`). |

Ejemplos:

```powershell
# Windows: muestra rápida en el puerto 8080
set PORT=8080
run.cmd --sample

# Windows: dejar todo listo sin arrancar
run.cmd --no-start
```

```bash
# Linux: desarrollo con recarga en caliente
PORT=4321 ./run.sh --dev

# Linux: reconstruir la BD completa y arrancar
./run.sh --rebuild-db
```

### 3.2 Instalación manual paso a paso

```bash
cd ruta/a/listraductor          # la carpeta donde clonaste o copiaste el proyecto
npm install
npm run build:db                 # omite este paso si data/dict.db ya existe
npm run build
npm start                        # http://localhost:4321
```

Para desarrollo: `npm run dev` (Astro en `http://localhost:4321`).

---

## 4. Guía de uso

### 4.1 Buscar

- Escribe una palabra en inglés en el buscador y pulsa **Search** (o `Enter`).
- Mientras escribes (a partir de 2 caracteres) aparece un **autocompletado** con lemas que empiezan por ese texto. Navega con `↓`/`↑` y selecciona con `Enter` o clic.
- **In definitions** busca el texto dentro de las definiciones (búsqueda de texto completo) en lugar de buscar por lema.
- La consulta queda en la URL (`/?q=run`), por lo que se puede recargar, marcar o compartir.
- Atajos: `/` enfoca el buscador; `Esc` cierra las sugerencias.

### 4.2 Estados de la búsqueda

La cabecera del resultado indica siempre qué estrategia se usó:

| Estado | Cuándo aparece | Qué muestra |
|---|---|---|
| **Exacta** | El lema existe | Tarjeta(s) de la entrada, con pestañas si hay varias categorías gramaticales |
| **Forma flexiva** | La palabra es una forma de otro lema (*dictionaries* → *dictionary*) | Aviso «“x” is a form of “y”» y la entrada base |
| **Prefijo** | No hay coincidencia exacta ni como forma, pero hay lemas que empiezan así | «Words starting with “x”» y sugerencias enlazadas |
| **Texto completo** | Se pidió *In definitions* o las anteriores fallaron y alguna definición contiene el texto | Lista de entradas con el fragmento resaltado (`<mark>`) |
| **Aproximada** | Todo lo anterior falló y hay lemas parecidos | «No exact match… Did you mean…?» con sugerencias |
| **Sin resultados** | Nada de lo anterior dio resultado | Mensaje y enlace para consultar la palabra en Wiktionary |

> Nota: Wiktionary contiene muchas variantes y errores ortográficos como entradas propias (p. ej. *recieve* existe), por lo que algunas palabras que parecen mal escritas se resuelven como coincidencia exacta.

### 4.3 La tarjeta de entrada

- **Palabra** y etiqueta de categoría gramatical (`noun`, `verb`, `adjective`, `proper noun`, `phrase`…).
- **Pestañas** cuando la palabra tiene varias categorías (p. ej. *run*: noun, verb, verb, adjective); al cambiar de pestaña se muestra la entrada correspondiente.
- **Pronunciación:** transcripciones IPA con su acento (`UK`, `US`, `AU`, otros) y botones de audio cuando existen grabaciones.
- **Spanish:** traducción(es) al español de la palabra, separadas por comas.
- **Acepciones numeradas:** definición en inglés, etiquetas de uso (`informal`, `computing`…), traducciones al español asociadas a esa acepción si Wiktionary las vincula y hasta 3 ejemplos entre comillas.
- **Forms (N):** desplegable con las formas flexivas o alternativas y sus etiquetas.
- **View on Wiktionary ↗:** enlace a la página original.

### 4.4 Página inicial

- **Word of the moment:** palabra aleatoria (con traducción al español y categoría común) y enlace a su entrada completa.
- **How to use it:** recordatorio de atajos y modos.

### 4.5 Otros comportamientos

- Tema claro/oscuro según la preferencia del sistema.
- Diseño responsive (móvil y escritorio).
- El servidor escucha por defecto solo en `127.0.0.1` (uso local). El audio y los enlaces a Wiktionary abren recursos externos.

---

## 5. Arquitectura

### 5.1 Flujo general

```
 Kaikki JSONL (~3,4 GB)        scripts/build-db.ts              data/dict.db (SQLite + FTS5)
 ───────────────────────►  streaming, filtro lang=en  ───────►  entries · senses · examples · pronunciations
           │                solo traducciones es                 forms · translations · lemmas · entries_fts
           │                                                               ▲
           │                                                               │ node:sqlite (solo lectura)
           ▼                                                               │
   scripts/download.ts                                     src/lib/search.ts (normalización + cascada)
                                                                           ▲
                                       ┌───────────────────────────────────┴────────────────────────┐
                                       │                                                            │
                    src/pages/index.astro (SSR)                                  src/pages/api/*.ts (JSON)
                       + componentes Astro                                          search · suggest · random
                       + autocomplete.ts (cliente)
```

### 5.2 Estructura de carpetas

```
listraductor/
├─ astro.config.mjs          Astro + adapter Node standalone + plugin Tailwind; lee HOST y PORT
├─ package.json              scripts y dependencias (engines: node >=24)
├─ tsconfig.json
├─ .nvmrc                    versión de Node recomendada (24)
├─ run.cmd / run.sh          lanzadores todo-en-uno (Windows / Linux)
├─ LICENSE                   copyright del código y licencias de terceros
├─ README.md                 resumen en inglés
├─ DOCUMENTACION.md          este documento
├─ public/
│  └─ favicon.svg            flor de lis (favicon y logo)
├─ src/
│  ├─ pages/
│  │  ├─ index.astro         página única SSR; con ?q= renderiza el resultado
│  │  └─ api/
│  │     ├─ search.ts        GET /api/search
│  │     ├─ suggest.ts       GET /api/suggest
│  │     └─ random.ts        GET /api/random
│  ├─ components/
│  │  ├─ SearchBar.astro     formulario, input y lista de sugerencias
│  │  ├─ ResultCard.astro    avisos de estrategia + pestañas por categoría
│  │  ├─ EntryCard.astro     tarjeta de una entrada (IPA, audio, Spanish, acepciones, formas)
│  │  ├─ EmptyState.astro    prefijo / aproximada / sin resultados
│  │  └─ Attribution.astro   pie con atribución CC BY-SA
│  ├─ layouts/Base.astro     documento HTML base
│  ├─ lib/
│  │  ├─ types.ts            modelos TypeScript (Entry, Sense, SearchResult…)
│  │  ├─ normalize.ts        normalización y consultas FTS seguras
│  │  ├─ schema.ts           DDL de tablas e índices
│  │  ├─ ingest.ts           parseRecord, inserción por lotes, finalizeDb, buildDbFromRecords
│  │  ├─ db.ts               apertura en solo lectura, resolución de ruta, estado
│  │  └─ search.ts           cascada, ranking, carga de entradas, fuzzy, sugerencias, aleatoria
│  ├─ scripts/autocomplete.ts  cliente: autocompletado, pestañas, audio, atajos
│  └─ styles/global.css      @import "tailwindcss" + tema (navy/gold) y componentes
├─ scripts/
│  ├─ download.ts            descarga reanudable del JSONL fuente
│  └─ build-db.ts            CLI de ingesta (streaming, lotes, swap atómico)
├─ tests/
│  ├─ normalize.test.ts
│  ├─ search.test.ts
│  └─ fixtures/records.json  registros de ejemplo (run, receive, lead, dictionary…)
├─ data/                     ignorado por git
│  ├─ raw/                   kaikki-en.jsonl (3,4 GB) / sample.jsonl
│  ├─ dict.db                BD principal (~814 MB)
│  └─ sample.db              BD de muestra (opcional)
└─ dist/                     build de Astro (generado)
```

### 5.3 Decisiones de diseño

- **SSR con Astro:** las búsquedas por URL (`/?q=…`) se renderizan en servidor; el autocompletado y las pestañas son mejora progresiva en cliente. Los resultados funcionan sin JavaScript.
- **`node:sqlite`:** evita módulos nativos y compilación; la conexión se abre en modo solo lectura (`readOnly`, `query_only`), con caché de 128 MB y `mmap_size` de 512 MB.
- **Tabla `lemmas`:** una fila por lema normalizado distinto, para prefijos y fuzzy rápidos sin recorrer 1,5 M de entradas.
- **Dos bases de datos posibles:** `data/dict.db` (completa) o `data/sample.db` (muestra); se elige con `LISTRADUCTOR_DB`.

---

## 6. Datos y base de datos

### 6.1 Fuente

- **Primaria:** `https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl` (~3,43 GB, JSONL, un objeto por línea, ya parseado desde Wiktionary). Es el archivo que descarga `npm run download` por defecto.
- **Alternativa:** `raw-wiktextract-data.jsonl.gz` (~2,9 GB, todos los idiomas; se filtra en la ingesta). Se descarga con `node scripts/download.ts --raw` y `build-db.ts` lo detecta automáticamente.
- La fuente inglesa de Kaikki figura como *deprecada* por sus autores; el parser acepta ambas porque filtra por `lang_code === "en"`.

### 6.2 Transformación en la ingesta (`src/lib/ingest.ts`)

- Se conservan solo registros con `lang_code === "en"` y al menos una acepción con definición. (En la última construcción: 1.497.309 entradas conservadas, 1.852 descartadas.)
- **Categorías gramaticales** normalizadas: `adj`→`adjective`, `adv`→`adverb`, `intj`→`interjection`, `num`→`numeral`, `prep`→`preposition`, `pron`→`pronoun`, `det`→`determiner`, `conj`→`conjunction`, `name`→`proper noun`, `prep_phrase`→`prepositional phrase`, etc.
- **Acepciones:** definición = glosas unidas; etiquetas (`tags`); hasta 3 ejemplos por acepción, recortados a 400 caracteres.
- **Pronunciación:** IPA + acento deducido de las etiquetas (`US`, `UK`, `AU` u otra); URL de audio (`mp3_url`/`ogg_url`/…, priorizando MP3).
- **Formas:** hasta 40 por entrada, excluyendo la igual al lema.
- **Traducciones:** solo las de destino español (`code`/`lang_code` = `es` o `lang` = `Spanish`), hasta 120 por entrada; se guarda palabra, etiqueta de acepción (`sense`), número de acepción (`sense_no` cuando procede) y etiquetas gramaticales. Se leen de los dos sitios donde Kaikki las coloca:
  - `senses[].translations` (formato actual de la mayoría de las entradas, p. ej. *dog* → `perro`, *car* → `coche`, *eat* → `comer`): se asocian directamente a esa acepción mediante `sense_no`.
  - `translations` de nivel superior (formato heredado de algunas entradas, p. ej. *dictionary*): quedan con `sense_no = NULL` y su etiqueta `sense`; se asocian a la acepción cuya definición coincide con esa etiqueta.
- **Texto de búsqueda:** lema + todas las definiciones, para el índice FTS5.

### 6.3 Esquema SQLite

| Tabla | Columnas principales | Notas |
|---|---|---|
| `entries` | `id`, `lemma`, `lemma_norm`, `pos`, `source_url` | Índices por `lemma_norm` y `pos` |
| `senses` | `id`, `entry_id`, `sense_no`, `gloss`, `tags` (JSON) | Ordenadas por `sense_no` |
| `examples` | `id`, `sense_id`, `text` | En inglés |
| `pronunciations` | `id`, `entry_id`, `ipa`, `accent`, `audio_url` | Puede haber filas solo con audio |
| `forms` | `id`, `entry_id`, `form`, `form_norm`, `tags` | Índice por `form_norm` |
| `translations` | `id`, `entry_id`, `word`, `sense_label`, `sense_no`, `tags` | Solo español; `sense_no` enlaza con `senses.sense_no` cuando la traducción viene de la acepción |
| `lemmas` | `lemma_norm` (PK), `lemma` | `WITHOUT ROWID`; una fila por lema distinto |
| `entries_fts` | `lemma`, `glosses` | FTS5, `unicode61 remove_diacritics 2`; `rowid` = `entries.id` |

### 6.4 Construcción y actualización

```bash
npm run download                  # descarga reanudable (deja .part y continúa con Range)
npm run build:db                  # construcción completa (~4 min, swap atómico al terminar)
npm run build:db -- --sample 1500 # solo las primeras 1500 entradas válidas
node scripts/build-db.ts --input archivo.jsonl --output data/otra.db
```

- La ingesta escribe en `dict.db.tmp` con `journal_mode=OFF`, `synchronous=OFF` y transacciones de 2.000 entradas; al final crea índices, rellena `lemmas`, optimiza FTS5, ejecuta `VACUUM` y renombra sobre `dict.db`.
- **Actualizar datos:** volver a descargar (`npm run download -- --force`, o borrar `data/raw/kaikki-en.jsonl`) y ejecutar `npm run build:db` (o `run.cmd --rebuild-db` / `./run.sh --rebuild-db`).
- **Modo muestra:** `npm run db:sample` construye `data/sample.db` desde `data/raw/sample.jsonl` (si no existe: `node scripts/download.ts --limit-bytes 120000000 --out data/raw/sample.jsonl`).

### 6.5 Cifras de la última construcción

| Métrica | Valor |
|---|---|
| Archivo fuente | 3,43 GB (`data/raw/kaikki-en.jsonl`) |
| Entradas | 1.497.309 |
| Acepciones | 1.793.119 |
| Líneas leídas | 1.499.161 |
| Descartadas (no inglés o vacías) | 1.852 |
| Entradas con al menos una traducción al español | 68.700 |
| Lemas distintos con traducción al español | 62.549 |
| Filas de traducción | 147.127 (136.616 por acepción + 10.511 de nivel superior) |
| Acepciones con traducción al español | 80.512 |
| Tamaño de `data/dict.db` | 814 MB |
| Tiempo de construcción | ~4 min |

> Antes de leer `senses[].translations` solo 5.101 entradas tenían traducción al español; tras el cambio la cobertura pasó a 68.700 entradas (×13,5) y 62.549 lemas distintos.

---

## 7. Capa de consultas

Implementada en `src/lib/normalize.ts` y `src/lib/search.ts`.

### 7.1 Normalización (compartida por ingesta y consulta)

1. `NFKC`, unificación de apóstrofos tipográficos (`’`, `` ` ``, `´`…) a `'`.
2. Colapso de espacios, recorte, minúsculas.
3. Eliminación de puntuación inicial/final (se conservan guiones y apóstrofos internos: `mother-in-law`, `o'clock`).
4. Plegado de diacríticos (`café` → `cafe`).
5. Las consultas FTS se construyen token a token entre comillas dobles y unidas por AND implícito (`"reference work"` → `"reference" "work"`), de modo que cualquier signo se trata como texto literal.

### 7.2 Cascada de búsqueda (`search`)

| Orden | Estrategia (`strategy`) | Consulta | Se detiene si… |
|---|---|---|---|
| 1 | `exact` | `entries.lemma_norm = ?`; primero las entradas con al menos una traducción al español, luego por categoría (noun, proper noun, verb, adjective, adverb…) | Hay entradas |
| 2 | `form` | `forms.form_norm = ?` unido a `entries`, orden por longitud del lema | Hay formas |
| 3 | `prefix` | `lemmas.lemma_norm` en rango `[prefijo, prefijo + \uFFFF)`, orden por longitud y alfabético | Hay sugerencias (máx. 10) |
| 4 | `fulltext` | `entries_fts MATCH ?`, orden `bm25(entries_fts, 10.0, 1.0)` (lema pesa ×10) | Hay resultados |
| 5 | `fuzzy` | Candidatos del mismo primer carácter y longitud ±2; distancia de edición OSA ≤ 2 (≤ 1 si la palabra tiene ≤ 4 letras); presupuesto de 150 ms | Hay sugerencias (máx. 5) |
| 6 | `none` | — | — |

- `mode: "fulltext"` salta directamente al paso 4 (botón *In definitions*).
- `suggest(prefijo)` solo usa el paso 3 (sin texto completo ni fuzzy), pensado para el autocompletado.
- Los resultados de `fulltext` incluyen `snippetHtml` con la coincidencia resaltada entre `<mark>…</mark>` (texto escapado antes de insertar las marcas).

### 7.3 Carga de una entrada (`loadEntries`)

Para los ids encontrados se cargan en bloque sentencias, ejemplos, pronunciaciones, formas y traducciones. Cada traducción se adjunta a su acepción: si tiene `sense_no`, directamente a la acepción con ese número; si es de nivel superior (`sense_no` nulo), a la acepción cuya definición coincide con `sense_label` (comparación normalizada sin puntuación final). Todas se muestran además agregadas y sin duplicados en la línea «Spanish» de la cabecera. Si una entrada no tiene ninguna traducción al español en Wiktionary, la tarjeta muestra la nota «No Spanish translation in Wiktionary for this entry.».

### 7.4 Contrato y rendimiento observado (BD completa)

- Una búsqueda sin resultados es una respuesta válida (`strategy: "none"`), no un error.
- Entrada vacía o solo puntuación → `none`; entrada muy larga se procesa con normalidad (los tokens FTS van entrecomillados).
- Tiempos medidos en local (incluye carga completa de entradas): exactas ~80–200 ms, `fulltext` ~115–170 ms, fuzzy ~120 ms (`zzzz` ~7 ms), sugerencias ~1–10 ms, `/api/random` ~10–70 ms.
- `randomEntry` elige de forma uniforme una entrada al azar con traducción al español, de categoría común (noun/verb/adjective/adverb) y lema de 3 a 14 caracteres. La lista de candidatos se cachea en memoria por conexión abierta (se invalida al reabrir la BD); si no hay candidatos, recurre a cualquier entrada.
- `getDb()` comprueba ruta, fecha de modificación y tamaño del archivo de BD: si la BD se reconstruye o cambia mientras el servidor sigue en marcha, la conexión se cierra y se reabre automáticamente.
- La ingesta exige `lang_code === "en"`; los registros sin `lang_code` también se descartan.

---

## 8. API HTTP

Base local: `http://localhost:4321`. Todas las respuestas JSON usan `content-type: application/json; charset=utf-8` y `cache-control: no-store`.

### 8.1 `GET /` — página

| Parámetro | Valores | Descripción |
|---|---|---|
| `q` | texto | Palabra o texto a buscar. Sin `q` muestra la página inicial. |
| `mode` | `auto` (defecto) · `fulltext` | `fulltext` busca dentro de las definiciones. |

Devuelve HTML renderizado en servidor. Ejemplos: `/?q=run`, `/?q=dictionaries`, `/?q=beutiful`, `/?q=dictionary&mode=fulltext`.

### 8.2 `GET /api/search`

| Parámetro | Valores | Descripción |
|---|---|---|
| `q` | texto | Consulta (obligatoria para obtener resultados). |
| `mode` | `auto` · `fulltext` | Estrategia forzada o cascada normal. |
| `limit` | 1–50 (defecto 20) | Máximo de entradas o de resultados de texto completo. |

Respuesta (`SearchResult`):

```json
{
  "query": "run",
  "normalized": "run",
  "strategy": "exact",
  "entries": [
    {
      "id": 7657,
      "lemma": "run",
      "pos": "noun",
      "sourceUrl": "https://en.wiktionary.org/wiki/run",
      "pronunciations": [
        { "ipa": "/ɹʌn/", "accent": "US", "audioUrl": null },
        {
          "ipa": null,
          "accent": "US",
          "audioUrl": "https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a9/En-us-run.ogg/En-us-run.ogg.mp3"
        }
      ],
      "senses": [
        {
          "no": 1,
          "gloss": "Act or instance of running, of moving rapidly using the feet.",
          "tags": [],
          "examples": ["I just got back from my morning run."],
          "translations": []
        }
      ],
      "forms": [
        { "form": "runs", "tags": ["plural"] },
        { "form": "rin", "tags": ["alternative", "dialectal"] }
      ],
      "translations": ["carrera"]
    }
  ],
  "suggestions": [],
  "formOf": null,
  "total": 1,
  "truncated": true,
  "elapsedMs": 132.94
}
```

*(Ejemplo con `limit=1` y la lista de acepciones recortada; la respuesta real incluye todas las acepciones y entradas hasta el límite.)*

Campos:

| Campo | Tipo | Significado |
|---|---|---|
| `query` | string | Consulta original tal como llegó. |
| `normalized` | string | Consulta normalizada usada para buscar. |
| `strategy` | `exact` \| `form` \| `prefix` \| `fulltext` \| `fuzzy` \| `none` | Estrategia que produjo la respuesta. |
| `entries` | `Entry[]` | Entradas cargadas (vacío en `prefix`, `fuzzy`, `none`). |
| `suggestions` | string[] | Lemas sugeridos en `prefix` (hasta 10) o `fuzzy` (hasta 5). |
| `formOf` | string \| null | Lema base cuando `strategy` es `form`. |
| `total` | number | Número de entradas o sugerencias devueltas. |
| `truncated` | boolean | `true` si se alcanzó el límite. |
| `elapsedMs` | number | Tiempo interno de la consulta. |
| `entries[].matchedForm` | string (opcional) | Forma que originó la coincidencia en `strategy: "form"`. |
| `entries[].snippetHtml` | string (opcional) | Fragmento resaltado en `strategy: "fulltext"`. |
| `entries[].senses[].translations` | string[] | Traducciones al español ligadas a esa acepción. |

Ejemplos de consulta:

```bash
curl "http://localhost:4321/api/search?q=run"
curl "http://localhost:4321/api/search?q=dictionaries"        # strategy: form, formOf: dictionary
curl "http://localhost:4321/api/search?q=dict"                # strategy: prefix, suggestions: ["DICT", ...]
curl "http://localhost:4321/api/search?q=beutiful"            # strategy: fuzzy, suggestions incluye "beautiful"
curl "http://localhost:4321/api/search?q=dictionary&mode=fulltext"
```

Errores: `503 {"error":"db_not_ready","message":"…"}` si falta la BD; `500 {"error":"search_failed","message":"…"}` ante un fallo interno.

### 8.3 `GET /api/suggest`

| Parámetro | Descripción |
|---|---|
| `q` | Prefijo a completar (mínimo 1 carácter; la interfaz solo consulta desde 2). |

```json
{ "query": "dict", "suggestions": ["DICT", "dicta", "dicts", "Dicty", "dictat", "dictum", "dictyo-", "dictate", "dictier", "dicties", "diction", "dictums"] }
```

Máximo 12 sugerencias, ordenadas por longitud y luego alfabéticamente. Si `q` está vacío devuelve `suggestions: []`. `503` con `"error":"db_not_ready"` si falta la BD.

### 8.4 `GET /api/random`

```json
{ "entry": { "id": 12345, "lemma": "hollow out", "pos": "verb", "translations": ["ahuecar"], "…": "…" } }
```

Devuelve `{ entry }` con la misma forma que las entradas de `/api/search`. `404 {"error":"empty_dictionary"}` si la BD no tiene entradas; `503` si no hay BD.

---

## 9. Desarrollo y pruebas

### 9.1 Scripts de `package.json`

| Script | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo Astro en `HOST:PORT` (por defecto `http://localhost:4321`), con recarga en caliente. |
| `npm run build` | Compila Astro + Tailwind a `dist/`. |
| `npm start` | Ejecuta el servidor de producción (`node ./dist/server/entry.mjs`), leyendo `HOST` y `PORT`. |
| `npm run download` | Descarga el JSONL de Kaikki (reanudable). Flags: `--raw`, `--out FILE`, `--limit-bytes N`, `--force`. |
| `npm run build:db` | Construye `data/dict.db`. Flags: `--sample N`, `--input FILE`, `--output FILE`, `--batch N`. |
| `npm run db:sample` | Construye `data/sample.db` desde `data/raw/sample.jsonl` (1500 entradas). |
| `npm test` | Ejecuta las pruebas con `node --test`. |

### 9.2 Pruebas

- `tests/normalize.test.ts`: minúsculas, apóstrofos, puntuación, diacríticos, espacios, `ftsQuery`, `escapeHtml`.
- `tests/search.test.ts`: construye una BD temporal desde `tests/fixtures/records.json` y verifica ingesta (filtro de idioma, POS, traducciones), coincidencia exacta y orden de categorías, formas flexivas, prefijos, fuzzy, full-text y fragmentos, truncado, homógrafos con distinta pronunciación, asociación de traducciones por acepción (tanto `senses[].translations` como `translations` de nivel superior), `suggest`, entrada tipo SQL, `randomEntry` y distancia de edición.
- Resultado actual: **27 pruebas, 27 correctas**.

### 9.3 Cómo extender

- **Nuevo campo de datos:** añadir tabla/columna en `src/lib/schema.ts`, extraerlo en `parseRecord` (`src/lib/ingest.ts`), cargarlo en `loadEntries` (`src/lib/search.ts`), exponerlo en `src/lib/types.ts` y mostrarlo en `EntryCard.astro`. Reconstruir la BD.
- **Nueva estrategia de búsqueda:** añadirla a la cascada de `search()` y su tipo a `Strategy`.
- **Cambios de estilo:** clases Tailwind en componentes; tema (colores `navy`, `gold`, `gold-soft`, fuentes) en `src/styles/global.css` (`@theme`).
- **Nueva ruta API:** archivo en `src/pages/api/` exportando `GET: APIRoute`.

---

## 10. Integración con LisTranslator

LisTranslator (aplicación WinForms .NET 10 en su propia carpeta/repositorio) puede usar Listraductor de dos formas, sin acoplarse al código interno:

1. **WebView:** abrir `http://localhost:4321` (o `/?q=palabra`) en un control WebView2.
2. **API JSON:** consumir `http://localhost:4321/api/search?q=…` y `/api/suggest?q=…` desde `HttpClient`.

Recomendaciones:

- Arrancar el servidor antes de usar la app (`run.cmd --no-start` no arranca; `npm start` o `run.cmd` sí) o lanzarlo como proceso hijo y esperar a que `http://localhost:4321/api/random` responda.
- Si el puerto 4321 está ocupado, definir `PORT` antes de arrancar.
- Para uso desde otro equipo de la red local, arrancar con `HOST=0.0.0.0`; no hay autenticación, así que en ese caso conviene limitarlo a una red de confianza.
- La licencia CC BY-SA 4.0 de los datos obliga a mantener la atribución a Wiktionary en la interfaz que los muestre.

---

## 11. Copyright, créditos y licencia

- **Idea original, concepto y diseño del producto:** © 2026 NorvinR.
- **Código:** generado con asistencia de DeepSeek V4.1 Flash 1214 (proveedor `deepseek`, ID de modelo `deepseek-flash`); publicado bajo la [Licencia MIT](LICENSE).
- **Datos del diccionario:** definiciones, ejemplos, pronunciaciones y traducciones provienen de Wiktionary (© colaboradores de Wiktionary, vía Wiktextract/Kaikki), bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). La app muestra esta atribución en el pie de página y enlaza cada entrada a su página de Wiktionary (`sourceUrl`). Redistribuir `data/dict.db` o una versión modificada exige mantenerlo bajo CC BY-SA 4.0.
- **Tecnologías:** Astro, Tailwind CSS y Node.js bajo sus respectivas licencias.
- **Atribución visible:** el pie de página muestra la atribución de los datos (CC BY-SA 4.0), la idea original y diseño del producto, el crédito al modelo y la licencia MIT.

---

## 12. Solución de problemas

| Síntoma | Causa / solución |
|---|---|
| «Node.js was not found» o «Node.js 24 or newer is required» | Instalar Node 24+ desde <https://nodejs.org/> o con nvm (`nvm install 24 && nvm use 24`) y volver a ejecutar el script. |
| «Dictionary database not ready» en la web | Falta `data/dict.db`. Ejecutar `run.cmd` / `./run.sh` o `npm run download && npm run build:db`. Para prueba rápida: `run.cmd --sample`. |
| El servidor no arranca: puerto ocupado (`EADDRINUSE`) | Otro proceso usa el 4321. Definir otro puerto (`set PORT=8080` + `run.cmd`, o `PORT=8080 ./run.sh`) o cerrar el proceso que lo ocupa (`Get-NetTCPConnection -LocalPort 4321` en Windows). |
| La descarga se corta | `download.ts` guarda `kaikki-en.jsonl.part` y se reanuda con Range al volver a ejecutarlo. |
| La construcción de la BD falla por espacio | Liberar disco (~2 GB libres además del JSONL) y reintentar `npm run build:db`. El archivo temporal `dict.db.tmp` se descarta al reiniciar. |
| El botón de audio no suena | El audio se sirve desde `upload.wikimedia.org`; requiere internet y que el cortafuegos/red permita el acceso. |
| Una palabra «mal escrita» da coincidencia exacta | Wiktionary registra errores ortográficos como entradas propias; es comportamiento esperado de los datos. |
| Las traducciones al español aparecen vacías en algunas palabras | Wiktionary no tiene traducción al español para esa entrada; no se inventan traducciones. La ingesta lee tanto `senses[].translations` como `translations` de nivel superior, así que el vocabulario común sí las muestra. Si añadiste traducciones al código, recuerda reconstruir la BD (`--rebuild-db`). |
| Windows muestra caracteres raros en la consola | Ocurre con algunos caracteres Unicode en la barra de progreso; no afecta al resultado. Usar Windows Terminal si molesta. |
| Quiero usar la BD de muestra sin sobrescribir la completa | `LISTRADUCTOR_DB=data/sample.db` (PowerShell: `$env:LISTRADUCTOR_DB = ".\data\sample.db"`). |
