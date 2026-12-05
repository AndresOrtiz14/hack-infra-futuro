import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { FiltroComprobantes, normalizarFiltro } from '../../domain/repositories/filtro-comprobantes';
import { AcreditadoVentaPort } from '../ports/acreditado-venta.port';
import { FolioAsignadoVentaPort } from '../ports/folio-asignado-venta.port';
import { EstadoSiiLeido, EstadoSiiVentaPort } from '../ports/estado-sii-venta.port';
import { VendedorVentaPort } from '../ports/vendedor-venta.port';
import { ComprobanteDTO, ComprobanteMapper } from './comprobante.mapper';

export interface PaginaComprobantesDTO {
  items: ComprobanteDTO[];
  /** Cuántas ventas hay con ese filtro, ignorando la página. Dice si falta pedir más. */
  total: number;
  /** Los efectivamente aplicados, ya acotados: quien pide 999999 recibe el tope. */
  limite: number;
  offset: number;
}

/**
 * Una ventana del historial de ventas del tenant, no el historial entero: el
 * filtro (rango de fechas, estado, página) se resuelve en la base. El porqué
 * del tope está en `FiltroComprobantes`.
 */
export class ListarComprobantesUseCase {
  constructor(
    private readonly comprobantes: ComprobanteVentaRepository,
    private readonly vendedores: VendedorVentaPort,
    private readonly acreditado: AcreditadoVentaPort,
    private readonly folios: FolioAsignadoVentaPort,
    /** Opcional para no romper a quien lo arma sin él (las pruebas viejas): sin puerto no hay estado. */
    private readonly estadosSii?: EstadoSiiVentaPort,
  ) {}

  async execute(filtro?: FiltroComprobantes): Promise<PaginaComprobantesDTO> {
    const aplicado = normalizarFiltro(filtro);
    const pagina = await this.comprobantes.listar(aplicado);
    // Una sola consulta para todas las filas, no una por venta.
    const ids = pagina.items.map((c) => c.id.toString());
    const [nombres, devuelto, folios, estados] = await Promise.all([
      this.vendedores.nombresPorVenta(ids),
      this.acreditado.porVenta(ids),
      this.folios.porVenta(ids),
      this.estadosSii?.porVenta(ids) ?? Promise.resolve(new Map<string, EstadoSiiLeido>()),
    ]);
    return {
      items: pagina.items.map((c) => ({
        ...ComprobanteMapper.aDTO(c),
        vendedor: nombres.get(c.id.toString()) ?? null,
        acreditado: devuelto.get(c.id.toString()) ?? 0,
        folioAsignado: folios.get(c.id.toString()) ?? null,
        estadoSii: estados.get(c.id.toString())?.estado ?? null,
        boletaSePuedeEmitir: estados.get(c.id.toString())?.sePuedeEmitir ?? false,
        motivoRechazoSii: estados.get(c.id.toString())?.motivo ?? null,
      })),
      total: pagina.total,
      limite: aplicado.limite,
      offset: aplicado.offset,
    };
  }
}
