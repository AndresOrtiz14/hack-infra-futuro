import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { EstadoIntentoPos } from '../../domain/value-objects/estado-intento-pos.vo';
import { IntentoCobroPosRepository } from '../../domain/repositories/intento-cobro-pos.repository';
import { CatalogoProveedoresTerminal } from '../../domain/ports/proveedor-terminal.port';
import {
  CancelarEnLaMaquinaException,
  CobroPosYaResueltoException,
  IntentoCobroPosModificadoException,
  IntentoCobroPosNoEncontradoException,
} from '../../pagos.exceptions';
import { LecturaCobroPos, LectorDeCobroPos } from '../lectura-cobro-pos';
import { ResolverMaquinaPort } from '../ports/resolver-maquina.port';
import {
  cancelarEnElProveedorSinFallar,
  guardarOReleer,
  preguntarAlProveedor,
  proveedorDeLaMaquina,
} from './hablar-con-la-maquina';

export interface CancelarCobroPosInput {
  intentoId: string;
}

/** Cuántas veces se reintenta si otro pedido cambió el cobro justo mientras se cancelaba. */
const VUELTAS_MAXIMAS = 3;

/**
 * La persona desiste de un cobro vivo (principio 6: se cancela donde se puede).
 *
 * Antes de cancelar se le pregunta al proveedor, porque lo que diga manda:
 *  - si el cliente ya pagó, el cobro queda aprobado y eso es lo que se responde
 *    (M0-RN1): nunca se cancela un pago hecho;
 *  - si la máquina lo tiene, se responde `CANCELAR_EN_LA_MAQUINA`: sacarlo de
 *    HiGestio dejaría al cliente pagando algo que el sistema ya no espera;
 *  - si no llegó a la máquina, o nadie sabe dónde está y la persona ya miró la
 *    máquina, se cancela aquí y se intenta sacarlo del proveedor.
 *
 * Cancelar dos veces es lo mismo que una: el segundo toque ve el cancelado.
 */
export class CancelarCobroPosUseCase {
  constructor(
    private readonly intentos: IntentoCobroPosRepository,
    private readonly maquinas: ResolverMaquinaPort,
    private readonly proveedores: CatalogoProveedoresTerminal,
    private readonly publisher: EventPublisher,
    private readonly lector: LectorDeCobroPos,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  async execute(input: CancelarCobroPosInput): Promise<LecturaCobroPos> {
    for (let vuelta = 1; ; vuelta += 1) {
      const intento = await this.intentos.buscarPorId(UniqueEntityId.desde(input.intentoId));
      if (intento === null) {
        throw new IntentoCobroPosNoEncontradoException(input.intentoId);
      }
      if (intento.estado.equals(EstadoIntentoPos.CANCELADO)) {
        return this.lector.leer(intento);
      }
      if (intento.estado.esFinal()) {
        throw new CobroPosYaResueltoException(intento.estado.codigo);
      }

      const ahora = this.reloj();
      const maquina = await this.maquinas.resolver(intento.terminalId.toString());
      const proveedor = proveedorDeLaMaquina(maquina, this.proveedores);
      const respuesta =
        proveedor !== null && maquina !== null ? await preguntarAlProveedor(proveedor, maquina, intento) : null;
      if (respuesta !== null) {
        intento.registrarConsulta(ahora);
        intento.aplicarRespuesta(respuesta, ahora);
      }

      if (intento.estado.estaVivo()) {
        try {
          intento.cancelar(ahora, { laMaquinaLoConfirma: respuesta?.estado === 'en_terminal' });
        } catch (error) {
          if (error instanceof CancelarEnLaMaquinaException && respuesta !== null) {
            // Lo que respondió el proveedor (la referencia, que la máquina lo
            // tiene) se guarda igual; si otro pedido ganó, no importa.
            await guardarOReleer(this.intentos, intento);
          }
          throw error;
        }
      }

      try {
        await this.intentos.guardar(intento);
      } catch (error) {
        if (error instanceof IntentoCobroPosModificadoException && vuelta < VUELTAS_MAXIMAS) {
          intento.pullDomainEvents();
          continue;
        }
        throw error;
      }
      await this.publisher.publish(intento.pullDomainEvents());

      if (intento.estado.equals(EstadoIntentoPos.CANCELADO) && proveedor !== null && maquina !== null) {
        await cancelarEnElProveedorSinFallar(proveedor, maquina, intento);
      }
      return this.lector.leer(intento);
    }
  }
}
