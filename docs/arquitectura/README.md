# Arquitectura

`sistema-v4.excalidraw` es el diagrama del sistema completo:
- quién lo usa;
- la fidelización (LoyalGrowth reciclado) y la capa de la plata (nueva);
- la franja "un solo sistema", con lo que falta para unir las partes;
- la gestión (HiGestio reciclado, con su adaptador fiscal);
- datos y despliegue;
- los sistemas externos.

Se abre en excalidraw.com → menú → Abrir. La misma versión está pegada en la sala de Excalidraw del equipo, a la derecha del tablero v2.

Para cambiarlo sin dibujar a mano:
1. Editar los textos en `contenido-v4.json`. Cada línea tiene su máximo de caracteres en `max`.
2. Generar el diagrama:
   ```bash
   node tablero-v4.mjs contenido-v4.json   # deja tablero-v4.json (formato del portapapeles de Excalidraw)
   LANG=en_US.UTF-8 pbcopy < tablero-v4.json   # en Mac; después cmd+v en la sala
   ```

Colores:
- Azul: reciclado (HiGestio y LoyalGrowth).
- Verde: nuevo en la hackatón.
- Lila: lo que une las partes (por hacer).
- Gris: sistema externo.
- Rojo: guardarraíl.
- Amarillo: cómo se recicló.

Diagrama de Opus 5.5 y textos revisados por Fable 5.2.
