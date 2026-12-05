import { useEffect, useRef, type RefObject } from 'react'
import {
  LECTOR_VACIO,
  PAUSA_DE_LA_PISTOLA_MS,
  esTeclaDeCodigo,
  teclaEnUnCampo,
  vaAlBuscadorSinCampo,
  vencioLaPausa,
} from './pistola-fuera-del-buscador'

/** El atributo que marca la zona cuyos campos le pasan la pistola al buscador. */
export const ATRIBUTO_PISTOLA_AL_BUSCADOR = 'data-pistola-al-buscador'

function esCampo(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || el.isContentEditable
}

/**
 * Escribe en el campo como si se tecleara, para que React se entere por su
 * `onChange` de siempre (los campos de pesos formatean y validan ahí).
 */
function escribirEn(el: HTMLElement, texto: string): void {
  if (texto === '' || document.activeElement !== el) return
  if (document.execCommand?.('insertText', false, texto)) return
  // Sin `insertText` (algún navegador viejo): el valor se pone a mano y se avisa.
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, el.value + texto)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
}

/**
 * LA PISTOLA SIEMPRE ESCRIBE EN EL BUSCADOR (ver `lib/pistola-fuera-del-buscador`).
 *
 * - En un campo de la zona marcada (la cuenta: Descuento, "Paga con", las
 *   partes), la lectura de la pistola se lleva al buscador y el campo no recibe
 *   nada. Lo que teclea una persona llega igual, un instante después.
 * - Enter en uno de esos campos devuelve el cursor al buscador.
 * - Con el cursor en ninguna parte (después de cobrar, o en un botón), la
 *   primera tecla de código va al buscador.
 *
 * `alLeer` recibe el código con el buscador ya escrito y enfocado: hace lo
 * mismo que el Enter del buscador.
 */
export function usePistolaAlBuscador(opciones: {
  buscador: RefObject<HTMLInputElement | null>
  alLeer: () => void
  activo: boolean
}): void {
  const { buscador, activo } = opciones
  const alLeer = useRef(opciones.alLeer)
  alLeer.current = opciones.alLeer
  const estado = useRef(LECTOR_VACIO)
  const campo = useRef<HTMLElement | null>(null)
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!activo) return
    const soltarLoRetenido = () => {
      if (espera.current !== null) clearTimeout(espera.current)
      espera.current = null
      const { estado: vacio, texto } = vencioLaPausa(estado.current)
      estado.current = vacio
      if (campo.current) escribirEn(campo.current, texto)
    }
    const esperar = () => {
      if (espera.current !== null) clearTimeout(espera.current)
      espera.current = setTimeout(soltarLoRetenido, PAUSA_DE_LA_PISTOLA_MS)
    }
    const alBuscador = (codigo: string) => {
      const input = buscador.current
      if (!input || input.disabled) return
      input.focus()
      escribirEn(input, codigo)
      // El Enter del buscador lee lo escrito: se espera a que React lo tenga.
      setTimeout(() => alLeer.current(), 0)
    }

    function onKeyDown(e: KeyboardEvent) {
      const input = buscador.current
      const destino = e.target instanceof Element ? e.target : null
      if (!input || destino === input) return
      const conModificador = e.ctrlKey || e.metaKey || e.altKey
      const hayVentanaEncima = document.querySelector('[role="dialog"]') !== null
      const enUnCampo = esCampo(destino)

      if (enUnCampo && !conModificador && !hayVentanaEncima && destino.closest(`[${ATRIBUTO_PISTOLA_AL_BUSCADOR}]`)) {
        // Lo retenido es de otro campo (cambió el foco a mitad de camino): se suelta allá.
        if (campo.current !== destino && estado.current.retenido !== '') soltarLoRetenido()
        campo.current = destino
        // La hora en que se generó la tecla, no la de ahora: con el equipo
        // ocupado los eventos se atienden tarde y la pistola parecería lenta.
        const r = teclaEnUnCampo(estado.current, e.key, e.timeStamp)
        estado.current = r.estado
        switch (r.hacer.tipo) {
          case 'retener':
            e.preventDefault()
            esperar()
            return
          case 'al-buscador':
            if (espera.current !== null) clearTimeout(espera.current)
            e.preventDefault()
            e.stopPropagation()
            alBuscador(r.hacer.codigo)
            return
          case 'soltar':
            escribirEn(destino, r.hacer.texto)
            // Si la tecla es de código quedó esperando su turno; si no, sigue.
            if (esTeclaDeCodigo(e.key)) {
              e.preventDefault()
              esperar()
              return
            }
            break
          case 'pasar':
            break
        }
        // Enter en Descuento o en "Paga con" termina con ese campo: de vuelta al buscador.
        if (e.key === 'Enter') setTimeout(() => buscador.current?.focus(), 0)
        return
      }

      if (vaAlBuscadorSinCampo({ tecla: e.key, conModificador, enUnCampo, hayVentanaEncima }) && !input.disabled) {
        e.preventDefault()
        input.focus()
        escribirEn(input, e.key)
      }
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      if (espera.current !== null) clearTimeout(espera.current)
    }
  }, [activo, buscador])
}
