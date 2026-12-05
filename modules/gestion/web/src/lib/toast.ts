import { avisarErrorMostrado } from './analitica'

/**
 * Un botón dentro del aviso. Dos clases:
 *
 * - Lleva a otra pantalla, para cuando el aviso dice qué falta y dónde se
 *   arregla ("Tu negocio quedó en modo consulta · Activar plan"). `a` es una
 *   ruta de la aplicación.
 * - Hace algo ahí mismo (`alTocar`), para cuando lo que se acaba de hacer se
 *   puede echar atrás ("Cuenta vaciada · Deshacer"). Deshacer en vez de
 *   preguntar antes: la pregunta se contesta "sí" sin leerla a la décima vez,
 *   y el que se equivocó igual pierde la cuenta. El botón se ofrece después y
 *   no estorba al que sí quería vaciar.
 */
export type AccionDelAviso = { texto: string; a: string } | { texto: string; alTocar: () => void }

export interface ToastMsg {
  id: number
  text: string
  tone: 'ok' | 'error'
  accion?: AccionDelAviso
}

type Listener = (t: ToastMsg) => void

let listeners: Listener[] = []
let nextId = 1

/** Dispara un aviso no bloqueante (se dibuja en el Toaster del layout). */
export function toast(text: string, tone: 'ok' | 'error' = 'ok', accion?: AccionDelAviso) {
  // Un error a la vista se cuenta (sin el texto): es donde la gente se traba.
  if (tone === 'error') avisarErrorMostrado(text)
  for (const l of listeners) l({ id: nextId++, text, tone, ...(accion ? { accion } : {}) })
}

export function onToast(fn: Listener): () => void {
  listeners.push(fn)
  return () => {
    listeners = listeners.filter((l) => l !== fn)
  }
}

/**
 * SUMA UN AVISO A LOS QUE ESTÁN A LA VISTA, SIN REPETIR.
 *
 * Un mismo rechazo puede avisarse dos veces: el cliente HTTP avisa que el plan
 * no está vigente (con el botón para ir a activarlo) y la pantalla que hizo el
 * pedido muestra el mismo error con su propio aviso. Dos cajas rojas iguales
 * apiladas se leen como dos problemas. Si ya hay uno a la vista con el mismo
 * texto y el mismo tono, no se agrega otro; si el nuevo trae botón y el que
 * estaba no, el que estaba se queda con el botón.
 *
 * El aviso que deshace algo es la excepción: el nuevo REEMPLAZA al que estaba.
 * Vaciar dos cuentas seguidas da dos "Cuenta vaciada" iguales, pero el botón
 * del primero deshace una cuenta que ya no es la que importa; quedarse con ese
 * botón devolvería la cuenta equivocada.
 */
export function sumarAviso(visibles: ToastMsg[], nuevo: ToastMsg): ToastMsg[] {
  const igual = visibles.find((t) => t.text === nuevo.text && t.tone === nuevo.tone)
  if (!igual) return [...visibles, nuevo]
  if (nuevo.accion && 'alTocar' in nuevo.accion) return visibles.map((t) => (t === igual ? nuevo : t))
  if (igual.accion || !nuevo.accion) return visibles
  return visibles.map((t) => (t === igual ? { ...t, accion: nuevo.accion } : t))
}
