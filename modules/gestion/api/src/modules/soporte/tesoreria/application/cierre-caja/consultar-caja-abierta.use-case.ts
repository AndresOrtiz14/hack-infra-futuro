import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CierreCajaRepository } from '../../domain/repositories/cierre-caja.repository';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';

export interface CajaAbiertaDTO {
  id: string;
  cuentaId: string;
  /** Cómo se llama la caja del turno. La pantalla no siempre la tiene en su lista. */
  cuentaNombre: string;
  /** Fecha de apertura (desde cuándo corre el arqueo). */
  fecha: string;
  /** Con cuánto se abrió; null en cajas abiertas antes de que existiera la foto. */
  saldoAlAbrir: number | null;
}

/**
 * El turno abierto, para retomar el arqueo en la UI.
 *
 * SIN `cuentaId` DEVUELVE EL TURNO DEL LOCAL, que desde C2 es lo que el turno
 * es: el paraguas de todos los medios del local, no el arqueo de una cuenta
 * suelta. La pantalla preguntaba solo por SU caja, y por eso un turno abierto
 * sobre otra cuenta le resultaba invisible: mostraba "abrir" y el servidor
 * contestaba que ya había uno abierto, sin ninguna forma de llegar a cerrarlo.
 * Si la caja del turno además está desactivada, no aparece ni en la lista de
 * cuentas, así que preguntar por el local es la ÚNICA manera de encontrarlo.
 *
 * CON `cuentaId` mantiene el comportamiento viejo, que es lo que sigue
 * mandando el front desplegado: la API no puede romperse mientras backend y
 * front se despliegan por separado.
 */
export class ConsultarCajaAbiertaUseCase {
  constructor(
    private readonly cierres: CierreCajaRepository,
    private readonly cuentas: CuentaRepository,
  ) {}

  async execute(cuentaId?: string): Promise<CajaAbiertaDTO | null> {
    const cierre =
      cuentaId !== undefined
        ? await this.cierres.buscarAbiertoPorCuenta(UniqueEntityId.desde(cuentaId))
        : await this.cierres.buscarAbiertoPorLocal();
    if (cierre == null) {
      return null;
    }
    const cuenta = await this.cuentas.buscarPorId(cierre.cuentaId);
    return {
      id: cierre.id.toString(),
      cuentaId: cierre.cuentaId.toString(),
      cuentaNombre: cuenta?.nombre ?? 'Caja',
      fecha: cierre.fecha.toISOString(),
      saldoAlAbrir: cierre.saldoAlAbrir?.pesos ?? null,
    };
  }
}
