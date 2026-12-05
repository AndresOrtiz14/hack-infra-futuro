import { CafRepository } from '../../domain/repositories/caf.repository';
import { ProveedorFoliosPort } from '../../domain/ports/proveedor-folios.port';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { Caf } from '../../domain/entities/caf.entity';
import { FoliosAsignadosSinCargarException } from '../../fiscal.exceptions';

export interface SolicitarCafInput {
  tipoDteCodigo: number;
  cantidad: number;
}

/**
 * Pedirle un CAF al SII y guardarlo. Lo usan el botón del dueño
 * (`POST /fiscal/cafs`) y el pedido automático de folios: el mismo camino, para
 * que un CAF pedido solo quede guardado igual que uno pedido a mano.
 */
export class SolicitarCafUseCase {
  constructor(
    private readonly proveedor: ProveedorFoliosPort,
    private readonly cafs: CafRepository,
  ) {}

  async execute(input: SolicitarCafInput): Promise<string> {
    return (await this.solicitar(input)).id.toString();
  }

  /** Lo mismo, devolviendo el CAF guardado: el pedido automático necesita su rango. */
  async solicitar(input: SolicitarCafInput): Promise<Caf> {
    const tipoDte = TipoDte.desdeCodigo(input.tipoDteCodigo);
    const solicitado = await this.proveedor.solicitarCaf(tipoDte, input.cantidad);

    const caf = Caf.crear({
      tipoDte,
      // Lo dice el proveedor, que es quien le preguntó al SII: el caso de uso
      // no tiene forma de saberlo sin adivinar.
      ambiente: solicitado.ambiente,
      rango: solicitado.rango,
      archivo: solicitado.archivo,
      fechaAutorizacion: solicitado.fechaAutorizacion,
    });

    // El SII ya entregó: si no lo alcanzamos a guardar, el rango igual quedó
    // asignado, y pedir de nuevo quemaría otro.
    try {
      await this.cafs.guardar(caf);
    } catch (error) {
      throw new FoliosAsignadosSinCargarException(
        { desde: solicitado.rango.desde, hasta: solicitado.rango.hasta },
        'no pudimos guardar el archivo de folios',
        error instanceof Error ? error.message : String(error),
      );
    }
    return caf;
  }
}
