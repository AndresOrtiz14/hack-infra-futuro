/**
 * QUÉ PUEDE HACER UNA PERSONA, ELEGIDO AL CREARLA.
 *
 * El formulario de crear usuario no mandaba módulos y el servidor los dejaba
 * vacíos: el empleado entraba y veía "Todavía no tienes acceso a ninguna
 * sección", y el dueño tenía que descubrir que existía "Permisos" y marcar una
 * por una las secciones de una lista de treinta.
 *
 * Ahora se elige un perfil y se traduce a las claves reales del catálogo del
 * servidor (las mismas que reparte `modulosOtorgables()`), que se mandan en el
 * mismo `POST /usuarios`. Vive en `lib` para que la traducción tenga tests: un
 * error acá es un cajero que no puede cobrar, o uno que ve la configuración.
 */

export type Perfil = 'vender' | 'encargado' | 'administrador' | 'a_mano'

export const PERFILES: ReadonlyArray<{ id: Perfil; nombre: string; detalle: string }> = [
  { id: 'vender', nombre: 'Vender y cobrar', detalle: 'El punto de venta, la caja y los clientes.' },
  { id: 'encargado', nombre: 'Encargado', detalle: 'Todo, menos la configuración y los usuarios.' },
  { id: 'administrador', nombre: 'Administrador', detalle: 'Todo, también la configuración y los usuarios.' },
  { id: 'a_mano', nombre: 'Elegir a mano', detalle: 'Marcas tú las secciones a las que entra.' },
]

/**
 * VENDER Y COBRAR: el punto de venta (`ventas`), la caja (`tesoreria`) y los
 * clientes. Sin el Resumen a propósito: tiene la plata del mes, y sin él la
 * persona entra directo al punto de venta.
 */
const PARA_VENDER_Y_COBRAR = ['ventas', 'tesoreria', 'clientes']

/**
 * Lo que en algunos negocios ES vender y cobrar, y se suma solo si el negocio lo
 * tiene encendido: en el almacén se cobra lo fiado y en la panadería se cobra
 * el abono del encargo. En un negocio
 * que no los usa no se otorgan, para que "Permisos" no muestre marcadas
 * secciones que ese negocio ni tiene.
 */
const PARA_VENDER_SEGUN_EL_RUBRO = ['cuenta_corriente', 'encargos']

/**
 * Lo que el encargado no recibe. `config` es Configuración y Usuarios (cuelgan
 * del mismo módulo). `fiscal` también es configuración: su pantalla es la
 * pestaña SII, y en el servidor abre los datos del emisor, el certificado, los
 * folios y reemitir documentos con folio nuevo, que no se deshace.
 */
const SOLO_DEL_ADMINISTRADOR = ['config', 'fiscal']

export interface PermisosDelPerfil {
  esAdmin: boolean
  /** Claves de módulo para `POST /usuarios`. Vacío para el administrador: ya entra a todo. */
  modulos: string[]
}

/**
 * Las claves que se mandan para cada perfil.
 *
 * @param catalogo las claves que el servidor OFRECE (`modulosOtorgables()`). Se
 *   manda solo lo que está ahí: una clave que no conoce hace fallar la creación
 *   entera (las claves de antes del 24-10-2026 el servidor las traduce), y no
 *   trae lo que está en construcción salvo que el negocio ya lo tenga encendido.
 *   Por eso ningún perfil es una lista fija: todo sale de lo que llegó.
 * @param encendidosDelNegocio lo que el negocio tiene encendido, o `undefined`
 *   si no se sabe (entonces no se suma nada del rubro).
 * @param elegidos lo marcado a mano, para "Elegir a mano".
 */
export function permisosDelPerfil(
  perfil: Perfil,
  catalogo: readonly string[],
  encendidosDelNegocio?: readonly string[],
  elegidos: readonly string[] = [],
): PermisosDelPerfil {
  const existe = (clave: string) => catalogo.includes(clave)
  switch (perfil) {
    case 'administrador':
      return { esAdmin: true, modulos: [] }
    case 'encargado':
      return { esAdmin: false, modulos: catalogo.filter((c) => !SOLO_DEL_ADMINISTRADOR.includes(c)) }
    case 'vender':
      return {
        esAdmin: false,
        modulos: [
          ...PARA_VENDER_Y_COBRAR.filter(existe),
          ...PARA_VENDER_SEGUN_EL_RUBRO.filter((c) => existe(c) && (encendidosDelNegocio ?? []).includes(c)),
        ],
      }
    case 'a_mano':
      return { esAdmin: false, modulos: [...new Set(elegidos)].filter(existe) }
  }
}

/**
 * LO QUE ES DEL NEGOCIO Y NO DE LA PERSONA. Estas claves están en el catálogo,
 * pero ni el servidor ni las pantallas las miran por usuario: solo si el
 * negocio las tiene encendidas. Una casilla que no cambia nada confunde: el
 * dueño la desmarca y el cajero sigue viendo lo mismo. Si alguna pasa a mirarse
 * por persona, se saca de acá.
 *
 * Con el catálogo nuevo (24-10-2026) quedan solo los Envases: la caja con banco
 * es un ajuste de la Caja, la merma es parte de Stock, y comprar por bulto,
 * vender por pack y el horario del alcohol salieron.
 */
export const SIN_EFECTO_POR_PERSONA: readonly string[] = ['envases_retornables']

/**
 * Las secciones que se ofrecen al crear a mano y en "Permisos": las que el
 * negocio tiene encendidas y que de verdad cambian algo por persona. Las
 * apagadas no se ven en ninguna parte, así que ofrecerlas es ruido. Si no se
 * sabe qué tiene encendido, van todas las que cambian algo.
 */
export function seccionesParaElegir<T extends { clave: string }>(
  catalogo: readonly T[],
  encendidosDelNegocio?: readonly string[],
): T[] {
  return catalogo.filter(
    (m) =>
      !SIN_EFECTO_POR_PERSONA.includes(m.clave) &&
      (encendidosDelNegocio === undefined || encendidosDelNegocio.includes(m.clave)),
  )
}

/**
 * EL PERFIL DE CADA PERSONA, EN LA LISTA. La fila decía "Administrador" o
 * "Usuario", y "Usuario" no dice nada: se elige un perfil al crearla y la lista
 * tiene que repetir ese mismo nombre. El servidor no guarda el perfil, guarda
 * las secciones, así que se deduce de ellas:
 *
 * - Vender y cobrar: tiene lo de vender y cobrar, y nada fuera de eso (lo del
 *   rubro cuenta como vender).
 * - Encargado: todo lo que el negocio usa, menos la configuración y el SII.
 * - Lo demás se dice como es: "Permisos a mano".
 *
 * Lo que no cambia nada por persona no se mira, porque no distingue a nadie.
 *
 * @returns el nombre que se muestra, o vacío si todavía no llegó el catálogo
 *   (sin él no se sabe qué es "todo") y no es administrador.
 */
export function perfilDelUsuario(
  usuario: { esAdmin: boolean; modulosPermitidos: readonly string[] },
  catalogo: readonly string[] | null,
  encendidosDelNegocio?: readonly string[],
): string {
  if (usuario.esAdmin) return 'Administrador'
  if (catalogo === null) return ''
  const suyas = usuario.modulosPermitidos.filter((m) => !SIN_EFECTO_POR_PERSONA.includes(m))
  const deVender = [...PARA_VENDER_Y_COBRAR, ...PARA_VENDER_SEGUN_EL_RUBRO]
  const tieneLoDeVender = PARA_VENDER_Y_COBRAR.filter((c) => catalogo.includes(c)).every((c) => suyas.includes(c))
  if (suyas.length > 0 && tieneLoDeVender && suyas.every((m) => deVender.includes(m))) return 'Vender y cobrar'
  const todoMenosLoDelAdministrador = seccionesParaElegir(
    catalogo.map((clave) => ({ clave })),
    encendidosDelNegocio,
  )
    .map((m) => m.clave)
    .filter((c) => !SOLO_DEL_ADMINISTRADOR.includes(c))
  if (
    todoMenosLoDelAdministrador.length > 0 &&
    !suyas.some((m) => SOLO_DEL_ADMINISTRADOR.includes(m)) &&
    todoMenosLoDelAdministrador.every((c) => suyas.includes(c))
  ) {
    return 'Encargado'
  }
  return 'Permisos a mano'
}

/**
 * LO QUE EL DUEÑO LE PASA A LA PERSONA para que entre sola: la dirección, su
 * usuario y la clave. La clave se muestra solo esta vez, así que el texto se
 * arma para copiarlo y mandarlo de una.
 */
export function datosParaPasarle(datos: {
  nombre: string
  direccion: string
  usuario: string
  clave: string
}): string {
  // Con el primer nombre, como se le escribe a alguien del equipo.
  const [primerNombre] = datos.nombre.trim().split(/\s+/)
  return [
    `Hola${primerNombre ? ` ${primerNombre}` : ''}, estos son tus datos para entrar a HiGestio:`,
    `Dirección: ${datos.direccion}`,
    `Usuario: ${datos.usuario}`,
    `Clave: ${datos.clave}`,
    'Cuando entres, cámbiala en tu nombre, arriba a la derecha, en "Cambiar mi clave".',
  ].join('\n')
}

/**
 * PARTIR DE UN PERFIL EN "PERMISOS". La lista de casillas era larga y había que
 * marcarlas una por una; ahora se parte de un perfil (o de todo, o de nada) y
 * se ajusta lo que sobre o falte.
 *
 * Solo se tocan las casillas que se ven: lo que no se muestra (lo apagado en
 * el negocio, lo que no cambia nada por persona) queda como estaba, igual que
 * al guardar a mano, que manda solo la diferencia.
 *
 * SALVO EL ENCARGADO (29-11-2026, #155 de la lista): `tambienLasQueNoSeVen`
 * marca además lo del perfil que hoy está apagado. El encargado es "todo menos
 * la configuración", y quien pasaba a Encargado desde Permisos recibía solo lo
 * encendido ese día: lo que el negocio encendía después no le aparecía, y al
 * administrador sí. Así queda igual que el encargado creado de cero, que ya
 * nacía con todo el catálogo.
 *
 * Y AL BAJAR DE PERFIL SE SACAN (hallazgo I de la revisión del 30-11).
 * `sacarDeLasQueNoSeVen` son las claves ocultas que este punto de partida
 * saca si no las elige: quien pasaba de Encargado a "Vender y cobrar" (o a
 * Ninguno) se quedaba con los permisos de los módulos apagados, escondidos, y
 * los recibía si el negocio los encendía después.
 *
 * @param marcados lo marcado ahora, incluidas las claves que no se ven.
 * @param visibles las claves de las casillas que se muestran.
 * @param elegidas las que tienen que quedar marcadas entre las visibles.
 */
export function partirDe(
  marcados: readonly string[],
  visibles: readonly string[],
  elegidas: readonly string[],
  {
    tambienLasQueNoSeVen = false,
    sacarDeLasQueNoSeVen = [],
  }: { tambienLasQueNoSeVen?: boolean; sacarDeLasQueNoSeVen?: readonly string[] } = {},
): string[] {
  const ocultas = marcados.filter(
    (m) => !visibles.includes(m) && (elegidas.includes(m) || !sacarDeLasQueNoSeVen.includes(m)),
  )
  const ocultasDelPerfil = tambienLasQueNoSeVen
    ? elegidas.filter((e) => !visibles.includes(e) && !ocultas.includes(e))
    : []
  return [...ocultas, ...ocultasDelPerfil, ...visibles.filter((v) => elegidas.includes(v))]
}

/** ¿Las casillas visibles están marcadas justo como pide este punto de partida? */
export function calzaCon(
  marcados: readonly string[],
  visibles: readonly string[],
  elegidas: readonly string[],
): boolean {
  return visibles.every((v) => marcados.includes(v) === elegidas.includes(v))
}
