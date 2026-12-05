import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DesactivacionDeCuentaPort } from '../../../application/ports/desactivacion-de-cuenta.port';
import { DestinoPorMedioRepository } from '../../../domain/repositories/destino-por-medio.repository';
import {
  CuentaConTurnoAbiertoException,
  CuentaEsDestinoDeMedioException,
  CuentaNoEncontradaException,
} from '../../../tesoreria.exceptions';
import { InMemoryCuentaRepository } from './in-memory-cuenta.repository';
import { InMemoryCierreCajaRepository } from './in-memory-cierre-caja.repository';

/**
 * Doble en memoria de `DesactivacionDeCuentaPort`: mismas reglas y mismos
 * errores, en secuencia. Lo que NO prueba (igual que todos los dobles de este
 * módulo): el lock de la fila y el cruce con una apertura simultánea — eso
 * solo se verifica contra Postgres, en `test/concurrencia/b1-*.e2e-spec.ts`.
 */
export class InMemoryDesactivacionDeCuenta implements DesactivacionDeCuentaPort {
  constructor(
    private readonly cuentas: InMemoryCuentaRepository,
    private readonly cierres: InMemoryCierreCajaRepository,
    private readonly destinos: DestinoPorMedioRepository | null = null,
  ) {}

  async desactivar(cuentaId: UniqueEntityId): Promise<void> {
    const cuenta = await this.cuentas.buscarPorId(cuentaId);
    if (cuenta === null) {
      throw new CuentaNoEncontradaException(cuentaId.toString());
    }
    if (!cuenta.activa) {
      return;
    }
    const turno = await this.cierres.buscarAbiertoPorCuenta(cuentaId);
    if (turno !== null) {
      throw new CuentaConTurnoAbiertoException(cuenta.nombre, turno.fecha);
    }
    const usos = (await this.destinos?.listar()) ?? [];
    const propios = usos.filter((d) => d.cuentaId.equals(cuentaId));
    if (propios.length > 0) {
      throw new CuentaEsDestinoDeMedioException(
        cuenta.nombre,
        propios.map((d) => ({ medio: d.medio, local: null })),
      );
    }
    cuenta.desactivar(); // lanza CuentaConSaldoException si tiene plata
    await this.cuentas.guardar(cuenta);
  }
}
