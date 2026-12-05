import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { SobreEnvioRepository } from '../../domain/repositories/sobre-envio.repository';
import { SobreEnvio } from '../../domain/entities/sobre-envio.entity';

/**
 * Acción admin (Track G2): reabre un sobre 'sin_respuesta' (agotó el tope de
 * consultas sin veredicto del SII) para que el cron de veredictos vuelva a
 * consultarlo desde ya. Devuelve null si el sobre no existe.
 *
 * Es lo que hace el botón "Volver a consultar" (F4.4 del 01-12). Si el sobre
 * ya está 'enviado' (el doble toque, o lo reabrió otro), se devuelve tal cual:
 * ya se está consultando y no hay nada que reabrir.
 */
export class ReconsultarSobreUseCase {
  constructor(
    private readonly sobres: SobreEnvioRepository,
    private readonly hoy: () => Date = () => new Date(),
  ) {}

  async execute(sobreId: string): Promise<SobreEnvio | null> {
    const sobre = await this.sobres.buscarPorId(UniqueEntityId.desde(sobreId));
    if (sobre === null) {
      return null;
    }
    if (sobre.estado === 'enviado') {
      return sobre;
    }
    sobre.reabrirParaConsulta(this.hoy());
    await this.sobres.guardar(sobre);
    return sobre;
  }
}
