/**
 * LO QUE LA PANTALLA DE ENTRAR DICE CUANDO SE LLEGA DESDE OTRA.
 *
 * Viaja en el estado de la navegación y no en la dirección: un `?aviso=` se
 * copia, se guarda en favoritos y vuelve a aparecer semanas después, diciendo
 * "listo" sobre algo que ya nadie recuerda haber hecho.
 */
export interface EstadoAlEntrar {
  aviso: 'clave-nueva'
}

/** El estado con que se manda a entrar a quien acaba de poner su clave nueva. */
export function trasPonerClaveNueva(): EstadoAlEntrar {
  return { aviso: 'clave-nueva' }
}

/**
 * El texto del aviso, o `null` si no hay. Lo que llega es `unknown` porque el
 * estado de la navegación lo puede poner cualquier pantalla, o nadie.
 */
export function avisoAlEntrar(estado: unknown): string | null {
  if (typeof estado !== 'object' || estado === null) return null
  const aviso = (estado as { aviso?: unknown }).aviso
  if (aviso === 'clave-nueva') return 'Listo, entra con tu clave nueva.'
  return null
}

/**
 * LA SESIÓN QUE SE CERRÓ SOLA.
 *
 * La sesión se alarga con el uso, pero si alguien pasa siete días sin entrar
 * (o le cambiaron la clave) la renovación vence, y el sistema lo manda a entrar
 * con una recarga completa de la página: el estado de la navegación no
 * sobrevive a eso. Así que la marca va en el almacenamiento de la pestaña, se
 * lee una vez y se borra. Sin esto caía en "Hola de nuevo" sin saber por qué.
 */
const LLAVE_SESION_CERRADA = 'gestio.aviso.sesion-cerrada'

type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function almacenDeLaPestana(): Almacen | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

const SESION_CERRADA = 'Por seguridad se cerró tu sesión: pasaron varios días sin entrar o cambió tu clave. Entra de nuevo.'

/**
 * La deja anotada `api/client` justo antes de mandar a entrar, solo si había
 * una sesión. `mensaje` es lo que dijo el servidor al negarse a renovarla.
 */
export function anotarSesionCerrada(almacen: Almacen | null = almacenDeLaPestana(), mensaje?: string): void {
  try {
    almacen?.setItem(LLAVE_SESION_CERRADA, mensaje !== undefined && mensaje.trim() !== '' ? mensaje : '1')
  } catch {
    /* sin almacenamiento, se entra igual; solo no se explica */
  }
}

/**
 * El texto para la pantalla de entrar, una sola vez: al leerlo se borra.
 *
 * SI EL SERVIDOR DIJO POR QUÉ, VA ESO. "Tu clave cambió. Vuelve a entrar con
 * la nueva." le explica al que tenía la sesión abierta en otro equipo qué
 * pasó, mucho mejor que el genérico. Solo las frases escritas para la persona
 * (las que le dicen que vuelva a entrar); un "Refresh token inválido" no le
 * dice nada a nadie y queda el genérico.
 */
export function tomarAvisoDeSesionCerrada(almacen: Almacen | null = almacenDeLaPestana()): string | null {
  let guardado: string | null | undefined
  try {
    guardado = almacen?.getItem(LLAVE_SESION_CERRADA)
    if (guardado === null || guardado === undefined) return null
    almacen?.removeItem(LLAVE_SESION_CERRADA)
  } catch {
    return null
  }
  return /vuelve a entrar/i.test(guardado) ? guardado : SESION_CERRADA
}
