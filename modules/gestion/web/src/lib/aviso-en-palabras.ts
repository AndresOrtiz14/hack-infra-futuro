/**
 * LOS AVISOS DEL SISTEMA, EN PALABRAS DEL NEGOCIO.
 *
 * Cuando una tarea de fondo falla diez veces, el backend deja un aviso escrito
 * para el programador: `El sistema intentó completar "comprobante.emitido" 10
 * veces y no pudo: No hay un CAF vigente para el tipo de DTE 39 Revisa la causa
 * y reinténtalo desde la bandeja de tareas fracasadas.` En la auditoría del
 * 16-10 fue de lo peor del sistema: tres palabras que el comerciante no conoce
 * (CAF, DTE, comprobante.emitido) y una bandeja que no existe en su menú.
 *
 * Acá se traduce lo que se reconoce y se le dice qué hacer y dónde. Lo que no
 * se reconoce no se muestra crudo: se dice que algo no se terminó y a quién
 * escribirle. Se traduce en la pantalla, y no solo en el backend, porque los
 * avisos que ya están guardados en la base siguen escritos a la antigua.
 */

import type { NombreIcono } from '../components/Icono'
import { CORREO_DE_SOPORTE } from './soporte'

export type AvisoEnPalabras = {
  titulo: string
  mensaje: string
  /** A dónde ir a arreglarlo, si hay un lugar. */
  enlace?: { to: string; texto: string }
  /** El ícono junto al título, para los avisos que piden hacer algo. */
  icono?: NombreIcono
}

/** Donde está "Volver a consultar": la lista del Resumen (`EnviosSinRespuesta`). */
export const ENLACE_A_LOS_ENVIOS_SIN_RESPUESTA = '/#envios-sin-respuesta'

/** El título del aviso `envio_sin_veredicto` cuando el SII sí contestó y hay que revisarlo (R1.5). */
export const TITULO_ENVIO_PARA_REVISAR = 'Hay que revisar un envío al SII'

const FRACASO = /^El sistema intentó completar "([^"]+)" (\d+) (?:vez|veces) y no pudo: ([\s\S]*?)\s*Revisa la causa y reinténtalo desde la bandeja de tareas fracasadas\.?\s*$/

const PRUEBA_VENCIDA = /^El trial venció el ([0-9-]+)\.?$/

/** El nombre del papel por su código del SII, en singular. */
const PAPEL: Record<string, string> = {
  '33': 'una factura',
  '34': 'una factura exenta',
  '39': 'una boleta',
  '41': 'una boleta exenta',
  '52': 'una guía de despacho',
  '56': 'una nota de débito',
  '61': 'una nota de crédito',
}

function papelDel(motivo: string): string {
  const codigo = /DTE\s*(\d{2})/i.exec(motivo)?.[1]
  return (codigo && PAPEL[codigo]) || 'un documento'
}

function conMayuscula(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

export function avisoEnPalabras(aviso: { titulo: string; mensaje: string; tipo?: string }): AvisoEnPalabras {
  /**
   * EL SII RECIBIÓ UN ENVÍO Y NO CONTESTÓ (F4.4 del 01-12): el sistema dejó de
   * preguntar solo y hay que tocar "Volver a consultar", que está en el
   * Resumen. Se reconoce por el tipo; por el título también, por si el aviso
   * llega sin tipo.
   */
  /**
   * EL SII SÍ CONTESTÓ Y EL ENVÍO QUEDÓ PARA REVISIÓN (R1.5): mismo tipo, otro
   * título. "Volver a consultar" traería la misma respuesta; se va a revisarlo.
   */
  if (aviso.titulo === TITULO_ENVIO_PARA_REVISAR) {
    return {
      titulo: aviso.titulo,
      mensaje: aviso.mensaje,
      enlace: { to: ENLACE_A_LOS_ENVIOS_SIN_RESPUESTA, texto: 'Revisar el envío' },
      icono: 'alerta',
    }
  }

  if (aviso.tipo === 'envio_sin_veredicto' || aviso.titulo === 'El SII no ha dicho si aceptó un envío') {
    return {
      titulo: aviso.titulo,
      mensaje: aviso.mensaje,
      enlace: { to: ENLACE_A_LOS_ENVIOS_SIN_RESPUESTA, texto: 'Volver a consultar' },
      icono: 'alerta',
    }
  }

  /**
   * DESDE EL 18-10 EL SERVIDOR YA ESCRIBE EN PALABRAS DEL NEGOCIO estos avisos
   * (folios, certificado, fin de la prueba). El texto queda como viene; acá
   * solo se le agrega a dónde ir, que el servidor no sabe dibujar. Los avisos
   * viejos, ya guardados con el texto técnico, se siguen traduciendo abajo.
   */
  if (/no salió al SII: se acabaron los folios$/.test(aviso.titulo)) {
    return { titulo: aviso.titulo, mensaje: aviso.mensaje, enlace: { to: '/configuracion#sii', texto: 'Ir a pedir folios' } }
  }
  if (/no salió al SII: revisa el certificado digital$/.test(aviso.titulo)) {
    return { titulo: aviso.titulo, mensaje: aviso.mensaje, enlace: { to: '/configuracion#sii', texto: 'Ir al certificado' } }
  }
  if (aviso.titulo === 'Un envío al SII quedó sin respuesta') {
    return { titulo: aviso.titulo, mensaje: aviso.mensaje, enlace: { to: '/', texto: 'Revisar con el SII' } }
  }
  // El día antes, los encargos que se retiran mañana (24-10-2026).
  if (/^Mañana se retira/.test(aviso.titulo)) {
    return { titulo: aviso.titulo, mensaje: aviso.mensaje, enlace: { to: '/encargos', texto: 'Ver los encargos' } }
  }
  if (aviso.titulo === 'Se terminó tu prueba gratis') {
    return { titulo: aviso.titulo, mensaje: aviso.mensaje, enlace: { to: '/configuracion#plan', texto: 'Elegir mi plan' } }
  }

  /** El aviso viejo de fin de la prueba llega con "trial", en inglés, y sin decir qué hacer. */
  const finDePrueba = PRUEBA_VENCIDA.exec(aviso.mensaje)
  if (finDePrueba) {
    return {
      titulo: 'Se terminó tu prueba gratis',
      mensaje: `Tu prueba venció el ${finDePrueba[1]}. Para seguir vendiendo, elige tu plan.`,
      enlace: { to: '/configuracion#plan', texto: 'Elegir mi plan' },
    }
  }

  const fracaso = FRACASO.exec(aviso.mensaje)
  if (!fracaso) return { titulo: aviso.titulo, mensaje: aviso.mensaje }

  const intentos = Number(fracaso[2])
  const motivo = fracaso[3]
  const papel = papelDel(motivo)

  if (/\bCAF\b|folio/i.test(motivo)) {
    return {
      titulo: `${conMayuscula(papel)} no salió al SII: se acabaron los folios`,
      mensaje:
        // DECÍA "PARA QUE LAS PRÓXIMAS VENTAS SALGAN", y se leía que esta se
        // había perdido. No: se emite desde Mis ventas apenas hay folios. El
        // mismo texto que el servidor (`avisoDeTareaFracasada`).
        'La venta quedó guardada y cobrada, pero sin su documento electrónico. ' +
        'Carga folios nuevos y después emítela en Mis ventas con "Emitir la boleta ahora": ' +
        'no se pierde. Las ventas que vengan saldrán solas con su documento.',
      enlace: { to: '/configuracion#sii', texto: 'Ir a pedir folios' },
    }
  }
  if (/certificado/i.test(motivo)) {
    return {
      titulo: `${conMayuscula(papel)} no salió al SII: revisa el certificado digital`,
      mensaje:
        'La venta quedó guardada y cobrada, pero sin su documento electrónico: el certificado digital no está subido o venció. Súbelo de nuevo.',
      enlace: { to: '/configuracion#sii', texto: 'Ir al certificado' },
    }
  }
  return {
    titulo: 'Algo no se terminó de guardar',
    mensaje:
      `El sistema lo intentó ${intentos} ${intentos === 1 ? 'vez' : 'veces'} y no pudo. ` +
      `Si vuelve a pasar, escríbenos a ${CORREO_DE_SOPORTE} y lo revisamos contigo.`,
  }
}

/**
 * EL MISMO AVISO, UNA SOLA VEZ.
 *
 * Una tarea que falla cada pocos minutos deja un aviso por cada vuelta, y la
 * campana mostraba el mismo texto dos, cinco, diez veces seguidas. Se juntan
 * los que dicen exactamente lo mismo (después de traducirlos), y "Listo" los
 * marca leídos todos juntos.
 */
export function juntarRepetidos<T extends { id: string }>(
  avisos: T[],
  texto: (a: T) => AvisoEnPalabras,
): { aviso: T; palabras: AvisoEnPalabras; ids: string[] }[] {
  const grupos = new Map<string, { aviso: T; palabras: AvisoEnPalabras; ids: string[] }>()
  for (const a of avisos) {
    const palabras = texto(a)
    const clave = `${palabras.titulo}\n${palabras.mensaje}`
    const grupo = grupos.get(clave)
    if (grupo) grupo.ids.push(a.id)
    else grupos.set(clave, { aviso: a, palabras, ids: [a.id] })
  }
  return [...grupos.values()]
}
