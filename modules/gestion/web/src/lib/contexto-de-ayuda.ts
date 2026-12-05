import { tokens } from '../api/client'
import { empresaDelSubdominio } from '../api/config'
import type { ContextoDeAyuda } from './soporte'

/** Lo que se sabe de dónde está parada la persona cuando pide ayuda. */
export interface DondeEsta {
  /** El nombre del negocio con que entró. */
  negocio?: string | null
  /** El subdominio de la barra del navegador, si entró por la dirección de su negocio. */
  subdominioDeLaDireccion?: string | null
  /** El último negocio con que se entró en este equipo. */
  subdominioRecordado?: string | null
  pantalla?: string | null
  usuario?: string | null
}

/**
 * JUNTA LO QUE SIRVE PARA AYUDAR SIN PREGUNTAR DE VUELTA.
 *
 * Lo vacío no va: un "Negocio:" sin nada al lado, en el correo que nos llega,
 * se lee como un error del sistema. La dirección de la barra manda sobre la
 * recordada, porque la recordada puede ser de otro negocio que se abrió antes
 * en el mismo computador.
 */
export function armarContextoDeAyuda(donde: DondeEsta): ContextoDeAyuda {
  const limpio = (valor?: string | null) => (valor && valor.trim() !== '' ? valor.trim() : undefined)
  return {
    negocio: limpio(donde.negocio),
    subdominio: limpio(donde.subdominioDeLaDireccion) ?? limpio(donde.subdominioRecordado),
    pantalla: limpio(donde.pantalla),
    usuario: limpio(donde.usuario),
  }
}

/**
 * Lo mismo, leído del navegador. No usa React a propósito: lo necesitan también
 * los avisos de error, que se dibujan fuera de cualquier pantalla.
 */
export function contextoDeAyudaActual(
  extra: { pantalla?: string; usuario?: string | null } = {},
): ContextoDeAyuda {
  let negocio: string | null = null
  let recordado: string | null = null
  try {
    negocio = tokens.tenant
    recordado = localStorage.getItem('gestio.ultima.empresa')
  } catch {
    /* sin almacenamiento, va lo que se sepa */
  }
  const { pathname = '', search = '', hash = '' } = window.location ?? {}
  return armarContextoDeAyuda({
    negocio,
    subdominioDeLaDireccion: empresaDelSubdominio(),
    subdominioRecordado: recordado,
    pantalla: extra.pantalla ?? `${pathname}${search}${hash}`,
    usuario: extra.usuario,
  })
}
