/**
 * LO QUE EL PROGRAMA LE PASA A LA CAJA: imprimir directo, elegir la impresora y la pantalla
 * completa de la ventana. La página lo ve como `window.higestioCaja`
 * (src/lib/programa-de-la-caja.ts); en Chrome no existe.
 *
 * Corre aislado de la página (contextIsolation): la página solo ve estas funciones, no
 * Electron ni el computador.
 */
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('higestioCaja', {
  imprimir: () => ipcRenderer.invoke('caja:imprimir'),
  impresoras: () => ipcRenderer.invoke('caja:impresoras'),
  impresoraElegida: () => ipcRenderer.invoke('caja:impresora-elegida'),
  elegirImpresora: (nombre) => ipcRenderer.invoke('caja:elegir-impresora', typeof nombre === 'string' ? nombre : null),
  // La misma pantalla completa de F11 (04-11-2026): el botón de la caja la pone y la saca, y
  // la caja se entera cuando cambia, también con F11, para que el botón diga lo que corresponde.
  pantallaCompleta: {
    poner: (si) => ipcRenderer.invoke('caja:pantalla-completa', si === true),
    esta: () => ipcRenderer.invoke('caja:esta-en-pantalla-completa'),
    alCambiar: (alCambiar) => {
      if (typeof alCambiar !== 'function') return () => {}
      const oyente = (_evento, si) => alCambiar(si === true)
      ipcRenderer.on('caja:cambio-pantalla-completa', oyente)
      return () => ipcRenderer.removeListener('caja:cambio-pantalla-completa', oyente)
    },
  },
})
