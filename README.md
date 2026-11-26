# Galpón Mates — Frontend

El frontend del e-commerce de **Galpón Mates** (mates, bombillones y yerba con envío a todo el país): la **tienda pública** (Next.js) y el **dashboard** del dueño (Vite + React), con los paquetes que comparten.

Este repo es la carpeta `frontend/` de `E-comers Marcos/`. El proyecto tiene dos repos en GitHub, cada uno en su carpeta:

| Carpeta     | Repo                                                                                               | Qué tiene                                                                          |
| ----------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `frontend/` | [Galp-nMatesE-comersFront-End](https://github.com/LucasGonzalezRighi/Galp-nMatesE-comersFront-End) | Este repo: tienda, dashboard, paquetes compartidos y el contrato de la API         |
| `backend/`  | [Galp-nMatesE-comersBack-end](https://github.com/LucasGonzalezRighi/Galp-nMatesE-comersBack-end)   | La API (NestJS hexagonal, PostgreSQL, Redis). Es la fase 2 y todavía no está hecha |

**Los push los hace Lucas.** Las conversaciones de desarrollo solo hacen commits locales.

## Estado

Del front están hechos **P1** (fundaciones y contrato), **P2** (tienda pública), **P3** (checkout y cuenta) y **P4** (dashboard), todo contra la API simulada (modo de prueba), cada uno cerrado con su revisión final. Queda **P5** (escena 3D, rendimiento, accesibilidad y revisión visual final); el back es la fase 2, en su propio repo. El recorrido, las decisiones que cambiaron y lo que sigue están en la [bitácora](docs/BITACORA.md).

## Requisitos

- **Node 22.12 o más nuevo** (se recomienda **24**, que es el de `.nvmrc` y el del CI).
- **npm 10 o más nuevo** (viene con Node).

## Levantar todo en modo de prueba

No hace falta backend ni variables de entorno: las dos apps usan una API simulada (ver [ADR 0003](docs/adr/0003-modo-de-prueba-mock-en-servidor-y-rewrite.md)).

```bash
npm install
npm run dev
# abrir http://localhost:3000 (tienda) y http://localhost:5173 (dashboard)
```

Credenciales de prueba del dashboard:

- Email: `admin@galponmates.com.ar`
- Contraseña: `galpon-demo-2026`

Son de fábrica y públicas: sirven en el dashboard de prueba y en el admin de la API simulada de la tienda (`/api/v1/admin/*`) solo fuera de producción. Una tienda compilada (`next start`) con `API_MODE=mock` deja ese admin cerrado salvo que se le dé otra contraseña con `MOCK_ADMIN_PASSWORD` (ver el README de la tienda).

Notas:

- Los puertos son fijos (3000 y 5173); si alguno está ocupado, el comando falla.

### Puertos

| Puerto | Qué corre                                      |
| ------ | ---------------------------------------------- |
| 3000   | Tienda (`apps/store`, Next.js)                 |
| 5173   | Dashboard (`apps/admin`, Vite)                 |
| 3001   | Backend (la API en NestJS, repositorio aparte) |

Para que las dos apps usen el backend local en vez de la API simulada: copiá `apps/store/.env.example` a `apps/store/.env.local` y `apps/admin/.env.example` a `apps/admin/.env.local`, descomentá en cada uno el bloque **Backend local** (apunta a `http://localhost:3001`) y reiniciá `npm run dev`. La tienda le habla al backend desde su servidor y por el rewrite `/api/v1`; el dashboard, directo desde el navegador, así que el backend tiene que aceptar CORS con credenciales desde `http://localhost:5173`.

- Para levantar una sola app: `npm run dev:store` o `npm run dev:admin`.
- La tienda y el dashboard **no comparten datos de prueba**: lo que se cambia en el dashboard no se ve en la tienda hasta que exista el backend real.
- `npm run api:generate` y `npm run api:check` usan el `openapi-typescript` instalado (devDependency de `@galpon/api-client`, fijado en la lockfile): no descargan nada.

## Scripts

Se corren desde esta carpeta.

| Script                     | Qué hace                                                                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`              | Tienda (:3000) y dashboard (:5173) juntos, en modo de prueba                                                                                          |
| `npm run dev:store`        | Solo la tienda                                                                                                                                        |
| `npm run dev:admin`        | Solo el dashboard                                                                                                                                     |
| `npm run build`            | Compila la tienda y el dashboard                                                                                                                      |
| `npm run typecheck`        | TypeScript en todos los workspaces y en la raíz                                                                                                       |
| `npm run lint`             | Chequea que las versiones de las dependencias sean las fijadas y corre ESLint                                                                         |
| `npm run format`           | Aplica Prettier a todo el repo                                                                                                                        |
| `npm run format:check`     | Comprueba el formato sin cambiar archivos                                                                                                             |
| `npm test`                 | Tests unitarios y de componentes (Vitest)                                                                                                             |
| `npm run test:coverage`    | Lo mismo con cobertura; `domain` y `schemas` exigen 100 % de líneas, funciones y sentencias, y 95 % de ramas                                          |
| `npm run test:e2e`         | Pruebas de punta a punta con Playwright, sobre lo compilado (necesita `npm run build` antes y `npx playwright install chromium` la primera vez)       |
| `npm run api:lint`         | Valida `docs/api/openapi.yaml` con Redocly                                                                                                            |
| `npm run api:generate`     | Regenera los tipos de `packages/api-client` desde el contrato                                                                                         |
| `npm run api:check`        | Falla si los tipos commiteados no coinciden con el contrato                                                                                           |
| `npm run smoke:produccion` | Humo de la tienda publicada, solo con GET: las páginas responden y las fotos se ven. Otra tienda: `npm run smoke:produccion -- http://localhost:4460` |

**Después de cada publicación** de la tienda, corré `npm run smoke:produccion`. Baja el inicio, `/tienda` y hasta 5 fichas con foto de Cloudinary, y falla (sale con 1) si una página no responde 200, si el HTML pasa fotos externas por `/_next/image` (el optimizador responde 400 y la foto no se ve) o si alguna foto no llega como imagen. Las líneas `AVISO` (sin el preconnect a Cloudinary o una ficha que no sale de la caché en la segunda visita) no lo hacen fallar.

Al instalar, `lefthook` deja un hook de **pre-commit** (Prettier y ESLint sobre lo que se commitea) y uno de **pre-push** (`typecheck`, para que los commits sigan siendo rápidos).

## Pruebas de punta a punta y CI

Las pruebas de `e2e/` (Playwright, configuradas en `playwright.config.ts`) corren sobre lo compilado, en modo de prueba.

- **Tienda** (`e2e/store`, en Chrome de escritorio y en un Pixel 7): humo (`smoke.spec.ts`: el título y las seis líneas, el kit por `/api/v1`, `GET /api/v1/categories` y que ninguna foto del inicio, `/tienda` o una ficha responda con error o quede rota), navegación, carrito y kit, búsqueda, reseñas, contacto, arrepentimiento, las compras del checkout (Mercado Pago, tarjeta, 3-D Secure, `409` y vencimiento) y con cuenta, la cabecera `Content-Security-Policy`, movimiento reducido, axe (también en el checkout y la cuenta), capturas para la lista de control (`visual.spec.ts`) y el paseo del mate del inicio (`home.spec.ts`: paradas legibles, teclado, sin movimiento y celular).
- **Dashboard** (`e2e/admin`, en Chrome de escritorio): los flujos de cada pantalla (ingreso, sesión vencida mientras se edita, productos con fotos, líneas, pedidos, reseñas, mensajes, contenido, ajustes y mi cuenta), axe en todas las pantallas y en los diálogos de una línea, de despacho y de sesión vencida, el teclado en los diálogos (`a11y.spec.ts`), el celular a 390 px sin scroll horizontal (`mobile.spec.ts`) y las capturas a 1440 y 390 px (`visual.spec.ts`). El detalle está en el [README del dashboard](apps/admin/README.md#e2e-playwright).
- Todos los tests importan `test` de `e2e/support/test.ts`, que suma un fixture automático (`cspGuard`): si la consola de la página informa una violación de la CSP, el test falla.

Para correrlas: `npm run build` con `API_MODE=mock` y `MOCK_ALLOWED_IN_PRODUCTION=true` (la tienda compilada corre en producción y sin `API_MODE` no arranca; ver el [README de la tienda](apps/store/README.md#variables-de-entorno)), `npx playwright install chromium` (la primera vez) y `npm run test:e2e`, que le pasa las dos variables a `next start`. Playwright levanta la tienda (`npm run start -w @galpon/store`) y el dashboard (`npm run preview -w @galpon/admin`), o reutiliza los que ya estén en los puertos 3000 y 5173.

El CI (`.github/workflows/ci.yml`, Node 24) corre en cada pull request y en cada push a `main`, y cancela la corrida anterior de la misma rama. El job `checks` hace `npm ci`, `api:lint`, `api:check`, `lint`, `typecheck` y `test:coverage`. El job `e2e`, que arranca cuando `checks` sale bien, instala Chromium, compila y corre `test:e2e`, y sube el informe de Playwright como artefacto por 7 días. Todavía no corrió: lo hará cuando Lucas suba el repo.

## Mapa de carpetas

```
frontend/
├─ apps/
│  ├─ store/                    Tienda pública · Next.js (App Router)
│  └─ admin/                    Dashboard · Vite + React
├─ packages/
│  ├─ api-client/               Tipos generados del contrato, cliente HTTP tipado, hooks y modo de prueba
│  ├─ schemas/                  Validaciones Zod compartidas, con mensajes en español
│  ├─ domain/                   Reglas de negocio puras: dinero, kit, carrito, envío, cuotas, búsqueda
│  ├─ design-tokens/            Tokens del diseño (tema de Tailwind v4 y constantes)
│  └─ config/                   Configuración base de TypeScript y Prettier
├─ e2e/                         Pruebas de punta a punta (Playwright): tienda y dashboard
├─ docs/
│  ├─ api/                      Contrato OpenAPI, la fuente de verdad entre front y back
│  ├─ adr/                      Decisiones de arquitectura
│  ├─ design/                   Referencia visual exportada (no se importa desde el código)
│  ├─ superpowers/              Diseños (specs) y planes de implementación
│  └─ BITACORA.md               Qué se hizo, cuándo, qué cambió y qué sigue
├─ scripts/                     Versiones fijadas de las dependencias y su chequeo
├─ .github/workflows/ci.yml     Integración continua: verificaciones y E2E
└─ lefthook.yml                 Hooks de git
```

Dependencias permitidas (las controla ESLint con `eslint-plugin-boundaries`): las apps usan los paquetes, `api-client` usa `schemas` y `schemas` usa `domain`; una app nunca importa de la otra. Los paquetes exportan código fuente TypeScript, sin paso de build. El detalle está en la [sección 4 del diseño](docs/superpowers/specs/2026-10-19-galpon-frontend-design.md).

Cada app y cada paquete tiene su propio `README.md` con lo que hace y cómo se usa: [tienda](apps/store/README.md), [dashboard](apps/admin/README.md), [`api-client`](packages/api-client/README.md), [`schemas`](packages/schemas/README.md), [`domain`](packages/domain/README.md), [`design-tokens`](packages/design-tokens/README.md) y [`config`](packages/config/README.md).

## Pasar a la API real

Se hace cambiando variables de entorno y volviendo a compilar, sin tocar código: `API_MODE` y `NEXT_PUBLIC_API_MODE` (tienda) y `VITE_API_MODE` (dashboard) pasan a `live`, y se completan `API_BASE_URL`, `VITE_API_BASE_URL`, `NEXT_PUBLIC_MP_PUBLIC_KEY` y `REVALIDATE_SECRET`. Una configuración incoherente hace fallar el build de la tienda con un mensaje en español; el dashboard no falla al compilar: muestra el motivo en pantalla al abrirse. La lista completa de variables y el procedimiento están en la [sección 13.4 del diseño](docs/superpowers/specs/2026-10-19-galpon-frontend-design.md#134-pasar-a-vivo) y en los README de la [tienda](apps/store/README.md) y del [dashboard](apps/admin/README.md).

## Producción (Render, con el dominio propio)

La tienda y el dashboard se mudan de Vercel a **Render**, junto al back, con el dominio propio: la tienda en `https://galponmates.com.ar` (`www` redirige a la raíz), el dashboard en `https://admin.galponmates.com.ar` y el back en `https://api.galponmates.com.ar`. Los define [`render.yaml`](render.yaml), un Blueprint de Render aparte del del back:

| Servicio de Render    | Tipo                 | Qué es                                                                                                                                                                                                     |
| --------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `galpon-mates-tienda` | Web service (Node)   | La tienda (Next.js): `npm ci && npm run build -w @galpon/store` y `next start` en el `$PORT` de Render. Toma del back `REVALIDATE_SECRET` y `API_PROXY_SECRET`, y la IP del visitante de `True-Client-IP`. |
| `galpon-mates-admin`  | Static site (gratis) | El dashboard (Vite) compilado en `apps/admin/dist`, con las cabeceras de seguridad (CSP con el back en `api.galponmates.com.ar`, HSTS) y el _rewrite_ de la SPA. Le habla directo al back.                 |

Como los tres comparten el dominio, la cookie de sesión del back viaja del dashboard al back sin reenvíos. `scripts/render-config.test.mjs` falla si las cabeceras del dashboard dejan de coincidir con `apps/admin/src/lib/csp.ts`. La guía paso a paso (Render, Cloudflare, Brevo y cuándo apagar Vercel) está en el repo del back: `backend/docs/DESPLIEGUE.md`, "Todo en Render con el dominio propio".

### Mientras dure la mudanza: Vercel

Hasta apagarlos, la tienda y el dashboard siguen también en **Vercel**, como dos proyectos de este mismo repo:

| Proyecto de Vercel   | Root Directory | Qué es                                                                                                                                                                                                   |
| -------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `galpon-mates`       | `apps/store`   | La tienda (Next.js). Ver "Producción en Vercel" en el [README de la tienda](apps/store/README.md).                                                                                                       |
| `galpon-mates-admin` | `apps/admin`   | El dashboard (Vite), con [`apps/admin/vercel.json`](apps/admin/vercel.json): cabeceras de seguridad, SPA y el reenvío de `/api/v1/admin/*` al back. Ver el [README del dashboard](apps/admin/README.md). |

En Vercel el navegador nunca habla directo con el back: la tienda y el dashboard le reenvían los pedidos. Por eso anda con las direcciones gratis (`vercel.app` y `onrender.com`), sin dominio propio. Cuando se apaguen, `apps/admin/vercel.json` se puede borrar.

### Camino alternativo: Docker en un servidor propio

No es el camino elegido. La tienda y el dashboard también se pueden publicar con Docker junto con el back, en un solo servidor: el compose, el proxy con HTTPS y su guía viven en el repo del back (`backend/deploy/` y `backend/docs/DESPLIEGUE-SERVIDOR-PROPIO.md`), que espera este repo clonado al lado, en `../frontend`. De acá salen las dos imágenes:

- [`apps/store/Dockerfile`](apps/store/Dockerfile): la tienda. Se compila dentro del contenedor la primera vez que arranca, con el back ya levantado (ver el [README de la tienda](apps/store/README.md)).
- [`apps/admin/Dockerfile`](apps/admin/Dockerfile): el dashboard compilado, servido como archivos estáticos con sus cabeceras de seguridad (ver el [README del dashboard](apps/admin/README.md)).

`.dockerignore` deja fuera de las imágenes las dependencias y los compilados de la máquina y cualquier archivo de entorno.

## El contrato de la API

[`docs/api/openapi.yaml`](docs/api/openapi.yaml) es la fuente de verdad de rutas, datos y errores ([ADR 0002](docs/adr/0002-contrato-openapi-fuente-de-verdad.md), [guía del contrato](docs/api/README.md)). Para cambiarlo: editar el YAML, correr `npm run api:lint` y `npm run api:generate`, y commitear el YAML junto con `packages/api-client/src/generated/schema.d.ts`. El backend implementa este mismo archivo; los cambios se hacen en los dos repos en el mismo cambio funcional. Las reglas de validación se comparten con el back en [`docs/api/validation-cases.json`](docs/api/validation-cases.json): casos de entrada con el campo y el mensaje esperados, que los tests de los dos repos pueden recorrer.

## Agregar una dependencia

Las versiones son **exactas** (sin `^` ni `~`) y salen de un único archivo, [`scripts/dependency-versions.json`](scripts/dependency-versions.json).

1. Verificar que la versión sea compatible con las demás (que `npm install` termine sin errores de peers).
2. Agregar el paquete con su versión exacta a `scripts/dependency-versions.json`.
3. Declararlo en el `package.json` del workspace que lo usa con **esa misma versión**. Los paquetes propios (`@galpon/*`) se declaran con `"*"`, y en `peerDependencies` va `^` más la versión.
4. Correr `npm install` y después `npm run lint`: el chequeo falla si algún `package.json` se desvía.

Mientras no estén soportados por las herramientas del repo, no se sube a TypeScript 7, ESLint 10 ni jsdom 30 ([ADR 0007](docs/adr/0007-typescript-6-eslint-9-y-opciones.md)). `openapi-typescript` (7.13.0) es devDependency de `@galpon/api-client`: su peer pide TypeScript 5, así que npm deja un TypeScript 5.9.3 solo para él en `packages/api-client/node_modules`; por eso el `typecheck` de ese paquete corre el `tsc` de la raíz (`node ../../node_modules/typescript/bin/tsc`) y no el `tsc` a secas, que sería el 5.

### Avisos de `npm audit`

`npm install` puede mostrar avisos de seguridad. Están revisados:

- `handlebars` (crítico, llega por `eslint-plugin-boundaries`) está resuelto con `overrides` en el `package.json` raíz, que lo fija en 4.7.10.
- Quedan **6 avisos de severidad alta** por `braces` (denegación de servicio con patrones muy anidados) en las herramientas de lint (`micromatch`, `fast-glob`, `eslint-plugin-boundaries` y `@next/eslint-plugin-next`). No tienen versión corregida, solo corren en desarrollo y en el CI, y no forman parte de ninguna app compilada. **No correr `npm audit fix --force`**: baja `eslint-plugin-boundaries` a una versión vieja e incompatible. Detalle en el [ADR 0007](docs/adr/0007-typescript-6-eslint-9-y-opciones.md).

## Convenciones

Resumen (la versión completa es la [sección 6 del diseño](docs/superpowers/specs/2026-10-19-galpon-frontend-design.md#6-convenciones-de-código)):

- Identificadores, carpetas y archivos en **inglés**; textos de la interfaz, mensajes de error y documentación (TSDoc) en **español**. TSDoc en todo lo que se exporta.
- Una funcionalidad es una carpeta (`components/`, `hooks/`, `lib/`, `index.ts` como API pública y `README.md`); otras partes solo importan por su `index.ts`.
- Montos en pesos enteros ([ADR 0006](docs/adr/0006-montos-en-pesos-enteros.md)), con formato `$39.999`. Fechas visibles en `America/Argentina/Buenos_Aires`.
- Prohibido (lo bloquea ESLint): `any`, `@ts-ignore`, `console.log`, la aserción `!`, `dangerouslySetInnerHTML` y los imports internos de otra funcionalidad.
- Commits convencionales en español, por ejemplo `feat(store): agrega carrito lateral`.
- Fin de línea LF en todo el repo (`.gitattributes`), aunque se trabaje en Windows.

## Documentación

- [Bitácora](docs/BITACORA.md): qué se construyó en cada plan (P1 a P4) y cuándo, decisiones que cambiaron, lecciones y próximos pasos.
- [Decisiones de arquitectura](docs/adr/README.md): siete ADRs.
- [Diseño del frontend](docs/superpowers/specs/2026-10-19-galpon-frontend-design.md) y [diseño del backend](docs/superpowers/specs/2026-10-20-galpon-backend-design.md).
- [Plan de implementación de P1](docs/superpowers/plans/2026-10-20-p1-fundaciones-y-contrato.md).
- [Contrato de la API](docs/api/README.md).
