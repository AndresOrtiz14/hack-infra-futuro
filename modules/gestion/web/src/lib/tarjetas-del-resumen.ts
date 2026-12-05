import type { Me } from '../api/types'
import { puedeVer } from './permisos'

/**
 * QUÉ FICHAS DEL RESUMEN PUEDE MOSTRAR ESTA PERSONA.
 *
 * El Resumen pide de todo: las ventas del día, el stock bajo, los gastos del
 * mes, el saldo de las cuentas. Cada pedido tiene su permiso, y al que no lo
 * tiene el servidor le contesta 403 — con razón. Lo que estaba mal era lo que
 * pasaba DESPUÉS: la pantalla leía la respuesta fallada como una lista vacía y
 * pintaba la ficha igual. Al cajero sin Stock le decía "Todo con stock. Nada
 * que reponer" con el depósito vacío, y al que no tiene Gastos le decía
 * "Gastos del mes $0" el día que el negocio gastó dos millones.
 *
 * Un cero inventado es peor que no mostrar nada: el que lo lee toma decisiones
 * con él. La regla es la del encargo: la ficha sin permiso NO SE MUESTRA, y
 * nunca se muestra con datos falsos.
 *
 * CADA FICHA PIDE EL MISMO PERMISO QUE LA RUTA QUE LA ALIMENTA, ni más ni
 * menos. Así no se esconde nada que hoy funciona y no aparece nada nuevo:
 *
 *  - las ventas del día, las boletas, el gráfico y las últimas ventas salen de
 *    `/ventas`, que pide `ventas`;
 *  - "Para reponer" y lo que está por vencer salen de `/inventario/stock`, que
 *    pide `inventario`;
 *  - "Gastos del mes" sale de `/gastos`, que pide `gastos`;
 *  - "Saldo en caja" sale de `/cuentas`, que deja entrar con `tesoreria` o con
 *    `ventas` (el mostrador necesita la lista para cobrar). A propósito NO
 *    entra `gastos` acá, aunque esa ruta también lo acepte desde que el que
 *    anota gastos tiene que elegir de qué cuenta sale la plata: poder nombrar
 *    la cuenta no es poder ver cuánta plata hay adentro.
 *  - el nombre del cliente en "Últimas ventas" sale de `/clientes`, que deja
 *    entrar con `clientes` o con `ventas`.
 *
 * `modulosDelNegocio` va antes que el permiso de la persona, como en
 * `puedeVer`: lo que el negocio apagó no lo ve nadie, ni el dueño.
 */
export interface FichasDelResumen {
  /** Ventas de hoy, Boletas, el gráfico del período y las últimas ventas. */
  ventas: boolean
  /** Para reponer, y lo que está por vencer. */
  stock: boolean
  /** Gastos del mes. */
  gastos: boolean
  /** Saldo en caja. */
  caja: boolean
  /**
   * El NOMBRE del cliente en "Últimas ventas". No es una ficha aparte: es la
   * columna Cliente de la tabla de ventas, y por eso alcanza con poder ver las
   * ventas. `/clientes` deja entrar con `clientes` o con `ventas` (el mostrador
   * necesita la cartera para elegir a quién le vende), así que pedir `clientes`
   * a secas le dejaba la columna en blanco al cajero que hoy la ve llena.
   */
  clientes: boolean
  /**
   * Si además se puede poner el renglón "ventas sin IVA menos gastos" debajo de
   * los gastos del mes. Necesita LAS DOS MITADES: con una sola, la resta es un
   * número que no significa nada. Ver `puedeVerLoQueQuedo`.
   */
  loQueQuedo: boolean
}

/**
 * QUIÉN VE "LO QUE QUEDÓ" (28-11-2026), con la misma regla que el servidor
 * (`/informes/lo-que-quedo`).
 *
 * Pedía Gastos encendido: el negocio que no anota gastos se quedaba sin saber si
 * ganó, aunque el Excel de Reportes sí lo traía. Ahora la ruta entra por Gastos,
 * por Reportes o por el Resumen, y la persona tiene que tener Reportes, o Ventas
 * y Gastos. Sigue sin verlo el que solo anota gastos (se llevaría las ventas) ni
 * el que solo vende (se llevaría los gastos).
 */
export function puedeVerLoQueQuedo(user: Me | null, modulosDelNegocio?: string[]): boolean {
  if (!user) return false
  const tiene = (modulo: string) => user.esAdmin || (user.modulos ?? []).includes(modulo)
  const entra = (['gastos', 'reportes', 'dashboard'] as const).some((m) => puedeVer(user, m, modulosDelNegocio))
  return puedeVer(user, 'ventas', modulosDelNegocio) && entra && (tiene('reportes') || tiene('gastos'))
}

/** Lo que se dice al lado de "Lo que quedó" cuando el negocio no anota gastos. */
export const SIN_GASTOS_NO_SE_RESTAN =
  'Como no anotas gastos, Lo que quedó no resta el arriendo, la luz ni los sueldos.'

export function fichasDelResumen(user: Me | null, modulosDelNegocio?: string[]): FichasDelResumen {
  const ventas = puedeVer(user, 'ventas', modulosDelNegocio)
  const gastos = puedeVer(user, 'gastos', modulosDelNegocio)
  return {
    ventas,
    stock: puedeVer(user, 'inventario', modulosDelNegocio),
    gastos,
    caja: puedeVer(user, 'tesoreria', modulosDelNegocio) || ventas,
    clientes: puedeVer(user, 'clientes', modulosDelNegocio) || ventas,
    loQueQuedo: puedeVerLoQueQuedo(user, modulosDelNegocio),
  }
}

/**
 * SI SE PUEDE PREGUNTAR POR LOS DATOS DEL EMISOR (`GET /emisor`).
 *
 * El Resumen los pide solo por el RUT, para no pedir "Carga el RUT de tu
 * negocio" al que ya lo tiene en los datos del SII. La ruta deja entrar con
 * Configuración, Documentos al SII o Ventas, y al resto le contesta 403: al que
 * entraba al Resumen con Gastos o Stock le quedaba un 403 en la consola en cada
 * carga. Mismo criterio que las fichas: se pregunta con el mismo permiso que
 * pide la ruta, ni más ni menos.
 */
export function puedePreguntarElEmisor(user: Me | null, modulosDelNegocio?: string[]): boolean {
  return (['config', 'fiscal', 'ventas'] as const).some((modulo) => puedeVer(user, modulo, modulosDelNegocio))
}

/**
 * SI SE MUESTRAN LAS TARJETAS DEL TABLERO AVANZADO (`GET /reportes/avanzado`):
 * la comparación con el período anterior, las horas, los días, quién vende y
 * los clientes dormidos.
 *
 * Desde el 24-10-2026 esa ruta pide el Tablero avanzado y no el Resumen, y el
 * servidor mira además que el negocio lo tenga encendido y en su plan.
 * Antes bastaba con que el negocio lo tuviera encendido: así lo veía cualquier
 * cajero con el Resumen. Mismo criterio que las fichas: se pregunta con el
 * permiso que pide la ruta, y sin él las tarjetas no aparecen (no un error).
 *
 * Mientras la configuración no llega, no se muestra: es lo que hacía antes.
 */
export function puedeVerElTableroAvanzado(user: Me | null, modulosDelNegocio?: string[]): boolean {
  // El tablero es parte de Reportes desde el 24-10-2026.
  return puedeVer(user, 'reportes', modulosDelNegocio ?? [])
}

/**
 * SI SE PUEDE PREGUNTAR CÓMO ESTÁ LA CAJA (`GET /cierre-caja/abierta` y el
 * arqueo del turno), que es lo que la ficha necesita para no mostrar como plata
 * en caja lo que nadie contó.
 *
 * La ficha de caja la ve también el cajero, porque `/cuentas` deja entrar con
 * Ventas; el turno NO: esas dos rutas son del módulo Caja y al que tiene Ventas
 * y no Caja le contestan 403 (por eso existe `/cierre-caja/hay-turno`, que
 * contesta sí o no). Sin preguntar esto, a cada cajero le quedaba un 403 en la
 * consola en cada carga del Resumen. Mismo criterio que el emisor: se pregunta
 * con el permiso que pide la ruta, ni más ni menos.
 */
export function puedePreguntarElTurnoDeCaja(user: Me | null, modulosDelNegocio?: string[]): boolean {
  return puedeVer(user, 'tesoreria', modulosDelNegocio)
}

/**
 * EL ANCHO DE LA FILA DE ARRIBA, SEGÚN CUÁNTAS FICHAS QUEDARON.
 *
 * La primera columna es más ancha porque ahí va el número grande del día con su
 * curva; las demás son números sueltos. Con la plantilla fija de cuatro
 * columnas, a un cajero sin Caja ni Gastos le quedaban dos fichas estiradas y
 * media pantalla en blanco al lado.
 *
 * DEVUELVE LITERALES COMPLETOS, no armados con `+`. Tailwind lee el código
 * fuente para decidir qué clases mete en el CSS: una clase construida en
 * tiempo de ejecución no está escrita en ningún lado, no entra al build, y la
 * grilla sale sin ninguna columna. Es el tipo de error que no aparece en
 * desarrollo y sí en producción.
 */
export function grillaDelResumen(fichas: FichasDelResumen): string {
  // Sin Gastos, ese lugar lo toma "Lo que quedó del mes" (28-11-2026).
  const cuantas = [fichas.ventas, fichas.ventas, fichas.caja, fichas.gastos || fichas.loQueQuedo].filter(Boolean).length
  if (!fichas.ventas) return cuantas >= 2 ? 'lg:grid-cols-2' : 'lg:grid-cols-1'
  if (cuantas >= 4) return 'lg:grid-cols-[1.5fr_1fr_1fr_1fr]'
  if (cuantas === 3) return 'lg:grid-cols-[1.5fr_1fr_1fr]'
  return 'lg:grid-cols-[1.5fr_1fr]'
}
