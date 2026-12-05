/**
 * ¿ESTE NEGOCIO EMITE AL SII?
 *
 * La pregunta es POR NEGOCIO y no por instalación, y eso no es un detalle de
 * arquitectura: es el modelo de venta. Cada cliente compra su certificado y sus
 * folios cuando puede, así que en cualquier momento conviven negocios que ya
 * emiten con negocios que todavía no.
 *
 * Antes el único interruptor era una variable del servidor. Encenderla ponía a
 * emitir a TODOS: a los que compraron y a los que no, que no tienen certificado
 * ni folios. Esos últimos habrían llenado el outbox de reintentos que no podían
 * salir bien nunca, y su dueño habría visto errores de un trámite que jamás
 * hizo.
 *
 * Ahora son dos llaves y hacen falta las dos: la de la plataforma (que exista
 * servicio contratado) y la del negocio (que ESTE cliente lo tenga encendido).
 */
export abstract class EmisionDelNegocioPort {
  /** `true` solo si el negocio activo tiene encendida la emisión electrónica. */
  abstract estaEncendida(): Promise<boolean>;
}
