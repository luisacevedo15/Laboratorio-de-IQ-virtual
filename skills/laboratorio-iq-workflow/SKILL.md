---
name: laboratorio-iq-workflow
description: Amplía y verifica el simulador IQO071 de pérdidas por fricción de Laboratorio-de-IQ-virtual. Úsala para cambios de interfaz, simulación hidráulica, escena Three.js, recursos del banco o comparación con la copia local de Unreal.
---

# Mantener y ampliar el laboratorio IQO071

1. Localiza el repositorio por su `package.json`, `bun.lock` y `src/scene/LabScene.ts`. Reutiliza la copia disponible. Si necesitas clonar, usa la URL del historial en [la referencia web](references/web-github.md). Lee `AGENTS.md` donde exista y comprueba la rama, el árbol de trabajo y el historial reciente. Distingue `origin/main` almacenado localmente de una consulta reciente a GitHub.
2. Lee [la referencia web y de GitHub](references/web-github.md) para localizar el punto de entrada, ejecutar las comprobaciones y preparar la entrega. Si el cambio afecta modelos, materiales, cámara o Unreal, lee además [la referencia de escena y Unreal](references/escena-unreal.md). Una mejora exclusivamente web se puede completar con un clon limpio.
3. Aplica la mejora en el módulo dueño del comportamiento. Mantén las unidades SI del motor hidráulico y convierte en los límites de la interfaz. Conserva los nombres de anclajes y pivotes consumidos por `src/scene/` si editas un GLB. Si los cambias de forma intencional, actualiza sus consumidores y comprueba las interacciones afectadas. El contrato de escena local y el código vigente deben corroborar cualquier cambio de modelo.
4. Ejecuta las comprobaciones pertinentes. Prueba la acción real del usuario si cambias la interacción. Para cambios visuales, guarda evidencia del mismo punto de vista y estado de simulación. Para cambios hidráulicos, comprueba el resultado numérico y la lectura que ve el usuario. Registra qué quedó verificado y qué quedó bloqueado.
5. Revisa el diff y conserva el trabajo anterior. Cierra con los archivos tocados, las verificaciones ejecutadas, el estado de Git y el contexto que necesitará el siguiente agente. Una instrucción para seguir trabajando en el proyecto no autoriza publicar. Haz commit, push o PR solo según la autorización vigente y confirma el resultado si publicas.

Estas instrucciones también funcionan como documento de contexto para un agente que no importe skills. Puede usar el editor, shell y navegador que tenga disponibles.
