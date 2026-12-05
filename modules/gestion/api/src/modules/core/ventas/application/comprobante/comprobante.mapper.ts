import type { EstadoSiiDeVenta } from '../ports/estado-sii-venta.port';
import { ComprobanteVenta } from '../../domain/entities/comprobante-venta.entity';

export interface LineaVentaDTO {
  id: string;
  productoId: string | null;
  descripcion: string;
  cantidad: number;
  /**
   * 'un', 'kg', 'lt'... La que se guardó al vender. Sin ella la lista decía
   * "0.5 Jamón pierna": medio kilo que se leía como media unidad.
   */
  unidadMedida: string;
  precioUnitario: number;
  /** Precio unitario FINAL (IVA incluido); null si la línea es modo neto. */
  precioUnitarioBruto: number | null;
  tasaIva: number;
  /** Rebaja aplicada a la línea, en pesos brutos. 0 = sin descuento. */
  descuento: number;
  /** La parte de `descuento` que es redondeo del precio, no rebaja. Solo en las ventas. */
  redondeo?: number;
  subtotal: number;
  /** Solo en el renglón del casco: la garantía de un envase retornable, sin IVA. */
  garantiaEnvase?: boolean;
}

export interface ReceptorDTO {
  rut: string;
  razonSocial: string | null;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
}

export interface ComprobanteDTO {
  id: string;
  tipoDocumento: string;
  clienteId: string;
  fecha: string;
  estado: string;
  /** 'contado' | 'credito' | 'sin_costo'. Dato FISCAL del DTE, no el medio con
   *  el que se pagó: eso vive en tesorería (ver `medioPago` más abajo). */
  formaPago: string;
  folio: number | null;
  /**
   * El folio que lleva la boleta impresa: fiscal lo asigna al emitir, en la
   * misma llamada de la venta. `folio` (arriba) recién se llena cuando el SII
   * acepta el documento, media hora después o más; hasta entonces este es el
   * único número que coincide con el papel que se llevó el cliente. `null` en
   * el comprobante interno y en la venta que quedó sin folio. Lo llenan el
   * listado y el detalle.
   */
  folioAsignado?: number | null;
  /**
   * EN QUÉ VA SU BOLETA ANTE EL SII: 'aceptada', 'esperando', 'trabada',
   * 'sin_boleta' o 'rechazada' (ver `EstadoSiiVentaPort`). `null` en el
   * comprobante interno y en la venta de un negocio que no emite. Lo llenan el
   * listado y el detalle; un front anterior lo ignora.
   */
  estadoSii?: EstadoSiiDeVenta | null;
  /** La venta sin boleta que el sistema dejó de intentar: el administrador la emite con un botón. */
  boletaSePuedeEmitir?: boolean;
  /**
   * Lo que dijo el SII cuando la rechazó, para corregirla. Solo en la
   * rechazada que lo tenga; lo llenan el listado y el detalle.
   */
  motivoRechazoSii?: string | null;
  /**
   * Cuántas veces se volvió a mandar al SII sin corregir nada. El tope es dos
   * (`MAXIMO_REENVIOS_SIN_CAMBIOS`): la pantalla deja de ofrecer "sin cambios".
   */
  reenviosSinCambios?: number;
  correlativo: number | null;
  /**
   * Medio real con el que entró la plata ('efectivo', 'debito'...). Solo lo
   * llena el DETALLE (`GET /ventas/:id`): en el listado saldría una consulta
   * por fila, o sea un N+1 sobre la pantalla que más se usa.
   */
  medioPago?: string | null;
  /**
   * Con qué tarjeta se pagó, cuando el cobro pasó por la máquina integrada:
   * marca, últimos cuatro y autorización. Solo en el DETALLE, igual que el
   * medio. Es lo que la reimpresión necesita para que la copia diga lo mismo
   * que el papel original.
   */
  tarjeta?: { marca: string | null; ultimos4: string | null; autorizacion: string | null } | null;
  /** Quién hizo la venta. `null` si la creó un proceso sin usuario. */
  vendedor?: string | null;
  /**
   * Plata ya devuelta con notas de crédito. 0 = no se devolvió nada. Sin esto,
   * una venta devuelta seguía sumando entera en los totales del día.
   */
  acreditado?: number;
  /**
   * La guía de despacho que esta venta factura, o null si nació sola.
   *
   * Se expone para poder EXPLICARLO: una venta que no descontó stock, sin este
   * dato, parece un error del sistema.
   */
  remitoOrigenId: string | null;
  /**
   * A quién se le emitió, tal como quedó congelado al emitir: lo que tiene que
   * llevar impreso el papel de la factura (RUT, razón social, giro y
   * dirección). `null` en el borrador y en la boleta al consumidor final. Un
   * front anterior lo ignora.
   */
  receptor?: ReceptorDTO | null;
  lineas: LineaVentaDTO[];
  totales: {
    netoGravado: number;
    exento: number;
    iva: number;
    total: number;
  };
}

export class ComprobanteMapper {
  static aDTO(c: ComprobanteVenta): ComprobanteDTO {
    const totales = c.totales();
    return {
      id: c.id.toString(),
      tipoDocumento: c.tipoDocumento.codigo,
      clienteId: c.clienteId.toString(),
      fecha: c.fecha.toISOString(),
      estado: c.estado.codigo,
      formaPago: c.formaPago.valor,
      correlativo: c.correlativo,
      remitoOrigenId: c.remitoOrigenId?.toString() ?? null,
      folio: c.folio,
      reenviosSinCambios: c.reenviosSinCambios,
      receptor:
        c.receptor === null || c.receptor.esConsumidorFinal()
          ? null
          : {
              rut: c.receptor.rut.valor,
              razonSocial: c.receptor.razonSocial,
              giro: c.receptor.giro,
              direccion: c.receptor.direccion,
              comuna: c.receptor.comuna,
              ciudad: c.receptor.ciudad,
            },
      lineas: c.lineas.map((l) => ({
        id: l.id.toString(),
        productoId: l.productoId ? l.productoId.toString() : null,
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        unidadMedida: l.unidadMedida,
        precioUnitario: l.precioUnitario.pesos,
        precioUnitarioBruto: l.precioUnitarioBruto ? l.precioUnitarioBruto.pesos : null,
        tasaIva: l.tasaIva.porcentaje,
        descuento: l.descuento.pesos,
        redondeo: l.redondeo.pesos,
        subtotal: l.subtotal().pesos,
        // Solo en el casco: así la nota que lo devuelve lo devuelve sin IVA.
        ...(l.esGarantiaDeEnvase() ? { garantiaEnvase: true } : {}),
      })),
      totales: {
        netoGravado: totales.netoGravado.pesos,
        exento: totales.exento.pesos,
        iva: totales.iva.pesos,
        total: totales.total.pesos,
      },
    };
  }
}




