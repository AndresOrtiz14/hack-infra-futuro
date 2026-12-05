import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { diaChileno } from '@shared/domain/dia-chileno';
import { GastoRepository } from '../../domain/repositories/gasto.repository';
import { Gasto } from '../../domain/entities/gasto.entity';
import {
  ClaveParaAnularGastoDeHoyException,
  ClaveParaAnularGastoException,
  GastoNoEncontradoException,
} from '../../compras.exceptions';
import { ConfirmacionDeAdminPort } from '../ports/confirmacion-de-admin.port';
import { CierreDelGastoPort } from '../ports/cierre-del-gasto.port';

export interface AnularGastoInput {
  gastoId: string;
  /** La clave de un administrador. Hace falta si el gasto es de otro día, de otra persona o de un turno ya cerrado. */
  clave?: string;
  /** Quién lo está anulando (el usuario de la sesión). */
  usuarioId?: string | null;
}

/**
 * RN-15: anula un gasto registrado. Tras persistir, publica `gasto.anulado`
 * para que tesoreria reponga el monto en la cuenta.
 *
 * El gasto de HOY lo anula quien lo anotó (es corregir un error recién
 * hecho). Antes lo anulaba cualquiera con Gastos, aunque lo hubiera anotado
 * otro. Pide la clave de un administrador:
 *  - el de OTRO día: ese día ya se cerró, y anularlo cambia números que el
 *    dueño ya miró;
 *  - el de hoy que anotó otra persona;
 *  - el de hoy cuya plata salió de una caja que ya se cerró contando.
 * Los de antes de guardar quién los anotó (`null`) se anulan como siempre.
 */
export class AnularGastoUseCase {
  constructor(
    private readonly gastos: GastoRepository,
    private readonly publisher: EventPublisher,
    private readonly identidad: ConfirmacionDeAdminPort,
    private readonly cierres: CierreDelGastoPort,
  ) {}

  async execute(input: AnularGastoInput, ahora: Date = new Date()): Promise<void> {
    const gasto = await this.gastos.buscarPorId(UniqueEntityId.desde(input.gastoId));
    if (gasto == null) {
      throw new GastoNoEncontradoException(input.gastoId);
    }
    const falta = await this.porQueFaltaLaClave(gasto, input.usuarioId ?? null, ahora);
    if (falta !== null && !(input.clave && (await this.identidad.confirmar(input.clave)))) {
      throw falta === 'otro-dia' ? new ClaveParaAnularGastoException() : new ClaveParaAnularGastoDeHoyException(falta);
    }
    gasto.anular(); // lanza si ya estaba anulado
    await this.gastos.guardar(gasto);
    await this.publisher.publish(gasto.pullDomainEvents());
  }

  /** `null` si quien anula no necesita la clave; si no, por qué la necesita. */
  private async porQueFaltaLaClave(
    gasto: Gasto,
    usuarioId: string | null,
    ahora: Date,
  ): Promise<'otro-dia' | 'lo-anoto-otro' | 'caja-cerrada' | null> {
    if (gasto.dia < diaChileno(ahora)) return 'otro-dia';
    if (gasto.registradoPor !== null && gasto.registradoPor !== usuarioId) return 'lo-anoto-otro';
    if (await this.cierres.yaSeContoEnUnCierre(gasto.id.toString())) return 'caja-cerrada';
    return null;
  }
}
