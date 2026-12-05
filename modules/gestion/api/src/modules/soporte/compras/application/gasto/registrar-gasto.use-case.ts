import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { EventPublisher } from '@shared/application/event-publisher';
import { Gasto } from '../../domain/entities/gasto.entity';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { GastoRepository } from '../../domain/repositories/gasto.repository';
import { localDelGasto } from '../../domain/local-del-gasto';
import { LocalDeLaCuentaPort } from '../ports/local-de-la-cuenta.port';
import { LocalesDelNegocioPort } from '../ports/locales-del-negocio.port';
import {
  CuentaNoDisponibleEnEsteLocalException,
  LocalDelGastoInvalidoException,
} from '../../compras.exceptions';

export interface RegistrarGastoInput {
  categoriaId: string;
  descripcion: string;
  /** Monto en CLP entero, > 0 (RN-13). */
  monto: number;
  fecha: Date;
  cuentaId: string;
  medioPago: string;
  /**
   * Id EXPLÍCITO del gasto (P5): lo pasa un caller que necesita que reintentar
   * sea reescribir la misma fila y no crear otra — hoy, la comisión de
   * Transbank, que deriva este id de su clave de abono. `guardar` es upsert
   * por PK, así que el mismo id dos veces es UN gasto. Sin id, se sortea uno
   * nuevo (comportamiento de siempre). También lo usa la pantalla de Gastos,
   * que deriva el id de la clave del intento: si el gasto ya existe, se
   * devuelve tal cual (sin reescribirlo, así un reintento no revive uno que
   * alguien anuló entremedio).
   */
  id?: string;
  /**
   * Dónde está parada la sesión: un local, o `null` en "Todos los locales".
   * Lo pone quien llama (el controller lo lee de la request); la aplicación no
   * mira el contexto.
   */
  localActivo: string | null;
  /**
   * Solo desde "Todos los locales" y con una cuenta del negocio: el local al
   * que va el gasto, o `null`/ausente para General del negocio. Parado en un
   * local se ignora: el gasto es de ese local.
   */
  localElegido?: string | null;
  /** General del negocio sin mirar la cuenta: la comisión de la máquina de tarjetas. */
  general?: boolean;
  /** Quién lo anota (el usuario de la sesión), para saber quién puede anularlo hoy sin clave. */
  registradoPor?: string | null;
  /** Si trae factura, su IVA en CLP (incluido en `monto`). Ausente o `null` = sin factura. */
  ivaFactura?: number | null;
}

export interface RegistrarGastoOutput {
  id: string;
}

/**
 * RN-13/RN-14: registra un gasto ya pagado. Tras persistir, publica
 * `gasto.registrado` para que tesoreria descuente el saldo de la cuenta.
 *
 * Antes de guardarlo decide de qué local es (`localDelGasto`), con el local de
 * la cuenta que le pregunta a tesorería. Una cuenta que no se puede usar desde
 * acá (la caja de otro local) se rechaza: antes el gasto quedaba anotado y la
 * plata no bajaba de ninguna caja.
 */
export class RegistrarGastoUseCase {
  constructor(
    private readonly gastos: GastoRepository,
    private readonly publisher: EventPublisher,
    private readonly cuentas: LocalDeLaCuentaPort,
    private readonly locales: LocalesDelNegocioPort,
  ) {}

  async execute(input: RegistrarGastoInput): Promise<RegistrarGastoOutput> {
    if (input.id) {
      const yaEsta = await this.gastos.buscarPorId(UniqueEntityId.desde(input.id));
      if (yaEsta) return { id: yaEsta.id.toString() };
    }
    const sucursalId = await this.localDelGasto(input);
    const gasto = Gasto.crear(
      {
        categoriaId: UniqueEntityId.desde(input.categoriaId),
        descripcion: input.descripcion,
        monto: Money.desdePesos(input.monto),
        fecha: input.fecha,
        cuentaId: UniqueEntityId.desde(input.cuentaId),
        medioPago: MedioPago.desdeCodigo(input.medioPago),
        sucursalId,
        registradoPor: input.registradoPor ?? null,
        ivaDeLaFactura: input.ivaFactura == null ? null : Money.desdePesos(input.ivaFactura),
      },
      input.id ? UniqueEntityId.desde(input.id) : undefined,
    );
    await this.gastos.guardar(gasto);
    await this.publisher.publish(gasto.pullDomainEvents());
    return { id: gasto.id.toString() };
  }

  private async localDelGasto(input: RegistrarGastoInput): Promise<string | null> {
    if (input.general === true) {
      return null;
    }
    const cuenta = await this.cuentas.localDe(input.cuentaId);
    if (cuenta === null) {
      throw new CuentaNoDisponibleEnEsteLocalException();
    }
    const resultado = localDelGasto({
      localDeLaCuenta: cuenta.sucursalId,
      localActivo: input.localActivo,
      localElegido: input.localElegido,
    });
    if ('cajaDeOtroLocal' in resultado) {
      throw new CuentaNoDisponibleEnEsteLocalException();
    }
    // El local elegido a mano desde "Todos los locales" tiene que ser uno de
    // verdad: el que sale de la caja o de la sesión ya lo es.
    const elegidoAMano =
      input.localActivo === null && cuenta.sucursalId === null && resultado.local !== null;
    if (elegidoAMano && !(await this.locales.estaAbierto(resultado.local as string))) {
      throw new LocalDelGastoInvalidoException();
    }
    return resultado.local;
  }
}
