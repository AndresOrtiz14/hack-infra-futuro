import { TiempoAgotadoError, SinConexionError } from '../api/errores'
import { detalleDelError } from '../api/error-con-detalle'

/**
 * CÓMO TERMINA "VER QUIÉN LO TOCÓ", SIEMPRE EN PALABRAS.
 *
 * En la revisión del 18-10 se vio quedarse en "Buscando el historial". El
 * servidor contesta (una lista, a veces vacía, o un 403 si a la persona no le
 * dieron el historial), pero la pantalla no tenía cómo cortar una espera larga
 * ni cómo decir por qué no había nada: un error salía como "No se pudo leer" y
 * la lista vacía como "Sin movimientos registrados", que suena a falla. Acá se
 * decide qué decir en cada caso, y la pantalla solo lo pinta.
 */
export type HistorialEnPantalla =
  | { tipo: 'registros'; registros: RegistroDelHistorial[] }
  | { tipo: 'aviso'; texto: string; reintentar: boolean }

export interface RegistroDelHistorial {
  id: string
  accion: string
  que?: string | null
  titulo?: string | null
  usuarioNombre?: string | null
  sucursalNombre?: string | null
  detalle: string
  occurredOn: string
}

/**
 * CÓMO SE LLAMA CADA FICHA PARA LA BITÁCORA. Una sola forma de escribirlas:
 * el servidor sugería 'Venta' y la pantalla mandaba 'venta', y eran dos
 * historiales distintos del mismo documento. El servidor ahora guarda y busca
 * en minúsculas, y acá se escriben una vez para que nadie invente otra.
 */
export const ENTIDADES = {
  venta: 'venta',
  notaCredito: 'nota-credito',
  notaDebito: 'nota-debito',
  producto: 'producto',
  gasto: 'gasto',
  cierreCaja: 'cierre-caja',
  cuenta: 'cuenta',
  usuario: 'usuario',
  traspaso: 'traspaso',
} as const

export type Entidad = (typeof ENTIDADES)[keyof typeof ENTIDADES]

/**
 * Cuánto se espera antes de decir que el servidor no contestó. El historial no
 * es urgente: más vale esperar un rato que cortar una consulta lenta que sí iba
 * a llegar. Pero sin tope, un pedido colgado deja la frase para siempre.
 */
export const ESPERA_MAXIMA_DEL_HISTORIAL_MS = 15000

/** Lo que llegó bien. Una respuesta que no es lista se trata como vacía, no como error. */
export function historialDesdeRespuesta(datos: unknown): HistorialEnPantalla {
  const registros = Array.isArray(datos) ? (datos as RegistroDelHistorial[]) : []
  if (registros.length === 0) {
    return { tipo: 'aviso', texto: 'Todavía no hay cambios anotados.', reintentar: false }
  }
  return { tipo: 'registros', registros }
}

/** Lo que salió mal, dicho según qué fue y con la salida que corresponde. */
export function historialDesdeError(e: unknown): HistorialEnPantalla {
  // Primero el tiempo, que es un caso de "sin conexión" más fino.
  if (e instanceof TiempoAgotadoError) {
    return { tipo: 'aviso', texto: 'El servidor no contestó a tiempo.', reintentar: true }
  }
  if (e instanceof SinConexionError) {
    return { tipo: 'aviso', texto: 'No pudimos conectarnos para leer el historial.', reintentar: true }
  }
  const { status, codigo } = detalleDelError(e)
  // 403 porque el NEGOCIO no lo tiene (apagado, o no viene en su plan): el
  // texto del servidor ya dice qué hacer, y "pídeselo al administrador" sería
  // mandar a pedir una casilla que no lo arregla.
  if (status === 403 && (codigo === 'MODULO_APAGADO' || codigo === 'MODULO_FUERA_DEL_PLAN') && e instanceof Error) {
    return { tipo: 'aviso', texto: e.message, reintentar: false }
  }
  // 403: el servidor deja ver el historial solo a quien se lo otorgaron. No es
  // una falla, así que no se ofrece reintentar: reintentar da lo mismo.
  if (status === 403) {
    return {
      tipo: 'aviso',
      texto: 'No tienes acceso al historial de cambios. Pídeselo al administrador.',
      reintentar: false,
    }
  }
  // 404: el servidor no tiene el historial para este negocio.
  if (status === 404) {
    return { tipo: 'aviso', texto: 'Este negocio no tiene encendido el historial de cambios.', reintentar: false }
  }
  return { tipo: 'aviso', texto: 'No se pudo leer el historial.', reintentar: true }
}

/**
 * LA ACCIÓN EN PALABRAS. El servidor guarda una clave corta ("editar",
 * "fiscal") y se mostraba tal cual, que se lee como un error del sistema.
 */
const ACCIONES: Record<string, string> = {
  crear: 'Se creó',
  editar: 'Se editó',
  anular: 'Se anuló',
  eliminar: 'Se eliminó',
  estado: 'Cambió de estado',
  cobro: 'Se cobró',
  fiscal: 'Trámite con el SII',
  ver: 'Se miró',
  exportar: 'Se descargó',
  login: 'Entró al sistema',
  logout: 'Salió del sistema',
  otro: 'Otro cambio',
}

export function accionEnPalabras(clave: string): string {
  return ACCIONES[clave] ?? clave
}

/**
 * LO QUE PASÓ, EN PALABRAS, por la clave fina que guarda el servidor. Es el
 * título de cada fila en la Bitácora; en la ficha manda el detalle, que ya
 * viene escrito ("Sacó $12.500 del cajón: pago al gásfiter").
 */
const QUE: Record<string, string> = {
  'venta.anulada': 'Anuló una venta',
  'venta.descartada': 'Descartó un borrador',
  'nota-credito.emitida': 'Emitió una nota de crédito',
  'nota-credito.anulada': 'Anuló una nota de crédito',
  'nota-debito.emitida': 'Emitió una nota de débito',
  'nota-debito.anulada': 'Anuló una nota de débito',
  'sii.rechazado': 'El SII no aceptó un documento',
  'sii.reemitido': 'Un documento salió de nuevo al SII',
  'venta.reenviada': 'Volvió a mandar una venta al SII',
  'sii.enviado-al-cliente': 'Se le mandó una factura al cliente',
  'sii.enviado-al-cliente.intento': 'No se le pudo mandar una factura al cliente',
  'venta.boletas-emitidas': 'Emitió ventas que habían quedado sin boleta',
  'caja.abierta': 'Abrió la caja',
  'caja.reabierta': 'Reabrió un cierre',
  'caja.retiro': 'Sacó plata',
  'caja.retiro-anulado': 'Anuló un retiro',
  'caja.a-otra-cuenta': 'Sacó plata a otra cuenta',
  'caja.cerrada': 'Cerró la caja',
  'caja.ajuste': 'Puso o sacó plata de una cuenta',
  'caja.ajuste-anulado': 'Anuló un poner o sacar plata',
  'caja.movimiento': 'Movió plata de una cuenta',
  'caja.transferencia': 'Pasó plata a otra cuenta',
  'caja.entre-locales': 'Llevó plata de un local a otro',
  'caja.cuenta-desactivada': 'Desactivó una cuenta',
  'fiado.rebaja': 'Rebajó una deuda sin plata',
  'fiado.deuda-anterior': 'Anotó una deuda de antes',
  'fiado.tope': 'Cambió el tope de fiado',
  'stock.ajuste': 'Ajustó el stock',
  'stock.conteo': 'Contó el inventario',
  'stock.merma': 'Anotó merma',
  'producto.precio': 'Cambió un precio',
  'producto.costo': 'Cambió un costo',
  'producto.juntado': 'Juntó un producto como presentación de otro',
  'producto.locales': 'Cambió en qué locales se vende un producto',
  'gasto.registrado': 'Anotó un gasto',
  'gasto.anulado': 'Anuló un gasto',
  'compra.anulada': 'Anuló una compra',
  'compra.abono': 'Abonó a una factura del proveedor',
  'compra.nota-credito': 'Cargó una nota de crédito del proveedor',
  'cobro.anulado': 'Anuló un cobro',
  'guia.anulada': 'Anuló una guía de despacho',
  'usuario.creado': 'Creó una persona',
  'usuario.activado': 'Activó a una persona',
  'usuario.desactivado': 'Desactivó a una persona',
  'usuario.editado': 'Corrigió los datos de una persona',
  'usuario.clave': 'Le puso una clave nueva a una persona',
  'usuario.promovido': 'Hizo administrador a una persona',
  'usuario.degradado': 'Le quitó el rol de administrador a una persona',
  'usuario.permisos': 'Cambió los permisos de una persona',
  'local.abierto': 'Abrió un local',
  // Re-auditoría del 19-10: lo que no quedaba en la bitácora.
  'local.corregido': 'Corrigió los datos de un local',
  'local.cerrado': 'Cerró un local',
  'local.reabierto': 'Reabrió un local',
  'sii.folios-pedidos': 'Pidió folios al SII',
  'sii.folios-cargados': 'Cargó un archivo de folios a mano',
  'sii.certificado': 'Cambió el certificado digital',
  'sii.folios-de-la-caja-anulados': 'Anuló los folios sin usar de una caja instalada',
  'traspaso.enviado': 'Envió un traspaso a otro local',
  'traspaso.recibido': 'Recibió un traspaso de otro local',
  'traspaso.anulado': 'Anuló un traspaso',
  'encargo.abono': 'Dejó otro abono de un encargo',
  'encargo.anulado': 'Anuló un encargo',
  'mostrador.cuenta-vaciada': 'Vació una cuenta sin cobrarla',
  'mostrador.renglon-quitado': 'Quitó un producto de la cuenta',
  'mostrador.descuento-autorizado': 'Autorizó un descuento sobre el tope',
  'config.tope-descuento': 'Cambió el tope del descuento a mano',
  'config.fin-del-dia': 'Cambió la hora en que termina el día',
  'servicios.operacion-anulada': 'Anuló una recarga o un pago de cuenta',
  'servicios.pago-a-compania': 'Le pagó a una compañía de recargas',
  'servicios.comision': 'Cambió la comisión de un servicio',
  'config.negocio': 'Cambió los datos del negocio',
  'config.modulos': 'Cambió los módulos',
  // Salió del sistema el 24-10-2026; se deja para leer la bitácora de antes.
  'config.alcohol': 'Cambió el horario de alcohol',
  'config.caja': 'Cambió la caja entre la simple y la con banco y tarjetas',
  'plan.cancelado': 'Canceló el plan',
  // Revisión del 24-10-2026: las dos que faltaban. Desde ese día el servidor
  // manda el título con cada fila (`titulo`) y su test exige que toda clave lo
  // tenga; esta lista queda para el servidor de antes.
  'venta.envio-revisado': 'Revisó con el SII un envío sin respuesta',
  'caja.deposito-anulado': 'Anuló un depósito de la máquina de tarjetas',
}

/** Primero el título que manda el servidor; si no viene (servidor de antes), el de acá. */
export function queEnPalabras(
  que: string | null | undefined,
  accion: string,
  titulo?: string | null,
): string {
  return titulo?.trim() || (que && QUE[que]) || accionEnPalabras(accion)
}

/**
 * LOS TIPOS DEL FILTRO DE LA BITÁCORA. El valor es el grupo de la clave fina
 * (lo de antes del punto): el servidor entiende 'caja' como "todo lo de caja".
 */
export const TIPOS_DE_LA_BITACORA: ReadonlyArray<{ valor: string; nombre: string }> = [
  { valor: 'venta', nombre: 'Ventas' },
  { valor: 'nota-credito', nombre: 'Notas de crédito' },
  { valor: 'nota-debito', nombre: 'Notas de débito' },
  { valor: 'sii', nombre: 'El SII: respuestas, folios y certificado' },
  { valor: 'caja', nombre: 'Caja' },
  { valor: 'fiado', nombre: 'Fiado' },
  { valor: 'stock', nombre: 'Stock' },
  { valor: 'traspaso', nombre: 'Traspasos entre locales' },
  { valor: 'producto', nombre: 'Precios y costos' },
  { valor: 'gasto', nombre: 'Gastos' },
  { valor: 'compra', nombre: 'Compras' },
  { valor: 'cobro', nombre: 'Cobros' },
  { valor: 'guia', nombre: 'Guías de despacho' },
  { valor: 'usuario', nombre: 'Personas' },
  { valor: 'local', nombre: 'Locales' },
  { valor: 'mostrador', nombre: 'Mostrador' },
  { valor: 'encargo', nombre: 'Encargos' },
  { valor: 'servicios', nombre: 'Recargas y cuentas' },
  { valor: 'config', nombre: 'Configuración' },
  { valor: 'plan', nombre: 'Plan' },
]

/**
 * QUIÉN Y DÓNDE, en una línea: "María P. · Local Centro". Sin persona es algo
 * que hizo el sistema solo; sin local, algo que no pasó en ninguno en
 * particular (un precio, una persona nueva).
 */
export function quienYDonde(r: Pick<RegistroDelHistorial, 'usuarioNombre' | 'sucursalNombre'>): string {
  const quien = r.usuarioNombre?.trim() || 'El sistema'
  const donde = r.sucursalNombre?.trim()
  return donde ? `${quien} · ${donde}` : quien
}

/** La línea principal de una fila del historial: el detalle si viene, si no lo que pasó. */
export function loQuePaso(r: Pick<RegistroDelHistorial, 'detalle' | 'que' | 'accion' | 'titulo'>): string {
  return r.detalle?.trim() || queEnPalabras(r.que, r.accion, r.titulo)
}
