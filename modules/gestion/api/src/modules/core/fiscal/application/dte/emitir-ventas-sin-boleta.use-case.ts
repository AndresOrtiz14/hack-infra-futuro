import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { CafRepository } from '../../domain/repositories/caf.repository';
import { VentaDetenidaSinBoleta, VentasSinBoletaPort } from '../../domain/ports/ventas-sin-boleta.port';
import { FaltanFoliosParaEmitirException } from '../../fiscal.exceptions';

export interface EmitirVentasSinBoletaOutput {
  /** Cuántas volvieron a la cola: salen con su boleta en el próximo minuto. */
  emitidas: number;
  /** Cuántas siguen esperando porque faltan folios de su documento. */
  sinFolios: number;
}

/** El código del SII del documento que le toca a la venta. */
function tipoDeLaVenta(venta: VentaDetenidaSinBoleta): TipoDte {
  if (venta.tipoDocumento === 'factura') return venta.afecta ? TipoDte.FACTURA : TipoDte.FACTURA_EXENTA;
  return venta.afecta ? TipoDte.BOLETA : TipoDte.BOLETA_EXENTA;
}

/**
 * EMITIR LAS VENTAS QUE QUEDARON SIN BOLETA.
 *
 * Usa el reintento que ya existía (la fila del buzón vuelve a la cola con los
 * intentos en cero): no arma el documento por otro camino, así que sale igual
 * que si hubiera salido a la primera, con el mismo manejador y las mismas
 * protecciones contra el folio doble.
 *
 * ANTES DE DEVOLVERLA MIRA SI HAY FOLIOS de su documento. Sin folios, volver a
 * la cola es fabricar el mismo fracaso otras tres horas: esa venta se queda
 * donde está y se cuenta. Si ninguna pudo salir por eso, se dice con el nombre
 * del documento que falta, que es lo único que el comerciante puede hacer.
 */
export class EmitirVentasSinBoletaUseCase {
  constructor(
    private readonly ventas: VentasSinBoletaPort,
    private readonly cafs: CafRepository,
  ) {}

  async execute(ventaIds: readonly string[] | null, hoy: Date): Promise<EmitirVentasSinBoletaOutput> {
    const detenidas = await this.ventas.detenidas(ventaIds);
    const hayFolios = new Map<number, boolean>();
    let emitidas = 0;
    let sinFolios = 0;
    let primerTipoSinFolios: number | null = null;

    for (const venta of detenidas) {
      const tipo = tipoDeLaVenta(venta);
      if (!hayFolios.has(tipo.codigo)) {
        hayFolios.set(tipo.codigo, (await this.cafs.cafVigentePara(tipo, hoy)) !== null);
      }
      if (!hayFolios.get(tipo.codigo)) {
        sinFolios++;
        primerTipoSinFolios ??= tipo.codigo;
        continue;
      }
      if (await this.ventas.devolverALaCola(venta.filaId)) emitidas++;
    }

    if (emitidas === 0 && primerTipoSinFolios !== null) {
      throw new FaltanFoliosParaEmitirException(primerTipoSinFolios);
    }
    return { emitidas, sinFolios };
  }
}
