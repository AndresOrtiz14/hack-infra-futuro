import { FacturaCompra } from '../../domain/entities/factura-compra.entity';

export interface FacturaCompraListItem {
  id: string;
  proveedorId: string;
  numeroDocumento: string | null;
  /** 'factura' | 'boleta' | 'sin_documento'. */
  tipoDocumento: string;
  /** Si va al registro de compras del SII. */
  daCreditoFiscal: boolean;
  fecha: Date;
  estado: string;
  neto: number;
  iva: number;
  /** Lo que cobra aparte del neto y el IVA, como el impuesto a las bebidas. */
  otrosImpuestos: number;
  /** El impuesto a las bebidas por código, con su tasa. Vacío si no tiene. */
  ilaPorCodigo: Array<{ codigo: string; tasa: number; monto: number }>;
  total: number;
  /** Entró desde el XML del proveedor y no tipeada a mano. */
  desdeXml: boolean;
  /** Hasta cuándo hay para pagarla (AAAA-MM-DD), o null si no se sabe. */
  fechaVencimiento: string | null;
  /** Lo que ya se pagó con abonos. */
  abonado: number;
  /** Lo que falta pagar. 0 si está pagada o anulada. */
  saldo: number;
  /** Solo la nota de crédito: la factura que corrige. */
  facturaReferenciaId: string | null;
  /** Solo la nota de crédito: si la mercadería volvió al proveedor. */
  devuelveMercaderia: boolean;
}

/** Proyección de lectura de una factura para las listas (totales derivados). */
export function mapFacturaCompraListItem(factura: FacturaCompra): FacturaCompraListItem {
  const totales = factura.totales;
  return {
    id: factura.id.toString(),
    proveedorId: factura.proveedorId.toString(),
    numeroDocumento: factura.numeroDocumento,
    tipoDocumento: factura.tipoDocumento.codigo,
    daCreditoFiscal: factura.daCreditoFiscal(),
    fecha: factura.fecha,
    estado: factura.estado.codigo,
    neto: totales.neto.pesos,
    iva: totales.iva.pesos,
    otrosImpuestos: totales.otrosImpuestos.pesos,
    ilaPorCodigo: factura.ilaPorCodigo.map((i) => ({ ...i })),
    total: totales.total.pesos,
    desdeXml: factura.desdeXml,
    fechaVencimiento:
      factura.fechaVencimiento === null
        ? null
        : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(factura.fechaVencimiento),
    abonado: factura.abonado.pesos,
    saldo: factura.saldo.pesos,
    facturaReferenciaId: factura.facturaReferenciaId?.toString() ?? null,
    devuelveMercaderia: factura.devuelveMercaderia,
  };
}
