# Escena 3D y Unreal

En el espacio de trabajo original, `Laboratorio-de-IQ-virtual/` es el clon web. Su carpeta superior contiene `SCENE_CONTRACT.md`, los constructores de Blender en `scripts/`, recursos y capturas en `out/`, y `Unreal/LaboratorioIQ.uproject`. La copia de Unreal y las fuentes de Blender se requieren solo para tareas que las usen. Para un agente remoto, comparte esas carpetas aparte y conserva su disposición relativa si quieres ejecutar los scripts existentes.

## Fuente de los activos

- El visor web carga `public/banco_p1.glb` y `public/entorno_lab_iqo071.glb`. Para reproducir la escena web, usa esos archivos y `public/luz/tarde/`. Hay exportaciones previas con los mismos nombres en `out/`, así que compara hashes antes de sustituir activos.
- Consulta `SCENE_CONTRACT.md` para nombres de anclajes, UV, pivotes y exportación. Revisa `src/scene/buildRig.ts` para distinguir la geometría de los GLB de los instrumentos y niveles creados al iniciar la simulación.
- En Unreal 5.9 abre el `.uproject` y el nivel `/Game/Laboratorio/Mapas/IQO071`. La importación usa Interchange para el banco y la sala. `scripts/importar_unreal.py` documenta la configuración inicial y espera crear un mapa nuevo. `scripts/iluminar_unreal.py` ajusta una importación inicial. Revisa sus supuestos y los activos existentes antes de ejecutar cualquiera sobre una copia de trabajo.

## Comprobación en Unreal

- Usa DirectX 12 y SM6 para esta escena con Nanite. Lumen por software usa `r.GenerateMeshDistanceFields=True`. Si cambias ese ajuste, reinicia y verifica en el visor después de que se generen los campos. Comprueba los avisos concretos en el registro de la sesión nueva.
- Los materiales `M_Muros_Tarde`, `M_Piso_Tarde` y `M_Techo_Tarde` tienen guardado el uso de Nanite. Las 14 mallas `HOSE_*` (12 piezómetros y dos conexiones del Venturi) usan el material translúcido `IQO071_latex` con Nanite desactivado en esas mallas. Tras reimportarlas, comprueba ambos ajustes para conservar la translucidez.
- Para comparar, usa `Camara_Web_16x9` a 1280 × 720 y el encuadre inicial de la web, con el banco y la sala en la misma pose. La vista web usa el factor visual 1,25 y una cámara de 58° vertical. Para 16:9, la cámara original en Unreal está en `(-353, 545, 165)` cm, con inclinación `4,469°`, giro `−37,861°` y balanceo `0°`. Confirma que tanques, ventanales y puerta se alinean antes de sacar conclusiones sobre luz o transparencia.
- La captura anterior está en `out/comparacion_unreal/comparacion_lumen.png` si el paquete local está disponible. Un plano cercano del Venturi ayuda a verificar las mangueras. En un clon web sin Unreal, registra que no se ejecutó esa comprobación.

El mapa importado sirve para inspección visual estática. El código de simulación hidráulica e interacción vive en la web. Mantén los registros, cachés y capturas de Unreal fuera de los cambios de Git de la aplicación web, salvo que el usuario pida incluir algún entregable específico.
