import { bajarComoUrl, http } from './client'
import type { CodigoIla } from '../lib/impuesto-a-las-bebidas'
import type { AvisoDelServidor } from '../lib/avisos-de-factura-xml'

export interface Proveedor {
  id: string
  nombre: string
  rut: string | null
  activo: boolean
  telefono: string | null
  email: string | null
  notas: string | null
}

export interface ProveedorInput {
  nombre: string
  rut?: string | null
  contacto?: {
    telefono?: string
    email?: string | null
    notas?: string
  } | null
}

/**
 * Ojo con `actualizar`: reemplaza la ficha COMPLETA. Lo que no se manda se
 * borra, así que la pantalla de edición tiene que mandar también lo que no
 * tocó. Por eso el listado trae el contacto entero.
 */
export const proveedoresApi = {
  /**
   * Sin opciones, los de la lista. Con `incluirQuitados`, también los quitados
   * (con `activo: false`): los necesita Compras para que la factura de un
   * proveedor quitado siga diciendo de quién es, y Proveedores para ofrecer
   * volver a ponerlo. Un servidor que todavía no lo entiende manda solo los de
   * la lista, que es lo de antes.
   */
  listar: (opciones: { incluirQuitados?: boolean } = {}) =>
    http.get<Proveedor[]>(`/proveedores${opciones.incluirQuitados ? '?incluirQuitados=true' : ''}`),
  crear: (body: ProveedorInput) => http.post<{ id: string }>('/proveedores', body),
  actualizar: (id: string, body: ProveedorInput) => http.patch<void>(`/proveedores/${id}`, body),
  desactivar: (id: string) => http.patch<void>(`/proveedores/${id}/desactivar`),
  /** Vuelve a poner en la lista a un proveedor quitado, con sus facturas. */
  activar: (id: string) => http.patch<void>(`/proveedores/${id}/activar`),
  /** Cuánto se le debe a cada proveedor, lo vencido y lo que vence esta semana. */
  saldos: () => http.get<SaldoDelProveedor[]>('/proveedores/saldos'),
}

/** `factura_exenta` solo llega desde el XML del proveedor: a mano no se elige. */
export type TipoDocumentoCompra = 'factura' | 'factura_exenta' | 'boleta' | 'sin_documento' | 'nota_credito'

export interface FacturaCompra {
  id: string
  proveedorId: string
  /** Null cuando la compra llegó sin papel numerado. */
  numeroDocumento: string | null
  tipoDocumento: TipoDocumentoCompra
  /** Si va al registro de compras del SII. Solo la factura. */
  daCreditoFiscal: boolean
  fecha: string
  estado: string
  neto: number
  iva: number
  /** Lo que cobra aparte del neto y el IVA, como el impuesto a las bebidas. */
  otrosImpuestos?: number
  /** El impuesto a las bebidas por código, con su tasa. */
  ilaPorCodigo?: IlaPorCodigo[]
  total: number
  /** Entró desde el XML del proveedor y no tipeada a mano. */
  desdeXml?: boolean
  /** Hasta cuándo hay para pagarla (AAAA-MM-DD). Falta con el servidor de antes del 19-10. */
  fechaVencimiento?: string | null
  /** Lo ya pagado con abonos. */
  abonado?: number
  /** Lo que falta pagar. Con el servidor de antes, falta: es el total. */
  saldo?: number
  /** Solo la nota de crédito: la factura que corrige. */
  facturaReferenciaId?: string | null
  /** Solo la nota de crédito: si la mercadería volvió al proveedor. */
  devuelveMercaderia?: boolean
}

/** Lo que se le debe a un proveedor, y cuándo vence (servidor del 19-10 en adelante). */
export interface SaldoDelProveedor {
  proveedorId: string
  nombre: string
  saldo: number
  facturasPendientes: number
  vencido: number
  venceEstaSemana: number
  proximoVencimiento: string | null
}

export interface ArticuloCompraInput {
  productoId: string
  descripcion: string
  cantidad: number
  /** Precio unitario NETO en CLP, sin IVA: así viene en la factura del proveedor. */
  precioUnitario: number
  tasaIva: '19' | '0'
  /** Lo que se tiró al abrir el cajón. Se paga igual y sale como merma. */
  descartado?: number
  /**
   * La cantidad está en BULTOS ("2 sacos de 25 kg"), no en la unidad de venta.
   *
   * La factura del proveedor viene en cajas y sacos casi siempre. El servidor
   * hace la conversión con la presentación declarada en el producto: hacerla
   * en la pantalla sería poner una regla de negocio en el navegador, y
   * equivocarse al recibir mercadería desalinea el stock para siempre.
   *
   * Lo descartado va SIEMPRE en unidades de venta: nadie tira sacos enteros.
   */
  enBultos?: boolean
  /**
   * EN QUÉ PRESENTACIÓN viene: la caja de 24 o la de 12. El servidor convierte
   * con esa (diez cajas de 24 son 240). Un servidor de antes la ignora.
   */
  presentacionId?: string | null
  /**
   * El impuesto a las bebidas que paga el producto, sacado de su ficha. El
   * servidor calcula el monto sobre la suma de cada código y lo suma al costo.
   * Solo en factura: en la boleta ya viene adentro del precio.
   */
  codigoIla?: CodigoIla | null
}

/** Lo que el SII pide del impuesto a las bebidas: código, tasa y monto. */
export interface IlaPorCodigo {
  codigo: CodigoIla
  /** En por ciento: 31.5, 20.5, 10, 18. */
  tasa: number
  monto: number
}

/** Un artículo del proveedor y el producto del catálogo con el que se emparejó. */
export interface Emparejamiento {
  /** El texto de la factura, ya normalizado: es la llave con la que se busca. */
  textoNormalizado: string
  productoId: string
  /** Si la última vez venía en bultos. Null: no se sabe. */
  enBultos?: boolean | null
  /** En qué presentación venía la última vez (la caja de 24). */
  presentacionId?: string | null
}

/** Cómo se llegó a proponer el producto de un renglón del XML. */
export type ComoSePropuso = 'codigo_de_barras' | 'memoria' | 'sku' | 'sku_a_revisar' | 'parecido'

export interface RenglonLeido {
  numero: number
  /** Cómo lo llama el proveedor. */
  nombre: string
  descripcion: string | null
  codigo: string | null
  cantidad: number
  unidad: string | null
  /** Neto por unidad, con los descuentos ya repartidos. */
  precioUnitario: number
  montoNeto: number
  /** El impuesto a las bebidas que es costo, del renglón entero. */
  impuestoAdicional: number
  /**
   * El impuesto a las bebidas que el renglón dice llevar, o null. Si el
   * producto elegido no lo tiene en su ficha, se propone guardárselo.
   */
  codigoIla?: CodigoIla | null
  exento: boolean
  /** `presentacionId`: la caja que se propone (su código vino en el XML, o se recordaba). */
  propuesta: { productoId: string; por: ComoSePropuso; enBultos: boolean; presentacionId?: string } | null
}

/** La revisión del timbre de una factura leída. */
export interface TimbreRevisado {
  estado: EstadoDelTimbre
  motivo: string | null
}

/** Una factura del XML, lista para revisar y confirmar con un clic. */
export interface FacturaLeida {
  tipoDte: number
  nombreDocumento: string
  folio: number
  /** 'AAAA-MM-DD'. */
  fecha: string
  fechaVencimiento: string | null
  emisor: { rut: string; rutFormateado: string; razonSocial: string; giro: string | null }
  /** El proveedor que ya tienes con ese RUT. Null: se agrega al confirmar. */
  proveedor: { id: string; nombre: string; quitado: boolean } | null
  totales: { neto: number; iva: number; otrosImpuestos: number; total: number }
  /** Opcional: el servidor anterior no lo mandaba. */
  timbre?: TimbreRevisado
  /** El impuesto a las bebidas por código, como lo declara la factura. */
  ilaPorCodigo?: IlaPorCodigo[]
  renglones: RenglonLeido[]
  /** Por qué no se puede cargar, si no se puede. */
  impedimento: { codigo: string; mensaje: string } | null
  /** Lo que conviene mirar antes de confirmar, sin impedirlo. */
  advertencias: string[]
  /**
   * Los mismos avisos con un código que no cambia y su gravedad. Ausente en un
   * servidor de antes: ahí se clasifican por la frase (`lib/avisos-de-factura-xml`).
   */
  avisos?: AvisoDelServidor[]
  /**
   * Solo la nota de crédito (servidor del 19-10 en adelante): qué factura
   * corrige, si la encontramos entre las tuyas y cuánto se le debe, y si la
   * nota devuelve mercadería según su referencia.
   */
  notaDeCredito?: {
    folioDeLaFactura: string | null
    facturaId: string | null
    saldoDeLaFactura: number | null
    devuelveMercaderia: boolean
    razon: string | null
  }
}

/** Un documento que llegó a la casilla de facturas del negocio. */
export interface DocumentoDeLaBandeja {
  id: string
  tipoDte: number
  folio: number
  rutEmisor: string
  razonSocialEmisor: string
  montoTotal: number
  /** 'AAAA-MM-DD'. */
  fechaEmision: string
  remitente: string
  recibidoEn: string
  /** Lo que dijo la revisión del timbre contra la llave del SII. */
  timbre: EstadoDelTimbre
  motivoDelTimbre: string | null
  /** Cuántas versiones distintas de este folio llegaron. Más de una es sospechoso. */
  versiones: number
}

/** Si el timbre prueba que la emitió ese proveedor con folios del SII. */
export type EstadoDelTimbre = 'verificado' | 'de_prueba' | 'invalido' | 'sin_timbre'

export interface BandejaDeFacturas {
  /** La dirección que el negocio registra en el SII. */
  direccion: string | null
  /** El negocio tiene su RUT anotado: sin él la casilla no recibe nada. */
  puedeRecibir: boolean
  /** Lo que falta revisar (ya viene sin lo cargado ni lo sacado), con tope. */
  documentos: DocumentoDeLaBandeja[]
  /** Cuántos faltan en verdad, aunque vengan menos. */
  porRevisar: number
}

/**
 * Una foto de factura que mandaron desde el celular.
 * - `leyendo`: la IA la está leyendo.
 * - `lista`: cuadró y está para revisar.
 * - `otra_foto`: hay que sacar otra (`queHacer` dice por qué).
 * - `no_se_pudo`: no cuadró ni releyéndola, o falló la lectura.
 */
export interface FotoDeFactura {
  id: string
  estado: 'leyendo' | 'lista' | 'otra_foto' | 'no_se_pudo'
  motivo: string | null
  queHacer: string | null
  recibidaEn: string
  rutEmisor: string | null
  razonSocialEmisor: string | null
  folio: number | null
  tipoDte: number | null
  montoTotal: number | null
}

export interface FotosDeFacturas {
  /** La llave del QR fijo del negocio: el celular abre `/foto/<llave>`. */
  llave: string
  /** Si la lectura con IA está encendida en el servidor. */
  encendido: boolean
  fotos: FotoDeFactura[]
}

/** Lo que la persona decidió de un renglón. */
export interface RenglonConfirmado {
  numero: number
  productoId?: string
  omitir?: boolean
  enBultos?: boolean
  /** En qué presentación del producto viene (la caja de 24). */
  presentacionId?: string | null
  /**
   * Guardar en la ficha del producto el impuesto a las bebidas del renglón, si
   * la ficha no tiene ninguno. El código lo pone el servidor desde el XML.
   */
  guardarIla?: boolean
}

/**
 * La MISMA normalización que hace el servidor, o el emparejamiento no se
 * encuentra nunca. Colapsa los espacios de más y compara en mayúsculas, porque
 * el mismo artículo llega escrito distinto según quién tipeó la factura. No
 * toca acentos ni números: "Aceite 900" y "Aceite 500" son productos distintos.
 */
export function normalizarTextoDeFactura(texto: string): string {
  return texto.trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 255)
}

/** Qué de una factura entró de verdad al inventario, línea por línea. */
export interface LineaRecibida {
  indice: number
  productoId: string
  descripcion: string
  /** Lo que dice el papel del proveedor. */
  cantidadFacturada: number
  enBultos: boolean
  entro: boolean
  /** Cuánto entró al stock. `null` si no entró. */
  cantidadIngresada: number | null
  /** Por qué no entró, en el idioma del negocio. `null` si entró. */
  motivo: string | null
}

export interface RecepcionDeFactura {
  facturaId: string
  lineas: LineaRecibida[]
  resumen: { lineas: number; entraron: number; pendientes: number }
}

export const comprasApi = {
  /** Sin proveedor: las pendientes de pago (cuentas por pagar). */
  facturas: (proveedorId?: string) =>
    http.get<FacturaCompra[]>(
      `/facturas-compra${proveedorId ? `?proveedorId=${proveedorId}` : ''}`,
    ),
  /**
   * `claveIdempotencia` es la identidad de ESTA compra: la misma en cada
   * reintento, así la compra sin número no se carga dos veces si se corta la
   * señal (revisión del 28-11-2026). Un servidor de antes la ignora.
   */
  registrar: (body: {
    proveedorId: string
    fecha: string
    /** Obligatorio solo cuando es factura. */
    numeroDocumento?: string
    /** Por defecto factura. Boleta y sin documento no dan crédito fiscal. */
    tipoDocumento?: TipoDocumentoCompra
    items: ArticuloCompraInput[]
    /**
     * El total del impuesto a las bebidas de un código, corregido a mano para
     * que calce con la factura (el proveedor redondea a su manera).
     */
    correccionesIla?: Array<{ codigo: CodigoIla; monto: number }>
    /** Hasta cuándo hay para pagarla (AAAA-MM-DD), opcional. */
    fechaVencimiento?: string
    /** Solo la nota de crédito: la factura que corrige y si se devolvió la mercadería. */
    facturaReferenciaId?: string
    devuelveMercaderia?: boolean
  }, claveIdempotencia?: string) =>
    http.post<{ id: string; total?: number; rebajadoDeLaFactura?: number }>('/facturas-compra', {
      ...body,
      ...(claveIdempotencia ? { claveIdempotencia } : {}),
    }),
  /**
   * Paga una parte de la factura. `claveIdempotencia` es la identidad de ESTE
   * abono: la misma en cada reintento, así no se paga dos veces.
   */
  abonar: (id: string, body: { cuentaId: string; medioPago: string; monto: number; claveIdempotencia: string }) =>
    http.post<{ abonado: number; saldo: number; estado: string; yaEstaba: boolean }>(
      `/facturas-compra/${id}/abonos`,
      body,
    ),
  /** Pone o corrige a mano la fecha de vencimiento. `null` la borra. */
  cambiarVencimiento: (id: string, fechaVencimiento: string | null) =>
    http.patch<void>(`/facturas-compra/${id}/vencimiento`, { fechaVencimiento }),
  pagar: (id: string, body: { cuentaId: string; medioPago: string }) =>
    http.patch<void>(`/facturas-compra/${id}/pagar`, body),
  /**
   * Anular pide la clave de un administrador (revisión del 28-11-2026): saca
   * del stock lo que la compra metió, revierte el costo y borra la deuda.
   */
  anular: (id: string, clave: string) => http.patch<void>(`/facturas-compra/${id}/anular`, { clave }),
  /**
   * Qué de esta factura entró de verdad al inventario.
   *
   * Cargar la factura y que la mercadería entre son dos cosas distintas, y
   * hasta ahora la segunda pasaba en silencio. La respuesta sale del kardex,
   * que es donde la mercadería está o no está.
   */
  recepcion: (id: string) => http.get<RecepcionDeFactura>(`/facturas-compra/${id}/recepcion`),
  /**
   * Vuelve a intentar meter al inventario un renglón que no había entrado.
   *
   * El motivo casi siempre se arregla en otra pantalla (al producto le sacan la
   * marca "lo arma la cocina" y su ficha se abre sola), pero el evento de la
   * compra ya pasó. Sin esto habría que anular la factura y rehacerla entera
   * para meter un renglón. Devuelve el acuse actualizado.
   */
  reintentarRecepcion: (id: string, indice: number) =>
    http.post<RecepcionDeFactura>(`/facturas-compra/${id}/recepcion/${indice}/reintentar`, {}),
  /**
   * Cómo llama este proveedor a cada producto tuyo.
   *
   * Viene todo junto y no de a una consulta por renglón: cargar una factura son
   * veinte renglones, y veinte viajes al servidor mientras alguien tipea harían
   * que la propuesta llegara siempre tarde.
   */
  emparejamientos: (proveedorId: string) =>
    http.get<Emparejamiento[]>(`/facturas-compra/emparejamientos/${proveedorId}`),
  /**
   * Lee el XML de la factura del proveedor y la deja lista para confirmar. No
   * guarda nada. El archivo viaja en base64 tal cual está en el disco: los DTE
   * vienen en ISO-8859-1 y el servidor los decodifica con lo que declaran.
   */
  leerXml: (archivo: string) =>
    http.post<{ facturas: FacturaLeida[] }>('/facturas-compra/xml/leer', { archivo }),
  /**
   * Confirma una factura del XML. Solo viaja qué producto es cada renglón: los
   * montos el servidor los vuelve a leer del archivo.
   */
  /** Lo que llegó a la casilla de facturas, y la dirección de la casilla. */
  bandeja: () => http.get<BandejaDeFacturas>('/facturas-compra/bandeja'),
  /** El XML de un documento de la bandeja, en base64 y tal cual llegó. */
  archivoDeLaBandeja: (id: string) =>
    http.get<{ nombreArchivo: string; archivo: string }>(`/facturas-compra/bandeja/${id}/archivo`),
  descartarDeLaBandeja: (id: string) => http.patch<void>(`/facturas-compra/bandeja/${id}/descartar`),
  /** Las fotos de facturas por revisar, y la llave del QR del negocio. */
  fotos: () => http.get<FotosDeFacturas>('/facturas-compra/fotos'),
  /** Cambia el QR: el impreso deja de servir. */
  cambiarQrDeFotos: () => http.post<{ llave: string }>('/facturas-compra/fotos/llave'),
  /** La foto leída como factura: el XML que se confirma (base64) y la factura lista para revisar. */
  fotoLeida: (id: string) =>
    http.get<{ archivo: string; facturas: FacturaLeida[] }>(`/facturas-compra/fotos/${id}/leida`),
  /** La foto para mirarla; quien la usa revoca la URL. */
  imagenDeLaFoto: (id: string) => bajarComoUrl(`/facturas-compra/fotos/${id}/imagen`),
  descartarFoto: (id: string) => http.patch<void>(`/facturas-compra/fotos/${id}/descartar`),
  volverALeerFoto: (id: string) => http.post<void>(`/facturas-compra/fotos/${id}/volver-a-leer`),
  cargarXml: (body: {
    archivo: string
    tipoDte: number
    folio: number
    rutEmisor: string
    renglones: RenglonConfirmado[]
    /** La fecha de vencimiento que se ve en pantalla, si se corrigió (AAAA-MM-DD). */
    fechaVencimiento?: string
    /** Solo la nota de crédito: si la mercadería volvió al proveedor. */
    devuelveMercaderia?: boolean
  }) =>
    http.post<{
      id: string
      total: number
      proveedorNuevo: boolean
      productosConIlaNuevo?: string[]
      rebajadoDeLaFactura?: number
    }>(
      '/facturas-compra/xml/cargar',
      body,
    ),
}

export interface EnvasesEnPoderMio {
  proveedorId: string
  proveedor: string
  recibidos: number
  devueltos: number
  /** Lo que todavía le debo. Nunca baja de cero. */
  enPoderMio: number
}

/**
 * LOS CAJONES QUE LE DEBO A LA FERIA.
 *
 * Inverso del envase retornable de la botillería: acá no se le cobra a nadie,
 * pero los cajones que no vuelven se pagan igual.
 */
export const envasesProveedorApi = {
  saldos: () => http.get<EnvasesEnPoderMio[]>('/envases-proveedor'),
  registrar: (body: {
    proveedorId: string
    recibidos?: number
    devueltos?: number
    nota?: string
  }) => http.post<{ id: string }>('/envases-proveedor', body),
}
