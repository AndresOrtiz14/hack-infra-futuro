import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { PermisoDeReenvio, ReenviarAlSiiUseCase } from './reenviar-al-sii.use-case';

/** Cuántas a lo más de una vez: un sobre de boletas lleva hasta 500. */
const TOPE_POR_VEZ = 500;

export interface ReenviarRechazadasOutput {
  reenviadas: number;
  /** Las que no salieron, con lo que dijo el sistema de cada una. */
  sinReenviar: Array<{ ventaId: string; numero: number | null; motivo: string }>;
}

/**
 * "VOLVER A ENVIAR TODAS" (decisión del 18-10): cuando el SII rechaza un sobre
 * entero, casi siempre es por algo que no depende de cada boleta (el SII
 * estaba caído, un problema del envío), y abrirlas de a una no tiene sentido.
 *
 * Cada una pasa por el mismo camino que el botón de la venta, sin cambios: con
 * su tope de dos y su folio nuevo. La que no puede salir no frena a las demás;
 * se devuelve con su motivo. El permiso (administrador o su clave) se revisa
 * UNA vez, antes de la primera: una clave mala no gasta ningún folio.
 */
export class ReenviarRechazadasUseCase {
  constructor(
    private readonly comprobantes: ComprobanteVentaRepository,
    private readonly reenviar: ReenviarAlSiiUseCase,
  ) {}

  async execute(permiso: PermisoDeReenvio = {}): Promise<ReenviarRechazadasOutput> {
    await this.reenviar.revisarPermiso(permiso);
    const pagina = await this.comprobantes.listar({ estados: ['rechazada'], limite: TOPE_POR_VEZ, offset: 0 });
    const sinReenviar: ReenviarRechazadasOutput['sinReenviar'] = [];
    let reenviadas = 0;
    // De a una, en orden: cada una toma su folio del mismo contador.
    for (const venta of pagina.items) {
      try {
        await this.reenviar.yaAutorizado({ documentoId: venta.id.toString() });
        reenviadas += 1;
      } catch (error) {
        sinReenviar.push({
          ventaId: venta.id.toString(),
          numero: venta.correlativo,
          motivo: error instanceof Error ? error.message : 'No se pudo mandar',
        });
      }
    }
    return { reenviadas, sinReenviar };
  }
}
