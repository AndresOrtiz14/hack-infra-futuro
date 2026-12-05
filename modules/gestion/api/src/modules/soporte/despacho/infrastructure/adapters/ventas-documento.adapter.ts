import { Inject, Injectable, Optional } from '@nestjs/common';
import { CrearComprobanteBorradorUseCase } from '@modules/ventas/application/comprobante/crear-comprobante-borrador.use-case';
import { EmitirComprobanteUseCase } from '@modules/ventas/application/comprobante/emitir-comprobante.use-case';
import { ConsultarComprobanteUseCase } from '@modules/ventas/application/comprobante/consultar-comprobante.use-case';
import { RegistrarCobroUseCase } from '@modules/tesoreria/application/cobro/registrar-cobro.use-case';
import {
  ImputacionExcedePendienteException,
  MedioSinCuentaConfiguradaException,
} from '@modules/tesoreria/tesoreria.exceptions';
import { ClienteRepository } from '@modules/clientes/domain/repositories/cliente.repository';
import { ConsultarConfiguracionUseCase } from '@modules/tenancy/application/configuracion/consultar-configuracion.use-case';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { PedidoSinCuentaParaFiarException } from '../../despacho.exceptions';
import {
  DocumentoDePedidoPort,
  ItemParaDocumentar,
  VentaDelPedido,
} from '../../application/ports/documento-de-pedido.port';

/** Cumple `DocumentoDePedidoPort` con ventas y tesorería. */
@Injectable()
export class VentasDocumentoAdapter implements DocumentoDePedidoPort {
  constructor(
    private readonly crearBorrador: CrearComprobanteBorradorUseCase,
    private readonly emitir: EmitirComprobanteUseCase,
    private readonly consultar: ConsultarComprobanteUseCase,
    @Inject(RegistrarCobroUseCase) private readonly cobrar: RegistrarCobroUseCase,
    /** Para no fiarle a Consumidor final. Sin él (pruebas) no se mira. */
    @Optional() private readonly clientes?: ClienteRepository,
    /**
     * Para saber si el negocio emite con el SII (el módulo `fiscal`, el mismo
     * interruptor de Vender). Sin él (pruebas) sale boleta, como antes.
     */
    @Optional() private readonly configuracion?: ConsultarConfiguracionUseCase,
  ) {}

  async emitirVenta(input: {
    clienteId: string;
    items: ItemParaDocumentar[];
    clave?: string;
    fiado?: boolean;
  }): Promise<VentaDelPedido> {
    const fiado = input.fiado === true;
    if (fiado) await this.comprobarQueSeLePuedeFiar(input.clienteId);
    const tipoDocumento = await this.tipoDeDocumento();
    const { id } = await this.crearBorrador.execute({
      // La misma clave es la misma boleta: el reintento la recupera, y emitir
      // la que ya tiene número devuelve ese número.
      ...(input.clave !== undefined ? { claveIdempotencia: input.clave } : {}),
      tipoDocumento,
      clienteId: input.clienteId,
      fecha: new Date(),
      // Contado o crédito lo dice la parada: cobró en la puerta, o quedó
      // fiada. A crédito, la emisión mira el tope de fiado del cliente, igual
      // que en Vender, y si lo pasa no sale.
      formaPago: fiado ? 'credito' : 'contado',
      lineas: input.items.map((i) => ({
        productoId: i.productoId,
        descripcion: i.descripcion,
        cantidad: i.cantidad,
        // El precio del pedido es el que paga el cliente, IVA incluido.
        precioUnitarioBruto: Math.round(i.precioUnitario),
        // La del producto: el exento no paga IVA porque vaya en un camión.
        tasaIva: i.tasaIva ?? '19',
      })),
    });
    await this.emitir.execute({ documentoId: id });
    const venta = await this.consultar.execute(id);
    if (venta === null) {
      throw new Error(`La venta ${id} desapareció justo después de emitirla.`);
    }
    return { ventaId: id, total: venta.totales.total };
  }

  /**
   * SIN SII, EL REPARTO SALE CON COMPROBANTE INTERNO (hallazgo H13 de la
   * revisión del hallazgo D, 03-12-2026; el mismo error que el #61 de
   * encargos). El reparto emitía siempre "boleta": con el SII apagado, esa
   * boleta sin folio entraba al libro de ventas del contador con su IVA, como
   * si hubiera ido al SII. Sin SII sale `ticket`, que es el documento de ese
   * negocio; con SII, boleta como siempre.
   */
  private async tipoDeDocumento(): Promise<'boleta' | 'ticket'> {
    if (this.configuracion === undefined) return 'boleta';
    const config = await this.configuracion.execute({ tenantId: TenantContext.currentTenantId() });
    return config?.modulosActivos.includes('fiscal') === true ? 'boleta' : 'ticket';
  }

  /** Consumidor final no tiene cuenta donde dejar la deuda: no se le fía. */
  private async comprobarQueSeLePuedeFiar(clienteId: string): Promise<void> {
    if (this.clientes === undefined) return;
    const consumidorFinal = await this.clientes.buscarConsumidorFinal();
    if (consumidorFinal !== null && consumidorFinal.id.toString() === clienteId) {
      throw new PedidoSinCuentaParaFiarException();
    }
  }

  async registrarCobro(input: {
    ventaId: string;
    clienteId: string;
    monto: number;
    medioPago: string;
    cuentaId?: string;
    clave?: string;
  }): Promise<{ imputado: number }> {
    // A LA VENTA, HASTA LO QUE VALE (28-11-2026). El repartidor que cobró más
    // que la boleta (la promo la dejó más barata, o se equivocó al anotar)
    // hacía rechazar el cobro entero, y la ruta no se podía cerrar. Se le
    // imputa lo que vale y el resto lo mete suelto la rendición. Se mide
    // contra el total y no contra el pendiente para que el reintento del
    // cierre pida lo mismo con la misma clave.
    //
    // Y SI NO ES UNA VENTA, NADA: en el circuito con guía el pedido queda
    // atado a la guía, que se factura después en la oficina. Imputarle el
    // cobro a la guía dejaba la plata contra un documento que no es venta y
    // la factura de después sin pagar.
    const venta = await this.consultar.execute(input.ventaId);
    if (venta === null) return { imputado: 0 };
    const imputable = Math.min(Math.round(input.monto), Math.max(0, venta.totales.total - (venta.acreditado ?? 0)));
    if (imputable <= 0) return { imputado: 0 };
    try {
      await this.cobrar.execute({
        ...(input.clave !== undefined ? { claveIdempotencia: input.clave } : {}),
        clienteId: input.clienteId,
        fecha: new Date(),
        medioPago: input.medioPago,
        cuentaDestinoId: input.cuentaId,
        imputaciones: [
          { ventaId: input.ventaId, monto: imputable, saldoPendiente: imputable },
        ],
      });
    } catch (error) {
      // Cerrar la ruta no puede fallar por configuración de tesorería: sin
      // cuenta para el medio, la venta queda sin cobrar (como antes de C1
      // cuando no se elegía caja) y la rendición del día sale igual. Nunca a
      // la caja equivocada.
      if (error instanceof MedioSinCuentaConfiguradaException) {
        return { imputado: 0 };
      }
      // La venta ya estaba pagada por otro lado (la pagaron en el local): esa
      // plata no se le imputa, entra suelta. El cobro rechazado no deja su
      // clave, así que el reintento llega acá de nuevo y da lo mismo.
      if (error instanceof ImputacionExcedePendienteException) {
        return { imputado: 0 };
      }
      throw error;
    }
    return { imputado: imputable };
  }
}
