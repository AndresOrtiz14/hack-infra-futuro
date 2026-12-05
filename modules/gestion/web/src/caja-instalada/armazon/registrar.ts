/**
 * LA CAJA SE RECARGA SIN INTERNET (30-10-2026): registra el service worker
 * del armazón (`sw.ts`), solo desde la caja y con alcance en la caja. El
 * resto del sistema no queda controlado por él.
 *
 * Solo en lo publicado: en desarrollo guardaría lo que se está cambiando.
 * `updateViaCache: 'none'` hace que el navegador pregunte siempre por el
 * `sw-caja.js` nuevo sin creerle a su caché: una versión publicada se toma
 * sola al recargar.
 *
 * La caja llega en un trozo aparte y suele correr cuando la página ya terminó
 * de cargar: ahí el `load` no vuelve a pasar, y se registra al tiro.
 */
/**
 * Escritas acá y no importadas de `lista.ts` a propósito: si la caja y el
 * service worker compartieran un archivo, el armado lo sacaría a un trozo
 * aparte y el trabajador quedaría importándolo, y tiene que ir solo. El test
 * comprueba que son las mismas.
 */
export const DIRECCION_DEL_TRABAJADOR = '/sw-caja.js'
export const ALCANCE_DEL_TRABAJADOR = '/caja-instalada'

export function registrarElArmazon(): void {
  if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  const registrar = () =>
    void navigator.serviceWorker
      .register(DIRECCION_DEL_TRABAJADOR, { scope: ALCANCE_DEL_TRABAJADOR, updateViaCache: 'none' })
      .catch(() => undefined)
  if (document.readyState === 'complete') registrar()
  else window.addEventListener('load', registrar, { once: true })
}
