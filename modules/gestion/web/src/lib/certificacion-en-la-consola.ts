import type { Certificacion, PasoDeCertificacion } from '../api/certificacion'
import { PASOS_DE_LA_GUIA } from './certificacion'

/**
 * LA CERTIFICACIÓN CONTADA PARA EL EQUIPO DE HIGESTIO.
 *
 * La guía de `lib/certificacion` le habla al dueño ("Pide los documentos de
 * prueba", "Lo haces tú"). En la consola la lee el equipo, que mira el negocio desde
 * afuera, y ahí esas frases se leían raras ("Postula", ¿quién?) y con jerga del
 * SII: "set", "emitir el set", "reporte de folios" (auditoría de comodidad,
 * 18-10-2026, nota 7). Acá van los mismos ocho pasos dichos en tercera persona
 * y con palabras claras, y lo que hace cada botón en una línea.
 *
 * El orden y el estado de cada paso siguen saliendo de `PASOS_DE_LA_GUIA` y
 * `estadoDelPaso`: esto solo cambia cómo se nombran.
 */

/** Quién hace el paso, dicho desde la consola. */
type QuienEnLaConsola = 'El dueño' | 'Nosotros' | 'El SII' | 'El dueño o nosotros'

export const PASOS_EN_LA_CONSOLA: Record<PasoDeCertificacion, { titulo: string; quien: QuienEnLaConsola }> = {
  postulado: { titulo: 'Postular al ambiente de pruebas del SII', quien: 'El dueño' },
  set_pedido: { titulo: 'Pedir al SII los documentos de prueba', quien: 'El dueño' },
  folios_de_prueba: { titulo: 'Cargar los folios de prueba', quien: 'El dueño o nosotros' },
  set_emitido: { titulo: 'Mandar los documentos de prueba al SII', quien: 'Nosotros' },
  revision_pedida: { titulo: 'Informar el envío en el SII', quien: 'El dueño' },
  set_aprobado: { titulo: 'Esperar el visto bueno del SII', quien: 'El SII' },
  declaracion: { titulo: 'Firmar la declaración de cumplimiento', quien: 'El dueño' },
  desafiliado: { titulo: 'Salir del sistema gratuito del SII', quien: 'El dueño' },
}

/** El nombre del paso en la consola; "Autorizado" cuando ya terminó. */
export function tituloEnLaConsola(paso: Certificacion['pasoActual']): string {
  if (paso === 'completa') return 'Autorizado'
  return PASOS_EN_LA_CONSOLA[paso]?.titulo ?? paso
}

/** "Paso 4 de 8", para decir en cuál va sin abrir la lista. */
export function enQuePasoVa(paso: Certificacion['pasoActual']): string {
  if (paso === 'completa') return 'Autorizado'
  const i = PASOS_DE_LA_GUIA.findIndex((p) => p.id === paso)
  return i < 0 ? tituloEnLaConsola(paso) : `Paso ${i + 1} de ${PASOS_DE_LA_GUIA.length}`
}

/**
 * LOS BOTONES DE LA CONSOLA, con lo que hace cada uno en una línea.
 *
 * El texto del botón es el verbo; la línea de abajo dice qué pasa al tocarlo y
 * cuándo conviene, que es lo que antes había que saber de memoria (volver a
 * mandar quema otros cinco folios de prueba, por ejemplo).
 */
export const ACCIONES_DE_LA_CONSOLA = {
  subirFolios: {
    boton: 'Subir el archivo de folios de prueba',
    queHace: 'El .xml que el dueño bajó del ambiente de pruebas del SII. Los folios de verdad se rechazan.',
  },
  mandarPruebas: {
    boton: 'Mandar los documentos de prueba',
    queHace: 'Arma las 5 boletas de prueba con los datos del negocio y las manda al SII. Usa 5 folios de prueba.',
  },
  mandarPruebasOtraVez: {
    boton: 'Mandarlos otra vez',
    queHace: 'Solo si el SII rechazó el envío anterior: arma 5 boletas nuevas y usa otros 5 folios de prueba.',
  },
  preguntar: {
    boton: 'Preguntar al SII cómo le fue',
  },
  mandarInforme: {
    boton: 'Mandar el informe de folios usados',
    queHace: 'Le dice al SII qué folios de prueba se usaron. Va una vez, después de un envío aceptado.',
  },
} as const
