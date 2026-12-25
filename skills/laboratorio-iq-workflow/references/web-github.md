# Simulador web y GitHub

## Estado de partida

Repositorio `https://github.com/luisacevedo15/Laboratorio-de-IQ-virtual.git`. Durante la creación de esta skill, la copia local y la rama `main` consultada en GitHub coincidían en `7b38e6ba1a26d690797ee5d3408dc04b0fec9a32`. Trata ese identificador como referencia histórica y vuelve a consultar Git antes de empezar una mejora. [Commit en GitHub](https://github.com/luisacevedo15/Laboratorio-de-IQ-virtual/commit/7b38e6ba1a26d690797ee5d3408dc04b0fec9a32)

| Commit | Qué quedó registrado en Git |
| --- | --- |
| `2afdd7b` | Commit inicial. |
| `bc416ef` | Simulador 3D de pérdidas por fricción, interfaz y motor hidráulico. |
| `8d77c54` | Escena y activos del laboratorio, iluminación de tarde y mejoras de inspección. |
| `7b38e6b` | Iluminación de tarde como vista inicial y optimización de inspecciones, renderizado y carga de recursos. |

Consulta `git status --short --branch` y `git log -8 --oneline --decorate`. Para confirmar el estado remoto cuando corresponda, usa `git fetch origin` o consulta la rama en GitHub. Si el remoto es inaccesible, informa qué referencia local usaste.

## Puntos de entrada

| Tipo de cambio | Empieza en |
| --- | --- |
| Flujo de práctica, configuración, pausa y revisión | `src/App.tsx` y `src/components/`. |
| Movimiento, cámara, inspección y ciclo de render | `src/scene/LabScene.ts`, `PiezoFocusPass.ts`, `RenderClock.ts` y el componente de inspección correspondiente. |
| Montaje, instrumentos, mangueras y válvulas | `src/scene/buildRig.ts`, `benchValves.ts`, `benchDetail.ts`, `hosePaths.json` y `liquidMaterials.ts`. |
| Acabados, HDR y atlas | `src/scene/labLighting.ts`, `labSurfaces.ts`, `lighting_threejs.json` y `public/luz/`. |
| Física, configuración SI y verificación | `src/sim/physics.ts`, `engine.ts`, `config.ts` y `verify.ts`. |

## Ejecutar y comprobar

Desde la raíz web, usa el gestor del lockfile. Los comandos del proyecto son:

```sh
bun install --frozen-lockfile
bun run dev
bun run lint
bun run build
```

El servidor de desarrollo usa el puerto 3000. Si ya existen dependencias y el gestor no está disponible, revisa los puntos de entrada instalados de TypeScript y Vite antes de reinstalar. Comprueba que el arranque local carga los GLB y la iluminación y que se puede entrar al laboratorio. Verifica específicamente el control, instrumento o recorrido modificado. Para comprobar física, usa la verificación de **ReviewMode** o ejecuta el mismo conjunto sin interfaz:

```sh
bun -e 'import { createDefaultConfig } from "./src/sim/config.ts"; import { runPhysicsVerification } from "./src/sim/verify.ts"; const results = runPhysicsVerification(createDefaultConfig("perfil_2026")); console.table(results); if (results.some(result => !result.passed)) process.exitCode = 1;'
```

El perfil inicial de la app es `perfil_2026`. Si una mejora agrega un perfil, reproduce también la lectura en ese perfil. Para rendimiento de inspección, compara la misma escena, navegación y configuración de render cuando pases de una versión a otra.

Si hay autorización para publicar, comprueba el remoto, la rama y los archivos preparados antes del commit. Excluye credenciales, dependencias, `dist/` y salidas locales. Tras el push, verifica la rama y el SHA en el remoto y entrega el enlace al commit o PR. GitHub y un despliegue web tienen sus propias comprobaciones.
