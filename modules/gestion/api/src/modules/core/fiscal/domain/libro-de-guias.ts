/**
 * EL LIBRO DE GUÍAS DE DESPACHO DE UN MES (24-10-2026).
 *
 * Es el único libro que el SII le sigue exigiendo a quien emite todo
 * electrónico: el de compras y ventas lo reemplazó el Registro de Compras y
 * Ventas (Res. Ex. SII N° 61 de 2017), pero la letra c) del resolutivo 8° de la
 * Res. Ex. N° 45 de 2003 sigue vigente. Se lleva por mes, con cada guía y la
 * factura que la cubre al cierre del mes, y NO se manda al SII salvo que lo
 * pida en una fiscalización: ahí hay que entregarlo, con el número de la
 * notificación.
 *
 * Esto arma el contenido desde las guías electrónicas emitidas; el XML y su
 * firma los pone `ArchivoDelLibroDeGuiasPort`.
 */

/** Una guía electrónica del mes, como la guarda fiscal, con lo que se sabe de su despacho. */
export interface GuiaDelPeriodo {
  folio: number;
  fecha: Date;
  /** El estado ante el SII: `rechazado` es un folio que se quemó sin documento. */
  estado: string;
  /** 1 venta, 5 traslado interno. */
  indicadorTraslado: number;
  rutReceptor: string;
  razonSocialReceptor: string | null;
  neto: number;
  iva: number;
  total: number;
  /** El despacho se anuló después de emitir la guía. */
  anulada: boolean;
  /** La factura que la cubrió, si se facturó dentro del mes. */
  factura: { tipoDte: number; folio: number; fecha: Date } | null;
}

export interface LineaDelLibroDeGuias {
  folio: number;
  anulado?: 1 | 2;
  tipoOperacion: number;
  fecha: Date;
  rutContraparte: string;
  razonSocialContraparte?: string;
  montoNeto: number;
  tasaImpuesto?: number;
  iva: number;
  montoTotal: number;
  referencia?: { tipoDoc: number; folio: number; fecha: Date };
}

export interface ResumenDelLibroDeGuias {
  foliosAnulados: number;
  guiasAnuladas: number;
  guiasDeVenta: number;
  montoGuiasDeVenta: number;
  traslados: Array<{ tipoTraslado: number; cantidadGuias: number; montoGuias: number }>;
}

const VENTA = 1;

export function armarLibroDeGuias(guias: GuiaDelPeriodo[]): {
  resumen: ResumenDelLibroDeGuias;
  lineas: LineaDelLibroDeGuias[];
} {
  const lineas = [...guias]
    .sort((a, b) => a.folio - b.folio)
    .map((g): LineaDelLibroDeGuias => {
      // 1: el folio se quemó sin que el SII aceptara la guía. 2: la guía se
      // emitió y después el despacho se anuló.
      const anulado = g.estado === 'rechazado' ? 1 : g.anulada ? 2 : undefined;
      return {
        folio: g.folio,
        ...(anulado !== undefined ? { anulado } : {}),
        tipoOperacion: g.indicadorTraslado,
        fecha: g.fecha,
        rutContraparte: g.rutReceptor,
        ...(g.razonSocialReceptor ? { razonSocialContraparte: g.razonSocialReceptor } : {}),
        montoNeto: g.neto,
        ...(g.iva > 0 ? { tasaImpuesto: 19 } : {}),
        iva: g.iva,
        montoTotal: g.total,
        ...(g.factura && anulado === undefined
          ? { referencia: { tipoDoc: g.factura.tipoDte, folio: g.factura.folio, fecha: g.factura.fecha } }
          : {}),
      };
    });

  const vigentes = lineas.filter((l) => l.anulado === undefined);
  const deVenta = vigentes.filter((l) => l.tipoOperacion === VENTA);
  const porTraslado = new Map<number, { cantidadGuias: number; montoGuias: number }>();
  for (const l of vigentes.filter((v) => v.tipoOperacion !== VENTA)) {
    const actual = porTraslado.get(l.tipoOperacion) ?? { cantidadGuias: 0, montoGuias: 0 };
    porTraslado.set(l.tipoOperacion, { cantidadGuias: actual.cantidadGuias + 1, montoGuias: actual.montoGuias + l.montoTotal });
  }
  return {
    lineas,
    resumen: {
      foliosAnulados: lineas.filter((l) => l.anulado === 1).length,
      guiasAnuladas: lineas.filter((l) => l.anulado === 2).length,
      guiasDeVenta: deVenta.length,
      montoGuiasDeVenta: deVenta.reduce((s, l) => s + l.montoTotal, 0),
      traslados: [...porTraslado.entries()]
        .sort(([a], [b]) => a - b)
        .map(([tipoTraslado, t]) => ({ tipoTraslado, ...t })),
    },
  };
}
