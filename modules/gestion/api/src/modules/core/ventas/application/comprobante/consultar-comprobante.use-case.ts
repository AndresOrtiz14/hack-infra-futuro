import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { MedioPagoVentaPort } from '../ports/medio-pago-venta.port';
import { AcreditadoVentaPort } from '../ports/acreditado-venta.port';
import { FolioAsignadoVentaPort } from '../ports/folio-asignado-venta.port';
import { EstadoSiiVentaPort } from '../ports/estado-sii-venta.port';
import { VendedorVentaPort } from '../ports/vendedor-venta.port';
import { ComprobanteDTO, ComprobanteMapper } from './comprobante.mapper';

export class ConsultarComprobanteUseCase {
  constructor(
    private readonly comprobantes: ComprobanteVentaRepository,
    private readonly medioPago: MedioPagoVentaPort,
    private readonly vendedores: VendedorVentaPort,
    private readonly acreditado: AcreditadoVentaPort,
    private readonly folios: FolioAsignadoVentaPort,
    /** Opcional para no romper a quien lo arma sin él (las pruebas viejas): sin puerto no hay estado. */
    private readonly estadosSii?: EstadoSiiVentaPort,
  ) {}

  async execute(comprobanteId: string): Promise<ComprobanteDTO | null> {
    const comprobante = await this.comprobantes.buscarPorId(UniqueEntityId.desde(comprobanteId));
    if (!comprobante) {
      return null;
    }
    // Solo acá y no en el listado: es una consulta por venta, y en la lista
    // sería un N+1 sobre la pantalla que más se abre.
    const medio = await this.medioPago.medioDe(comprobanteId);
    const tarjeta = medio === null ? null : await this.medioPago.tarjetaDe(comprobanteId);
    const nombres = await this.vendedores.nombresPorVenta([comprobanteId]);
    const devuelto = await this.acreditado.porVenta([comprobanteId]);
    const folios = await this.folios.porVenta([comprobanteId]);
    const estado = (await this.estadosSii?.porVenta([comprobanteId]))?.get(comprobanteId);
    return {
      ...ComprobanteMapper.aDTO(comprobante),
      medioPago: medio,
      tarjeta,
      vendedor: nombres.get(comprobanteId) ?? null,
      acreditado: devuelto.get(comprobanteId) ?? 0,
      folioAsignado: folios.get(comprobanteId) ?? null,
      estadoSii: estado?.estado ?? null,
      boletaSePuedeEmitir: estado?.sePuedeEmitir ?? false,
      motivoRechazoSii: estado?.motivo ?? null,
    };
  }
}
