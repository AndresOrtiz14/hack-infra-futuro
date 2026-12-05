import type { AdicionalesDelNegocio } from '../api/sucursales'
import { MAXIMO_POR_ADICIONAL } from './plan-y-cobro'

/**
 * ENCENDER ADICIONALES A MANO DESDE LA CONSOLA (29-11-2026, #157 de la lista).
 *
 * Quien no tiene suscripción con tarjeta (el minimarket que paga por
 * transferencia) no puede comprarlos desde Mi plan: la compra cobra la
 * diferencia en la tarjeta. La consola ya podía dejárselos sin cobrar, pero no
 * tenía el botón. Esto es lo que el diálogo necesita para no equivocarse.
 */

export type CampoDeAdicional = keyof AdicionalesDelNegocio

/** Lo que se escribe en el diálogo, tal cual, antes de saber si sirve. */
export type AdicionalesEscritos = Record<CampoDeAdicional, string>

export const CAMPOS_DE_ADICIONALES: ReadonlyArray<{ clave: CampoDeAdicional; nombre: string }> = [
  { clave: 'sucursales', nombre: 'Sucursales, con 2 personas cada una' },
  { clave: 'usuarios', nombre: 'Personas sueltas' },
  { clave: 'packs', nombre: 'Packs de 3 personas' },
]

/** Con lo que arranca el diálogo: lo que tiene hoy, o ceros si el servidor no lo dijo. */
export function adicionalesParaEscribir(actuales: AdicionalesDelNegocio | null | undefined): AdicionalesEscritos {
  return {
    sucursales: String(actuales?.sucursales ?? 0),
    usuarios: String(actuales?.usuarios ?? 0),
    packs: String(actuales?.packs ?? 0),
  }
}

/**
 * Los tres números listos para mandar, o `null` si alguno no sirve: entero,
 * de 0 a 999 (lo que acepta el servidor). Vacío cuenta como 0.
 */
export function adicionalesParaMandar(escritos: AdicionalesEscritos): AdicionalesDelNegocio | null {
  const leer = (texto: string): number | null => {
    const limpio = texto.trim()
    if (limpio === '') return 0
    if (!/^\d+$/.test(limpio)) return null
    const n = Number(limpio)
    return n <= MAXIMO_POR_ADICIONAL ? n : null
  }
  const sucursales = leer(escritos.sucursales)
  const usuarios = leer(escritos.usuarios)
  const packs = leer(escritos.packs)
  if (sucursales === null || usuarios === null || packs === null) return null
  return { sucursales, usuarios, packs }
}

/** ¿Cambia algo respecto de lo que tiene? Sin saber lo de hoy, siempre puede cambiar. */
export function cambianLosAdicionales(
  actuales: AdicionalesDelNegocio | null | undefined,
  nuevos: AdicionalesDelNegocio,
): boolean {
  if (actuales === null || actuales === undefined) return true
  return actuales.sucursales !== nuevos.sucursales || actuales.usuarios !== nuevos.usuarios || actuales.packs !== nuevos.packs
}
