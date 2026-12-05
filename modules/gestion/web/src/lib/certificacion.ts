import type { Certificacion, EnvioDelSet, PasoDeCertificacion, PasoMarcable } from '../api/certificacion'

/**
 * LA GUÍA PARA AUTORIZARSE ANTE EL SII (PRD de la certificación guiada, §3).
 *
 * Todo lo que la pantalla dice de cada paso vive acá, con las direcciones del
 * SII en un solo lugar: el SII cambia sus páginas, y cuando pase se arregla acá.
 */

export const ENLACES_DEL_SII = {
  postular: 'https://maullin.sii.cl/cvc_cgi/dte/pe_ingrut',
  pedirSet: 'https://www4.sii.cl/certBolElectDteInternet/?SET=1',
  foliosDePrueba: 'https://maullin.sii.cl/cvc_cgi/dte/of_solicita_folios',
  informarEnvio: 'https://www4.sii.cl/certBolElectDteInternet/?SET=2',
  declaracion: 'https://www4.sii.cl/certBolElectDteInternet/',
  desafiliarse: 'https://www1.sii.cl/cvc_cgi/dte/pf2_desinscripcionBoleta',
  modeloDeEmision: 'https://www4.sii.cl/actatributointernetui/#!/inicio',
} as const

/** Quién hace cada paso: el dueño en el sitio del SII, HiGestio, o el SII solo. */
export type QuienLoHace = 'tu' | 'higestio' | 'sii'

export interface PasoDeLaGuia {
  id: PasoDeCertificacion
  titulo: string
  quien: QuienLoHace
  /** Qué hacer, en frases cortas. */
  queHacer: string[]
  enlace?: { texto: string; url: string }
  /** El botón de "ya lo hice", en los que se marcan a mano. */
  boton?: string
}

export const PASOS_DE_LA_GUIA: PasoDeLaGuia[] = [
  {
    id: 'postulado',
    titulo: 'Postula al ambiente de pruebas del SII',
    quien: 'tu',
    queHacer: [
      'Entra con el RUT y la clave de la empresa. Lo hace el representante legal, con su certificado digital instalado en el computador.',
      'Cuando te pida el nombre del software, escribe HIGESTIO.',
      'Fíjate en el día en que postulas: las boletas de prueba van con esa fecha.',
    ],
    enlace: { texto: 'Postular en el SII', url: ENLACES_DEL_SII.postular },
    boton: 'Ya postulé',
  },
  {
    id: 'set_pedido',
    titulo: 'Pide los documentos de prueba',
    quien: 'tu',
    queHacer: [
      'Entra con tu clave y pide los documentos de prueba de boleta electrónica. El SII los llama "set de pruebas".',
      'Te llegan por correo. No tienes que hacer nada con ellos: esas boletas las emitimos nosotros.',
    ],
    enlace: { texto: 'Pedirlos en el SII', url: ENLACES_DEL_SII.pedirSet },
    boton: 'Ya lo pedí',
  },
  {
    id: 'folios_de_prueba',
    titulo: 'Baja los folios de prueba',
    quien: 'tu',
    queHacer: [
      'En el ambiente de pruebas del SII, pide folios de boleta electrónica (tipo 39). Con 20 alcanza y sobra.',
      'Descarga el archivo y súbelo acá. Solo sirven los de pruebas: si subes folios de verdad, se rechazan para no gastarlos.',
    ],
    enlace: { texto: 'Pedir folios de prueba', url: ENLACES_DEL_SII.foliosDePrueba },
  },
  {
    id: 'set_emitido',
    titulo: 'Mandamos los documentos de prueba',
    quien: 'higestio',
    queHacer: [
      'Emitimos las cinco boletas de prueba con tus datos y tu certificado, en el ambiente de pruebas: no tienen valor tributario.',
      'Acá vas a ver cuando el SII las reciba.',
    ],
  },
  {
    id: 'revision_pedida',
    titulo: 'Informa el envío al SII',
    quien: 'tu',
    queHacer: [
      'Entra con tu clave, pide la revisión de los documentos de prueba y escribe el número de seguimiento que aparece acá.',
    ],
    enlace: { texto: 'Informar el envío', url: ENLACES_DEL_SII.informarEnvio },
    boton: 'Ya lo informé',
  },
  {
    id: 'set_aprobado',
    titulo: 'Espera el visto bueno del SII',
    quien: 'sii',
    queHacer: [
      'El SII revisa los documentos de prueba y te manda un correo con el resultado. Puede tardar unos días.',
      'Cuando llegue el visto bueno, márcalo acá.',
    ],
    boton: 'El SII lo aprobó',
  },
  {
    id: 'declaracion',
    titulo: 'Firma la declaración de cumplimiento',
    quien: 'tu',
    queHacer: ['Entra con tu clave y firma la declaración. Con eso quedas autorizado desde el día 1 de este mes.'],
    enlace: { texto: 'Firmar la declaración', url: ENLACES_DEL_SII.declaracion },
    boton: 'Ya la firmé',
  },
  {
    id: 'desafiliado',
    titulo: 'Desafíliate del sistema gratuito del SII',
    quien: 'tu',
    queHacer: [
      'Mientras sigas en el portal gratuito del SII, el SII no le entrega folios a ningún otro sistema.',
      'Hazlo recién ahora: si te desafilias antes, te quedas sin poder emitir en el medio.',
    ],
    enlace: { texto: 'Desafiliarme', url: ENLACES_DEL_SII.desafiliarse },
    boton: 'Ya me desafilié',
  },
]

export const NOMBRE_DE_QUIEN: Record<QuienLoHace, string> = {
  tu: 'Lo haces tú',
  higestio: 'Lo hacemos nosotros',
  sii: 'Lo hace el SII',
}

export type EstadoDelPaso = 'hecho' | 'ahora' | 'despues' | 'no_aplica'

const ORDEN: PasoDeCertificacion[] = PASOS_DE_LA_GUIA.map((p) => p.id)

function estaHecho(c: Certificacion, paso: PasoDeCertificacion): boolean {
  switch (paso) {
    case 'postulado':
      return c.postuladoEl !== null
    case 'set_pedido':
      return c.setPedidoEl !== null
    case 'folios_de_prueba':
      return c.foliosDePrueba !== null
    case 'set_emitido':
      return c.envioAceptado !== null && c.reporte !== null
    case 'revision_pedida':
      return c.revisionPedidaEl !== null
    case 'set_aprobado':
      return c.aprobadoEl !== null
    case 'declaracion':
      return c.declaracionEl !== null
    case 'desafiliado':
      return c.desafiliadoEl !== null
  }
}

/**
 * EN QUÉ ESTÁ CADA PASO. El que toca lo dice el servidor (`pasoActual`); acá
 * solo se reparte el resto entre hechos y por venir. La desafiliación no aplica
 * al que contestó que no emite en el sistema gratuito.
 */
export function estadoDelPaso(c: Certificacion, paso: PasoDeCertificacion): EstadoDelPaso {
  if (paso === 'desafiliado' && c.usaSistemaGratuito === false) return 'no_aplica'
  if (c.pasoActual === paso) return 'ahora'
  if (c.pasoActual === 'completa') return 'hecho'
  // Después del que toca, nada cuenta como hecho aunque haya quedado algo de
  // un intento anterior: un envío nuevo, por ejemplo, invalida la revisión.
  if (ORDEN.indexOf(paso) > ORDEN.indexOf(c.pasoActual)) return 'despues'
  return estaHecho(c, paso) || ORDEN.indexOf(paso) < ORDEN.indexOf(c.pasoActual) ? 'hecho' : 'despues'
}

const MARCABLES: PasoMarcable[] = ['postulado', 'set_pedido', 'revision_pedida', 'set_aprobado', 'declaracion', 'desafiliado']

export function esMarcable(paso: PasoDeCertificacion): paso is PasoMarcable {
  return (MARCABLES as PasoDeCertificacion[]).includes(paso)
}

/**
 * EL PASO QUE SE PUEDE DESHACER: el marcado justo antes del que toca. Deshacer
 * más atrás dejaría la historia sin sentido, y el servidor igual lo rechaza.
 */
export function pasoQueSePuedeDeshacer(c: Certificacion): PasoMarcable | null {
  const hasta = c.pasoActual === 'completa' ? ORDEN.length : ORDEN.indexOf(c.pasoActual)
  for (let i = hasta - 1; i >= 0; i--) {
    const paso = ORDEN[i]
    if (estadoDelPaso(c, paso) === 'no_aplica') continue
    return esMarcable(paso) && estaHecho(c, paso) ? paso : null
  }
  return null
}

/** Lo que dijo el SII de un envío del set, en palabras. */
export function textoDelEnvio(envio: EnvioDelSet): { texto: string; tono: 'green' | 'amber' | 'red' | 'gray' } {
  if (envio.estado === null) return { texto: 'Enviado. Falta preguntarle al SII cómo le fue.', tono: 'gray' }
  if (envio.estado === 'EPR') {
    if ((envio.rechazados ?? 0) > 0) {
      return { texto: `El SII rechazó ${envio.rechazados} de las 5 boletas.`, tono: 'red' }
    }
    const reparos = envio.reparos ?? 0
    return {
      texto:
        reparos > 0
          ? `El SII recibió las 5 boletas, ${reparos === 1 ? 'una con reparo' : `${reparos} con reparos`}.`
          : 'El SII recibió las 5 boletas sin rechazos.',
      tono: 'green',
    }
  }
  if (['RCH', 'RFR', 'RSC', 'RCT'].includes(envio.estado)) {
    return { texto: `El SII rechazó el envío${envio.glosa ? `: ${envio.glosa}` : ''}.`, tono: 'red' }
  }
  return { texto: `El SII lo está revisando (${envio.glosa ?? envio.estado}).`, tono: 'amber' }
}

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
]

/** "desde el 1 de septiembre de 2026": la autorización rige desde el primer día del mes de la declaración. */
export function desdeCuandoAutorizado(declaracionEl: string): string {
  const fecha = new Date(declaracionEl)
  const enChile = new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', month: 'numeric', year: 'numeric' })
    .formatToParts(fecha)
    .reduce<Record<string, string>>((partes, p) => ({ ...partes, [p.type]: p.value }), {})
  return `desde el 1 de ${MESES[Number(enChile.month) - 1]} de ${enChile.year}`
}

/** Hoy en Chile, `AAAA-MM-DD`, para proponer la fecha de postulación. */
export function hoyEnChile(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(ahora)
}
