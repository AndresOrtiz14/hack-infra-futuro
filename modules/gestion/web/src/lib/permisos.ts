import type { Me } from '../api/types'

/**
 * A qué módulo pertenece cada pantalla. Es la misma tabla que usa el backend en
 * `@RequiereModulo`, del lado del navegador: acá sirve para no mostrar el ítem
 * ni dejar entrar por URL, allá para que el 403 sea de verdad.
 *
 * Esconder el menú NO es seguridad. Sin el guard del backend, cualquiera con el
 * token del cajero pega un `curl` y ve todo. Esto es comodidad: que nadie se
 * choque con pantallas que no le tocan.
 */
export const MODULO_POR_RUTA: Record<string, string> = {
  '/': 'dashboard',
  '/pos': 'ventas',
  '/ventas': 'ventas',
  '/productos': 'inventario',
  '/clientes': 'clientes',
  '/inventario': 'inventario',
  '/inventario/contar': 'inventario',
  // El traspaso lo abre Stock: el que recibe la mercadería en un local tiene
  // Stock, y el servidor acepta Stock o Traspaso entre locales.
  '/inventario/traspasos': 'inventario',
  '/caja': 'tesoreria',
  // El fiado tiene su propio módulo en el catálogo ('cuenta_corriente'). Iba
  // con 'tesoreria' de la mano del menú, y así apagar Fiado en Configuración
  // dejaba la pantalla igual de accesible por URL.
  '/fiado': 'cuenta_corriente',
  '/gastos': 'gastos',
  // Los proveedores son la otra cara de los gastos: quien maneja lo que sale
  // maneja a quién se le compra.
  '/proveedores': 'gastos',
  '/compras': 'gastos',
  // Los reportes son información de dueño, no herramienta de mostrador, y son
  // su propio módulo: con la clave 'dashboard' entraba cualquiera.
  '/reportes': 'reportes',
  // Los módulos de rubro se identifican por su propia clave, así el router y el
  // menú dicen lo mismo: si el negocio lo apagó, no se entra ni por URL.
  '/promociones': 'promociones',
  '/servicios': 'servicios_terceros',
  // Cambiar precios es parte de Stock desde el 24-10-2026, para todos.
  '/precio-del-dia': 'inventario',
  '/produccion': 'produccion',
  '/encargos': 'encargos',
  '/pedidos': 'pedidos',
  // Pedidos y Rutas son un solo módulo desde el 24-10-2026: "Pedidos y reparto".
  '/rutas': 'pedidos',
  // Las recetas exigen 'inventario' en el catálogo del backend, no las ventas:
  // el panadero carga recetas y no vende.
  '/recetas': 'recetas',
  '/notas-credito': 'notas_credito',
  // Las notas de débito son del mismo módulo que las de crédito (24-10-2026).
  '/notas-debito': 'notas_credito',
  // "Para el contador" tiene su pantalla desde que bajó a Inicio (24-10-2026).
  '/contador': 'libro_iva',
  '/despacho': 'remitos',
  '/bitacora': 'auditoria',
  '/usuarios': 'config',
  '/configuracion': 'config',
}

/**
 * LAS PANTALLAS QUE ABRE MÁS DE UN MÓDULO, igual que en el servidor.
 *
 * Productos y Cambiar precios son el catálogo con que se vende, no el stock:
 * el servidor los deja usar con Stock o con Configuración
 * (`@RequiereModulo('inventario', 'config')`, 24-10-2026). Acá pedían solo
 * Stock, y al negocio que lo apagó (el "Otro" del alta, la cafetería que no
 * cuenta botellas) se le iban del menú, Primeros pasos le escondía "Carga tus
 * productos" y el que eligió "Tengo un Excel" rebotaba al entrar a subirlo.
 * `config` no se puede apagar y la tiene el administrador, así que el cajero
 * sigue igual que antes: sin Stock otorgado no toca el catálogo.
 */
export const OTROS_MODULOS_DE_LA_RUTA: Record<string, readonly string[]> = {
  '/productos': ['config'],
  '/precio-del-dia': ['config'],
}

/**
 * LAS PANTALLAS QUE ABRE TAMBIÉN OTRO PERMISO, PERO SOLO SI EL NEGOCIO USA LA
 * SUYA (29-11-2026, #36 de la lista). Recargas se anota con el permiso de
 * Vender, así la cajera las anota sin recibir la administración (crear
 * servicios, pagarle a la compañía). A diferencia de `OTROS_MODULOS_DE_LA_RUTA`,
 * el negocio tiene que tener encendido el módulo de la pantalla: con Recargas
 * apagado no la ve nadie, aunque tenga Vender. Es la misma regla del servidor.
 */
export const TAMBIEN_ENTRA_CON: Record<string, readonly string[]> = {
  '/servicios': ['ventas'],
}

/** ¿Entra a esa pantalla por `TAMBIEN_ENTRA_CON`? */
export function entraConOtroPermiso(
  user: Me | null,
  ruta: string,
  modulosDelNegocio?: string[],
  modulo: string | undefined = MODULO_POR_RUTA[ruta],
): boolean {
  const otros = TAMBIEN_ENTRA_CON[ruta]
  if (modulo === undefined || otros === undefined) return false
  if (modulosDelNegocio !== undefined && !modulosDelNegocio.includes(modulo)) return false
  return otros.some((otro) => puedeVer(user, otro, modulosDelNegocio))
}

/** Todos los módulos que abren esa pantalla: el suyo y los de `OTROS_MODULOS_DE_LA_RUTA`. */
export function modulosDeLaRuta(ruta: string, modulo: string | undefined = MODULO_POR_RUTA[ruta]): string[] {
  if (modulo === undefined) return []
  return [modulo, ...(OTROS_MODULOS_DE_LA_RUTA[ruta] ?? [])]
}

/**
 * El admin ve todo; al resto, solo lo que le otorgaron.
 *
 * `modulosDelNegocio` es el otro filtro, y va ANTES que el permiso: si el
 * negocio apagó un módulo en Configuración, no lo ve nadie —ni el admin—,
 * porque no es una cuestión de permisos sino de qué usa este negocio.
 * `undefined` significa "todavía no cargó la configuración": ahí no se filtra,
 * para no esconder media app durante el primer render.
 */
export function puedeVer(
  user: Me | null,
  modulo: string,
  modulosDelNegocio?: string[],
): boolean {
  if (!user) return false
  if (modulosDelNegocio !== undefined && !modulosDelNegocio.includes(modulo)) return false
  return user.esAdmin || (user.modulos ?? []).includes(modulo)
}

/**
 * SI SE PUEDE OFRECER UN ATAJO A OTRA PANTALLA.
 *
 * Una pantalla que manda a otra tiene que preguntar por el módulo de LA
 * PANTALLA DE DESTINO, y esa correspondencia ya está escrita una vez en
 * `MODULO_POR_RUTA`. Escrita a mano en cada botón se equivoca: mirando el
 * módulo equivocado se ofrece la entrada a una pantalla apagada y el que la
 * toca rebota.
 *
 * Una ruta que no está en la tabla no se puede ofrecer: antes que mandar a
 * alguien a una pantalla a la que no va a poder entrar, no se muestra el atajo.
 */
export function puedeVerLaRuta(
  user: Me | null,
  ruta: string,
  modulosDelNegocio?: string[],
): boolean {
  return (
    modulosDeLaRuta(ruta).some((modulo) => puedeVer(user, modulo, modulosDelNegocio)) ||
    entraConOtroPermiso(user, ruta, modulosDelNegocio)
  )
}

/**
 * QUÉ SE LE DICE AL QUE REBOTA DE UNA PANTALLA SIN PERMISO.
 *
 * Antes el router lo devolvía a su primera pantalla en silencio: el cajero
 * tocaba "Anular con nota de crédito" o "Abrir la caja", aparecía de vuelta en
 * Vender y no sabía si el botón andaba. Ahora se dice por qué y qué hacer.
 *
 * La raíz no avisa: es donde cae todo el que entra, y el cajero sin Resumen
 * vería el aviso cada mañana sin haber tocado nada.
 *
 * Y cuando la pantalla es SOLO del administrador (Usuarios), no se manda a
 * pedir un permiso: no existe la casilla que lo dé. Mandarlo a pedirlo en
 * Usuarios era además dar vueltas, porque Usuarios es justo la pantalla a la
 * que no puede entrar.
 */
export function avisoSinPermiso(ruta: string, nombre?: string, soloAdmin = false): string | null {
  if (ruta === '/') return null
  const donde = nombre ? `a ${nombre}` : 'a esa pantalla'
  if (soloAdmin) return `Solo el administrador puede entrar ${donde}.`
  return `No tienes permiso para entrar ${donde}. Pídele al administrador que te lo dé en Usuarios.`
}

/**
 * QUÉ SE LE DICE AL QUE REBOTA DE UNA PANTALLA QUE EL NEGOCIO NO TIENE: la apagó
 * en Configuración o no viene en su plan. No es un permiso de la persona, así
 * que mandarla a pedírselo al administrador en Usuarios sería mandarla a buscar
 * una casilla que no existe.
 */
export function avisoModuloDelNegocio(ruta: string, nombre?: string): string | null {
  if (ruta === '/') return null
  const que = nombre ? `${nombre} no está disponible` : 'Esa pantalla no está disponible'
  return `${que} en tu negocio: está apagado o no viene en tu plan. El administrador lo ve en Configuración, en la pestaña Módulos.`
}

/**
 * Orden en el que se busca dónde dejar parado al usuario cuando entra (o cuando
 * pide una ruta que no le corresponde). El Resumen va primero porque es el
 * destino natural; el POS después, que es donde vive el cajero típico.
 */
const PREFERENCIA = [
  '/',
  '/pos',
  '/ventas',
  '/caja',
  '/productos',
  '/inventario',
  '/clientes',
  '/gastos',
  '/notas-credito',
  '/despacho',
  '/configuracion',
]

/**
 * Primera ruta que el usuario sí puede ver. Devuelve `null` cuando no puede ver
 * ninguna: redirigirlo ahí sería un bucle, así que el router muestra un cartel.
 */
export function rutaInicial(user: Me | null, modulosDelNegocio?: string[]): string | null {
  return PREFERENCIA.find((ruta) => puedeVerLaRuta(user, ruta, modulosDelNegocio)) ?? null
}

/**
 * UN AÑO DE VENTAS EN EXCEL (19-10-2026): es de quien mira los números del
 * negocio, con el Resumen o Reportes. El perfil "Vender y cobrar" tiene Ventas
 * pero no el Resumen, a propósito, y el servidor ya no le entrega el archivo.
 */
export function puedeBajarElExcelDeVentas(user: Me | null, modulosDelNegocio?: string[]): boolean {
  return puedeVer(user, 'dashboard', modulosDelNegocio) || puedeVer(user, 'reportes', modulosDelNegocio)
}
