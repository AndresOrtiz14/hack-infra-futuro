import { EventPublisher } from '@shared/application/event-publisher';
import { CodigoInvitacionRepository } from '../../domain/repositories/codigo-invitacion.repository';
import { CodigoInvitacionCanjeado } from '../../domain/events/codigo-invitacion-canjeado.event';
import {
  CodigoInvitacionAgotadoException,
  CodigoInvitacionNoEncontradoException,
} from '../../tenancy.exceptions';

export interface CanjearCodigoInvitacionInput {
  codigo: string;
  hoy?: Date;
}

export interface CanjearCodigoInvitacionOutput {
  usosRestantes: number;
}

/**
 * Canjea un código de invitación (onboarding). El dominio valida activo, no
 * vencido y con usos disponibles. Publica codigo-invitacion.canjeado.
 *
 * EL USO SE CONSUME ATÓMICO (auditoría 24-08, P5). Antes era leer, validar en
 * memoria y guardar la copia: dos personas canjeando el último uso en el mismo
 * instante entraban las dos y el contador subía una sola vez — un acceso
 * regalado contra un cupo de uno. Ahora la validación del dominio sigue
 * corriendo primero (es la que explica bien POR QUÉ no se puede: inactivo,
 * vencido o agotado), pero el consumo real es un UPDATE condicional en la
 * base: el que no trae fila perdió, y recibe "código agotado".
 */
export class CanjearCodigoInvitacionUseCase {
  constructor(
    private readonly codigos: CodigoInvitacionRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: CanjearCodigoInvitacionInput): Promise<CanjearCodigoInvitacionOutput> {
    const hoy = input.hoy ?? new Date();
    const codigo = await this.codigos.buscarPorCodigo(input.codigo);
    if (codigo == null) {
      throw new CodigoInvitacionNoEncontradoException(input.codigo);
    }
    // Valida sobre la foto leída y lanza el error preciso en los casos sin
    // carrera (inactivo, vencido, agotado). La mutación y el evento que esto
    // registra se DESCARTAN: la verdad la decide el UPDATE de abajo.
    codigo.canjear(hoy);
    codigo.pullDomainEvents();

    const canje = await this.codigos.consumirUso(codigo.codigo, hoy);
    if (canje === null) {
      // La foto decía que se podía y la base dijo que no: otro canje ganó la
      // carrera en el medio (o un admin lo desactivó justo ahí). Se relee para
      // dar el motivo real; si la relectura no explica nada, fue el cupo.
      const actual = await this.codigos.buscarPorCodigo(codigo.codigo);
      if (actual !== null) {
        actual.canjear(hoy); // lanza inactivo/vencido/agotado según corresponda
      }
      throw new CodigoInvitacionAgotadoException(codigo.codigo, codigo.usosMaximos);
    }

    // El evento se arma con el resultado ATÓMICO, no con la copia leída: bajo
    // concurrencia los usos restantes de la copia mienten.
    await this.publisher.publish([
      new CodigoInvitacionCanjeado(codigo.id.toString(), codigo.codigo, canje.usosRestantes),
    ]);
    return { usosRestantes: canje.usosRestantes };
  }
}
