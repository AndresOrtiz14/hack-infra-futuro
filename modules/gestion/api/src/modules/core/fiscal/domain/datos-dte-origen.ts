export interface EmisorFiscal {
  rut: string;
  razonSocial: string;
  giro: string;
  actividadEconomica: number[];
  direccionOrigen: string;
  comunaOrigen: string;
  fechaResolucion: string;
  numeroResolucion: number;
  /**
   * Código de sucursal del SII (`CdgSIISucur`), el que el contribuyente declaró
   * al inscribir el local. `null` en la casa matriz y en los locales que
   * todavía no lo tienen cargado.
   *
   * Es lo que identifica al local ante el SII. El NÚMERO del documento no
   * sirve para eso: los folios salen de un CAF que el SII le da al RUT de la
   * empresa, no a la sucursal, así que la secuencia es una sola para todo el
   * negocio.
   */
  codigoSucursalSii: string | null;
}

export interface ReceptorDte {
  rut: string;
  razonSocial: string | null;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
}

export interface TotalesDte {
  neto: number;
  exento: number;
  iva: number;
  total: number;
}

export interface DetalleDte {
  numeroLinea: number;
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  monto: number;
  exenta: boolean;
  unidadMedida: string;
  /**
   * Descuento de ESTA línea, en porcentaje o en pesos. Uno de los dos, no los
   * dos.
   *
   * `monto` ya viene con el descuento aplicado: el SII quiere la línea neta y
   * además el descuento declarado aparte, porque lo recalcula y compara.
   */
  descuentoPct?: number;
  descuentoMonto?: number;
  /**
   * El casco: la garantía de un envase retornable, sin IVA. Viene también
   * `exenta`, y la factura la declara como garantía (ver `garantia-de-envases`).
   */
  garantiaEnvase?: boolean;
}

/**
 * UN DESCUENTO (O RECARGO) SOBRE TODO EL DOCUMENTO, no sobre una línea.
 *
 * Es el "10% a todo" que el comerciante hace al cerrar la venta. Va en su
 * propio bloque y no repartido entre las líneas, porque repartirlo obliga a
 * redondear cada una y la suma deja de cuadrar contra el total.
 */
export interface DescuentoGlobalDte {
  /** `D` descuento, `R` recargo. */
  tipo: 'D' | 'R';
  /** Qué decirle al que lee el papel. */
  glosa?: string | null;
  /** `%` o `$`. */
  tipoValor: '%' | '$';
  valor: number;
  /** Si golpea a los ítems exentos en vez de a los afectos, que es lo raro. */
  sobreExentos?: boolean;
}

export interface ReferenciaDte {
  tipoDocumento: string;
  numero: number;
  fecha: Date;
  motivo: string | null;
  codigoReferencia: number;
  /**
   * `CodRef` cuando no es un número.
   *
   * En factura el código de referencia es un número corto y cerrado (1 anula,
   * 2 corrige texto, 3 corrige montos). EN BOLETA NO: ahí el SII lo declara
   * alfanumérico de hasta 18, "establecido por la Empresa". Eso es lo que
   * permite marcar las boletas del set de certificación con `SET`, que es como
   * el propio set pide referenciar cada caso.
   */
  codigoTexto?: string;
  folioReferencia: number | null;
  tipoDteReferencia: number | null;
}

export interface DatosDteOrigen {
  emisor: EmisorFiscal;
  fechaEmision: Date;
  /**
   * Si el precio y el monto de CADA LÍNEA llevan el IVA adentro.
   *
   * Importa solo en boleta, y ahí importa mucho: el SII suma las líneas y las
   * contrasta contra el total. Si las líneas van netas y el total bruto, no
   * cuadran y el documento vuelve con el reparo 260 ("Monto Total No Cuadra
   * con Parciales"), que es lo que pasaba con TODA boleta que emitía el
   * sistema, porque la venta guarda sus líneas en neto.
   *
   * La forma correcta de resolverlo no es convertir las líneas a bruto: eso
   * redondea cada una por su cuenta y la suma se va en un peso justo en las
   * ventas de varias líneas. Se declara con `IndMntNeto`, que es el indicador
   * que el SII tiene para esto, y los montos quedan como los calculó la venta.
   *
   * Por defecto NETO, que es como habla el resto del sistema. Va en `true`
   * cuando la fuente entrega precios con IVA incluido, como el set de pruebas.
   */
  lineasConIva?: boolean;
  formaPago?: number;
  /**
   * SOLO EN GUÍA DE DESPACHO, y las dos juntas describen un traslado.
   *
   * `indicadorTraslado` dice POR QUÉ se mueve la mercadería: 1 la operación es
   * una venta, 5 es un traslado interno entre bodegas del mismo negocio. En un
   * traslado interno los datos del receptor son los del propio emisor, porque
   * nadie le está vendiendo a nadie.
   *
   * `tipoDespacho` dice QUIÉN la mueve: 1 por cuenta del comprador, 2 por
   * cuenta del emisor hasta el local del comprador.
   */
  tipoDespacho?: number;
  indicadorTraslado?: number;
  /**
   * SOLO EN GUÍA DE DESPACHO: a dónde va la mercadería (`Transporte` en el
   * XML). En el traslado entre locales es el local que recibe.
   */
  transporte?: { direccionDestino: string | null; comunaDestino: string | null };
  receptor: ReceptorDte;
  totales: TotalesDte;
  detalles: DetalleDte[];
  /** Los que van sobre el documento entero. Vacío o ausente es lo normal. */
  descuentosGlobales?: DescuentoGlobalDte[];
  referencia: ReferenciaDte | null;
  /**
   * CUANDO UN DOCUMENTO SE REFIERE A MÁS DE UNA COSA.
   *
   * Una nota de crédito del set de certificación lleva DOS: la que apunta a la
   * factura que corrige, y la que marca qué caso del set está respondiendo. Con
   * una sola, el SII sabe qué corrige pero no sabe qué caso es, o al revés.
   *
   * Si viene, manda sobre `referencia`. El esquema admite hasta 40.
   */
  referencias?: ReferenciaDte[];
}
