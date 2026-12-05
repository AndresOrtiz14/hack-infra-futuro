import type { NombreIcono } from '../components/Icono'
import { TERMINOS_POR_DEFECTO, type Terminos } from './terminologia'
import type { Me } from '../api/types'
import { entraConOtroPermiso, modulosDeLaRuta, puedeVer } from './permisos'

/**
 * EL COLOR DE LOS ÍCONOS DEL MENÚ LATERAL: el del tema que eligió el negocio,
 * en todos y no solo en el de la pantalla actual (pedido del 04-11-2026). Una
 * sola clase para los ítems, la ayuda y "Aprende a usarlo", así no se separan.
 * Dónde estás parado lo sigue diciendo la pastilla gris y la letra en negrita.
 */
export const ICONO_DEL_MENU = 'text-acento'

export interface ItemNav {
  to: string
  label: string
  icono: NombreIcono
  end?: boolean
  modulo: string
  soloAdmin?: boolean
}

export interface Seccion {
  /** Sin título en el primer grupo: lo de todos los días no necesita rótulo. */
  titulo?: string
  items: ItemNav[]
}

/**
 * EL MENÚ DEL SISTEMA: qué ítems hay, en qué grupo y con qué módulo.
 *
 * Vive en `lib` y no adentro del componente del menú porque es DATO y reglas,
 * no dibujo: los tests lo leen tal cual, y el router y los permisos tienen que
 * decir lo mismo que esta lista (ver `lib/navegacion.test.ts`).
 */

/**
 * EL MENÚ, AGRUPADO POR MOMENTO DEL DÍA.
 *
 * Antes eran dos listas: las diez de siempre y un cajón llamado "Más" con
 * catorce cosas adentro, que a partir de la sexta ya no se lee. Ahora cada
 * grupo dice qué tienen en común sus ítems, así el que busca algo sabe en qué
 * bloque mirar en vez de recorrer la lista entera.
 *
 * DOS REGLAS QUE EL MENÚ NO PUEDE ROMPER, y que los tests cuidan:
 *
 * 1. Un camino solo a cada pantalla. Si algo ya vive adentro de otra pantalla
 *    (los vencimientos y las mermas son pestañas de Stock), no se le pone ítem:
 *    dos ítems que terminan en el mismo lugar son dos líneas de menú que hay
 *    que leer para llegar a donde ya se llegaba.
 * 2. Un módulo, un grupo. Gastos, Compras y Proveedores son el mismo módulo del
 *    catálogo: van juntos, no repartidos entre "Dinero" y "Papeles".
 *
 * Los sustantivos salen de la terminología del tenant (ver `lib/terminologia`).
 * "Notas de crédito" NO se renombra: es un documento con nombre legal.
 */
export function secciones(t: Terminos): Seccion[] {
  return [
    {
      items: [
        { to: '/', label: 'Resumen', icono: 'resumen', end: true, modulo: 'dashboard' },
        { to: '/pos', label: 'Vender', icono: 'vender', modulo: 'ventas' },
        // LA CAJA SE ABRE Y SE CIERRA TODOS LOS DÍAS. Adentro de "Dinero", que
        // arranca plegado, había que abrir el grupo para llegar a ella al
        // empezar y al terminar el turno, y el grupo se volvía a plegar apenas
        // uno salía de la pantalla.
        { to: '/caja', label: 'Caja', icono: 'caja', modulo: 'tesoreria' },
      ],
    },
    {
      // "Día a día" quedaba JUSTO DEBAJO de Resumen, Vender y Caja,
      // que son literalmente el día. Con los grupos plegados el título pasó a
      // ser la navegación principal, y ese nombre mandaba a buscar el turno
      // adentro de un grupo de plata. Se llama por lo que tiene adentro.
      titulo: 'Dinero',
      items: [
        { to: '/ventas', label: `Mis ${t.venta.pluralMin}`, icono: 'documento', modulo: 'ventas' },
        // LO QUE SALE, TODO JUNTO. Gastos, Compras y Proveedores son UN SOLO
        // módulo del catálogo ('gastos'): apagarlo en Configuración apaga los
        // tres. Estaban repartidos entre este grupo y "Papeles", así que la
        // compra al proveedor se anotaba en un grupo y se miraba en el otro, y
        // para buscar a un proveedor había que abrir los dos.
        //
        // Gastos se queda SEGUNDO, donde siempre estuvo: es de todos los días y
        // juntar el módulo no puede costarle el puesto. Compras y Proveedores
        // se enganchan abajo, y el que se corre es Fiado.
        { to: '/gastos', label: 'Gastos', icono: 'gasto', modulo: 'gastos' },
        { to: '/compras', label: 'Compras', icono: 'compra', modulo: 'gastos' },
        { to: '/proveedores', label: 'Proveedores', icono: 'proveedor', modulo: 'gastos' },
        // El fiado es su PROPIO módulo del catálogo ('cuenta_corriente', que
        // ahí se llama "Fiado"). Colgado de 'tesoreria' como estaba, apagar
        // Fiado en Configuración no apagaba nada y apagar Caja se lo llevaba
        // puesto sin que nadie lo hubiera pedido.
        { to: '/fiado', label: 'Fiado', icono: 'fiado', modulo: 'cuenta_corriente' },
        // Reportes vive acá y no al final de "Papeles": "cuánto vendí" es una
        // pregunta de todos los días, y al final del menú quedaba fuera de la
        // pantalla en cualquier notebook.
        { to: '/reportes', label: 'Reportes', icono: 'reporte', modulo: 'reportes' },
      ],
    },
    {
      titulo: 'Catálogo',
      items: [
        { to: '/productos', label: t.producto.plural, icono: 'producto', modulo: 'inventario' },
        // STOCK ES UNA SOLA PUERTA. Los vencimientos y las mermas NO tienen
        // ítem: son dos pestañas de esta misma pantalla y se ven apenas entras.
        // En el menú eran dos líneas más para terminar donde ya llevaba
        // "Stock". Los módulos siguen encendidos: apagar "Mermas" o
        // "Vencimientos" en Configuración sigue sacando su pestaña de adentro.
        { to: '/inventario', label: 'Stock', icono: 'stock', modulo: 'inventario' },
        { to: '/clientes', label: t.cliente.plural, icono: 'cliente', modulo: 'clientes' },
        { to: '/promociones', label: 'Promociones', icono: 'promocion', modulo: 'promociones' },
        // CAMBIAR PRECIOS: el "Precio del día" de antes, parte de Stock y para
        // todos desde el 24-10-2026.
        { to: '/precio-del-dia', label: 'Cambiar precios', icono: 'precio', modulo: 'inventario' },
      ],
    },
    {
      // Lo que se enciende aparte: aparece solo si el negocio lo encendió, y por
      // eso su `modulo` es la clave del propio módulo y no la del área. Ya no se
      // llama "De tu rubro": nada se ata al rubro (24-10-2026).
      titulo: 'Producción y reparto',
      items: [
        {
          to: '/produccion',
          label: 'Producción del día',
          icono: 'produccion',
          modulo: 'produccion',
        },
        // Las recetas, al lado de la producción: es al producir cuando bajan
        // los insumos que la receta dice.
        { to: '/recetas', label: 'Recetas', icono: 'receta', modulo: 'recetas' },
        { to: '/encargos', label: 'Encargos', icono: 'encargo', modulo: 'encargos' },
        // Un solo módulo, "Pedidos y reparto", con sus dos pantallas.
        { to: '/pedidos', label: 'Pedidos', icono: 'pedido', modulo: 'pedidos' },
        { to: '/rutas', label: 'Rutas de reparto', icono: 'ruta', modulo: 'pedidos' },
        {
          to: '/servicios',
          label: 'Recargas y cuentas',
          icono: 'recarga',
          modulo: 'servicios_terceros',
        },
      ],
    },
    {
      titulo: 'Papeles',
      items: [
        { to: '/notas-credito', label: 'Notas de crédito', icono: 'nota', modulo: 'notas_credito' },
        { to: '/notas-debito', label: 'Notas de débito', icono: 'nota', modulo: 'notas_credito' },
        { to: '/despacho', label: t.remito.plural, icono: 'guia', modulo: 'remitos' },
        // PARA EL CONTADOR: los libros del mes. Vivían adentro de Reportes, y
        // desde el 24-10-2026 tienen su pantalla.
        { to: '/contador', label: 'Para el contador', icono: 'documento', modulo: 'libro_iva' },
        // QUIÉN HIZO QUÉ, día por día. Solo el administrador (decisión del
        // 18-10): el servidor responde 403 a cualquier otro aunque tenga el
        // módulo. El historial de cada ficha sí lo ve quien tenga Auditoría.
        { to: '/bitacora', label: 'Bitácora', icono: 'bitacora', modulo: 'auditoria', soloAdmin: true },
      ],
    },
  ]
}

/**
 * EL MENÚ QUE ESTA PERSONA VE, en este negocio.
 *
 * El admin ve todo; al resto le muestra solo los módulos que le otorgaron. Y
 * antes que el permiso manda lo que el NEGOCIO tiene encendido: lo que apagó en
 * Configuración no le aparece a nadie. Un grupo que queda sin ítems no se
 * dibuja, porque un rótulo solo parece un error.
 *
 * Vive afuera del componente para poder probarlo: es la regla que decide si
 * "Vencimientos" y "Recetas" están o no en el menú, y probarla montando la
 * aplicación entera sería probar otra cosa.
 */
export function gruposVisibles(
  t: Terminos,
  user: Me | null,
  modulosDelNegocio?: string[],
): Seccion[] {
  return secciones(t)
    .map((s) => ({
      ...s,
      items: s.items.filter(
        (n) =>
          (!n.soloAdmin || user?.esAdmin) &&
          (modulosDeLaRuta(n.to, n.modulo).some((modulo) => puedeVer(user, modulo, modulosDelNegocio)) ||
            entraConOtroPermiso(user, n.to, modulosDelNegocio, n.modulo)),
      ),
    }))
    .filter((s) => s.items.length > 0)
}

/**
 * QUÉ PARTES DE CADA PANTALLA TIENEN ÍTEM PROPIO, entre las que esta persona ve.
 *
 * Hoy NINGUNA: sacados Vencimientos y Mermas, no queda ítem que apunte a una
 * pestaña, y el mapa llega vacío. Eso es exactamente lo que hace falta para que
 * una dirección con pestaña (`/inventario?ver=vencimientos`, la que ofrece el
 * Resumen) deje encendido a Stock, que es el único ítem que lleva ahí.
 *
 * PENDIENTE, ANOTADO ACÁ Y NO EN LA DESCRIPCIÓN DE UN PR QUE NADIE VA A LEER:
 * con el mapa siempre vacío, esta función y el parámetro `partes` de
 * `itemActivo` quedan sin trabajo (la comparación se sigue haciendo, contra una
 * lista vacía, y siempre da que sí). Se borran junto con los tres puntos de
 * `AppLayout` que los arman, y eso toca hacerlo cuando se mezcle el PR #43, que
 * es el que mueve `AppLayout.tsx`: borrarlo acá sería pelearse por el mismo
 * archivo por un código que no hace daño. Si vuelve a haber un ítem que apunte
 * a una pestaña, el test de `navegacion.test.ts` avisa y esto ya está escrito.
 *
 * Vive acá, al lado de `itemActivo`, y no adentro del componente del menú:
 * juntas son la regla de "cuál está encendido", y esa regla se prueba sola.
 */
export function partesConItemPropio(grupos: Seccion[]): Map<string, string[]> {
  const porRuta = new Map<string, string[]>()
  for (const grupo of grupos) {
    for (const item of grupo.items) {
      const [ruta, busqueda] = item.to.split('?')
      if (busqueda === undefined) continue
      porRuta.set(ruta, [...(porRuta.get(ruta) ?? []), busqueda])
    }
  }
  return porRuta
}

/**
 * CUÁL ÍTEM ESTÁ ENCENDIDO.
 *
 * No alcanza con mirar la dirección: una pestaña de Stock es también
 * `/inventario`, y el ítem de la pantalla entera se apaga solo si esa pestaña
 * tiene su propio ítem. Como ya no lo tiene ninguna, en cualquier pestaña queda
 * encendido Stock, que es por donde se llega.
 *
 * `partes` son las búsquedas ("ver=vencimientos") que SÍ tienen ítem propio.
 *
 * ES LA MISMA RESPUESTA QUE OYE EL LECTOR DE PANTALLA. El menú marca con
 * `aria-current="page"` al que esta función enciende, y no la que trae `NavLink`
 * de serie: `NavLink` solo mira la ruta, así que en una pestaña de Stock
 * anunciaba como "la página actual" a todo ítem que empezara igual, y quien no
 * ve el resaltado se quedaba sin saber dónde está.
 */
export function itemActivo(input: {
  to: string
  end?: boolean
  pathname: string
  search: string
  partes: string[]
}): boolean {
  const [ruta, busqueda = ''] = input.to.split('?')
  const enLaRuta = input.end
    ? input.pathname === ruta
    : input.pathname === ruta || input.pathname.startsWith(`${ruta}/`)
  if (!enLaRuta) return false
  const actual = input.search.replace(/^\?/, '')
  if (busqueda !== '') return actual === busqueda
  return !input.partes.includes(actual)
}


/**
 * CON QUÉ ARRANCA EL MENÚ: TODO PLEGADO.
 *
 * Es la decisión que hace que el sistema completo se vea de una. Con los grupos
 * abiertos y 22 ítems, en un notebook de 1280×800 solo se veían 10 a 13 y el
 * resto quedaba abajo del corte: los módulos no estaban escondidos adentro de
 * otra pantalla, estaban escondidos abajo del menú, que es lo mismo para el que
 * los busca. Plegado, el mapa entero (los 4 títulos más lo del día) entra sin
 * scroll, y el grupo de la pantalla donde estás se abre solo.
 *
 * Va acá y no adentro del componente para que un test la pueda fijar: si mañana
 * alguien agrega un grupo, arranca plegado como los demás sin acordarse de nada.
 */
export function gruposQueArrancanPlegados(t: Terminos = TERMINOS_POR_DEFECTO): string[] {
  return secciones(t)
    .map((seccion) => seccion.titulo)
    .filter((titulo): titulo is string => titulo !== undefined)
}
