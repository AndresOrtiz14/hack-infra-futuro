import { Injectable } from '@nestjs/common';
import { MaquinaDelProveedor, MaquinasDelProveedorPort } from '../../domain/ports/maquinas-del-proveedor.port';
import { MaquinaNoEncontradaEnElProveedorException } from '../../pagos.exceptions';

/** Las dos máquinas de toda cuenta simulada: una ya integrada y otra por integrar. */
export const MAQUINA_SIMULADA_INTEGRADA = 'SIMULADA_S1__SIM0000000001';
export const MAQUINA_SIMULADA_NORMAL = 'SIMULADA_S1__SIM0000000002';

/**
 * Las máquinas de la cuenta simulada. Pasar la segunda a modo integrado queda
 * recordado en memoria (por token), así la pantalla ve el cambio al volver a
 * listar, como con una Point de verdad.
 */
@Injectable()
export class SimuladoMaquinasAdapter implements MaquinasDelProveedorPort {
  private readonly integradasPorToken = new Map<string, Set<string>>();

  listar(secreto: string): Promise<MaquinaDelProveedor[]> {
    const integradas = this.integradasPorToken.get(secreto) ?? new Set<string>();
    return Promise.resolve(
      [MAQUINA_SIMULADA_INTEGRADA, MAQUINA_SIMULADA_NORMAL].map((serial) => ({
        serial,
        modelo: 'Simulada S1',
        serieEnLaEtiqueta: serial.split('__')[1],
        modo: serial === MAQUINA_SIMULADA_INTEGRADA || integradas.has(serial) ? 'integrado' : 'normal',
      })),
    );
  }

  pasarAModoIntegrado(secreto: string, serial: string): Promise<void> {
    if (serial !== MAQUINA_SIMULADA_INTEGRADA && serial !== MAQUINA_SIMULADA_NORMAL) {
      return Promise.reject(new MaquinaNoEncontradaEnElProveedorException('la cuenta simulada'));
    }
    const integradas = this.integradasPorToken.get(secreto) ?? new Set<string>();
    integradas.add(serial);
    this.integradasPorToken.set(secreto, integradas);
    return Promise.resolve();
  }
}
