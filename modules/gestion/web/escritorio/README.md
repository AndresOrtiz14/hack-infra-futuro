# La caja de HiGestio como programa del computador

Un programa para Windows (y Mac) que abre la caja de HiGestio (`/caja-instalada`) en su propia
ventana, sin barra de navegador, con ícono en el escritorio. Solo vende: después de entrar
lleva directo a la caja, y lo que es del sistema (Ir al sistema, la ayuda, el Excel) se abre
en el navegador de siempre. Danilo, 30-10-2026: "eso es para el .exe de higestio".

**La pantalla no viene adentro**: el programa abre la caja publicada en higestio.com, así cada
arreglo que se sube llega solo, sin bajar el programa de nuevo. Es la misma idea que el
programa del restaurant (`higestio-restaurant/escritorio`).

## Armarlo

```sh
npm install
npm run abrir:local    # probarlo en el Mac contra el front local (npm run dev en la raíz, puerto 5173)
npm run abrir          # contra producción
npm run windows        # salida/HiGestio-Caja-<versión>.exe
npm run mac            # salida/HiGestio-Caja-<versión>.dmg, para Mac Intel y Apple Silicon
npm run todos          # los dos
```

**Igual en Windows y en Mac** (Danilo, 30-10-2026): la misma caja, las mismas teclas y cerrar la
ventana cierra el programa en los dos. La única diferencia es la barra de arriba del Mac, que
no se puede sacar: lleva lo mínimo (el menú del programa, Edición y Ventana) para que funcionen
Cmd+C, Cmd+V y Cmd+Q.

Se arma desde el Mac sin Windows: el ícono y los datos del `.exe` los pone electron-builder.
Para otra dirección: `--url <dirección>` o `HIGESTIO_URL`. Esta carpeta no entra al build del
front ni a Railway.

## Imprimir directo

En el programa la boleta sale directo a la impresora, sin el cuadro de impresión (`puente.js` le
pasa a la página `window.higestioCaja`, y `src/lib/programa-de-la-caja.ts` lo usa). Va a la
impresora elegida en el menú de la persona, **Impresora**, o a la que el computador tiene por
defecto. Si no sale, se abre el cuadro de siempre para que el papel no se pierda. En Chrome no
cambia nada.

## Pantalla completa

Arriba en la caja hay un botón **Pantalla completa** (04-11-2026), y F11 hace lo mismo. En el
programa es la pantalla completa de la ventana, que tapa también la barra de tareas
(`caja:pantalla-completa` en `principal.js`), y la página se entera cuando cambia para que el botón
diga lo que corresponde. **Esc sale**, pero lo decide la página y no el programa: en la caja Esc
también vuelve de Cobrar y borra el buscador, así que sale solo cuando no hay nada abierto ni
escrito (`src/caja-instalada/lib/pantalla-completa.ts`). Un programa bajado antes de esto no trae
el puente: ahí el botón usa la pantalla completa del navegador.

## Dónde se descarga

Los instaladores van en los Releases del repo público
[HiGestioSaaS/higestio-caja](https://github.com/HiGestioSaaS/higestio-caja), siempre con el mismo
nombre (`HiGestio-Caja.exe` y `HiGestio-Caja.dmg`), así el enlace a la última versión no cambia:
`https://github.com/HiGestioSaaS/higestio-caja/releases/latest/download/HiGestio-Caja.exe`. Al
sacar una versión nueva: subir `version` acá, `npm run todos`, copiar los dos con ese nombre y
`gh release create v<versión> --repo HiGestioSaaS/higestio-caja HiGestio-Caja.exe HiGestio-Caja.dmg`.

La página para bajarlo es higestio.com/descargar (`src/pages/Descargar.tsx`), y Configuración,
en Apariencia, también lo ofrece. Con cada versión nueva, cambiar `VERSION_DE_LA_CAJA` y los
tamaños en `src/lib/descargar.ts`.

## Lo que falta

- **Vender sin internet.** Hoy sin conexión muestra "No hay internet" y vuelve a probar sola.
  La cola de ventas y la pantalla guardada en el computador son la etapa que sigue.
- **El agente de las máquinas de tarjetas adentro del instalador**, como en el restaurant,
  cuando se mezclen back #258 y front #222.
- **Probarlo en un Windows de verdad**: nunca corrió en uno.
- **Firmarlo.** Sin firma, Windows dice "Windows protegió su PC" (Más información, Ejecutar de
  todas formas) y el Mac dice que no puede comprobar el desarrollador (clic derecho, Abrir).
- **Entrar con Google no funciona adentro del programa**: Google no deja entrar desde una
  ventana incrustada y el botón abre el navegador. Se entra con el negocio, el usuario y la clave.
