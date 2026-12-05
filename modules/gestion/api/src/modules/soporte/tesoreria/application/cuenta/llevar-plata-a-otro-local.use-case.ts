import { Money } from '@shared/domain/value-objects/money.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MovimientoCuenta } from '../../domain/entities/movimiento-cuenta.entity';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { ConfirmacionDeIdentidadPort } from '../ports/confirmacion-de-identidad.port';
import { CajasDeLosLocalesPort } from '../ports/cajas-de-los-locales.port';
import {
  ClaveIncorrectaException,
  CuentaNoEncontradaException,
  MotivoObligatorioException,
  PlataEntreLocalesInvalidaException,
  PlataEntreLocalesPideClaveException,
} from '../../tesoreria.exceptions';

export interface LlevarPlataAOtroLocalInput {
  /** La caja del local de donde sale la plata. */
  origenId: string;
  /** La caja del local adonde llega. */
  destinoId: string;
  monto: number;
  motivo: string;
  /** La clave de un administrador: siempre, también si el que la mueve lo es. */
  claveAdmin: string;
  /** Dos llamadas con la misma clave son UN solo traslado. */
  claveDeTraslado?: string;
  /**
   * El local donde está parada la sesión, o `null` en "Todos los locales".
   * Parado en un local, la plata sale de la caja de ESE local.
   */
  localDeLaSesion: string | null;
  /** Quien la mueve no es administrador: el error de "de más" no dice cuánto queda. */
  aCiegas?: boolean;
}

export interface LlevarPlataAOtroLocalOutput {
  saldoOrigen: number;
  saldoDestino: number;
  /** Los locales, para la bitácora y la pantalla. */
  localOrigen: string;
  localDestino: string;
}

/**
 * LLEVAR PLATA DE UN LOCAL A OTRO (24-10-2026, decisión del dueño).
 *
 * El sencillo que se lleva del Centro al Norte, o la recaudación que se junta
 * en un local. Hasta acá solo existía la transferencia general entre cuentas,
 * y hecha desde "Todos los locales" quedaba sin local: la plata salía de una
 * caja y entraba en otra sin que ninguno de los dos locales la viera pasar.
 *
 * Es UN solo movimiento con su local de cada lado: una salida en efectivo en la
 * caja del origen (la cuenta el arqueo de ese turno) y la entrada en la del
 * destino, en la misma transacción (`transferirAtomico`). Pide SIEMPRE la clave
 * de un administrador, porque saca efectivo de un cajón que el que lo cuenta al
 * cerrar no vio salir. Queda en la bitácora con los dos locales.
 */
export class LlevarPlataAOtroLocalUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly publisher: EventPublisher,
    private readonly confirmacion: ConfirmacionDeIdentidadPort,
    private readonly cajas: CajasDeLosLocalesPort,
  ) {}

  async execute(input: LlevarPlataAOtroLocalInput): Promise<LlevarPlataAOtroLocalOutput> {
    const monto = Money.desdePesos(input.monto);
    if (monto.esNegativo() || monto.esCero()) {
      throw new PlataEntreLocalesInvalidaException('Lo que llevas al otro local tiene que ser mayor que cero');
    }
    const motivo = (input.motivo ?? '').trim();
    if (motivo === '') {
      throw new MotivoObligatorioException('llevar plata a otro local');
    }
    const clave = (input.claveAdmin ?? '').trim();
    if (clave === '') {
      throw new PlataEntreLocalesPideClaveException();
    }
    if (!(await this.confirmacion.confirmar(clave))) {
      throw new ClaveIncorrectaException();
    }

    const locales = await this.cajas.localesDe([input.origenId, input.destinoId]);
    const origen = locales.get(input.origenId) ?? null;
    const destino = locales.get(input.destinoId) ?? null;
    if (origen === null || destino === null) {
      throw new PlataEntreLocalesInvalidaException(
        'Elige la caja de un local de cada lado: el banco y las billeteras son del negocio, no de un local',
      );
    }
    if (origen.sucursalId === destino.sucursalId) {
      throw new PlataEntreLocalesInvalidaException(
        'Las dos cajas son del mismo local. Para eso usa "Pasar plata entre cuentas"',
      );
    }
    if (input.localDeLaSesion !== null && input.localDeLaSesion.toLowerCase() !== origen.sucursalId.toLowerCase()) {
      throw new PlataEntreLocalesInvalidaException(
        'Desde este local solo puedes llevar plata de su caja. Para sacar de otro, entra a ese local',
      );
    }

    const referenciaBase = `entre-locales:${input.claveDeTraslado ?? UniqueEntityId.crear().toString()}`;
    const resultado = await this.cuentas.transferirAtomico(
      UniqueEntityId.desde(input.origenId),
      UniqueEntityId.desde(input.destinoId),
      referenciaBase,
      (cajaOrigen, cajaDestino) => {
        // El saldo se mira ACÁ ADENTRO, bajo el candado de las dos filas.
        if (cajaOrigen.saldo.pesos < monto.pesos) {
          throw new PlataEntreLocalesInvalidaException(
            input.aCiegas
              ? `Eso es más de lo que hay en la caja de ${origen.nombre}: revisa el monto`
              : `En la caja de ${origen.nombre} hay $${cajaOrigen.saldo.pesos.toLocaleString('es-CL')}: no alcanza`,
          );
        }
        const sale = `${motivo} → ${destino.nombre}`;
        const entra = `${motivo} ← ${origen.nombre}`;
        cajaOrigen.aplicarMovimiento(monto.negado(), sale);
        cajaDestino.aplicarMovimiento(monto, entra);
        return {
          // Efectivo de los dos lados: sale de un cajón y entra en otro, y el
          // arqueo de cada turno lo tiene que contar.
          salida: MovimientoCuenta.crear({
            cuentaId: cajaOrigen.id,
            delta: monto.negado(),
            concepto: sale,
            saldoResultante: cajaOrigen.saldo,
            referenciaId: `${referenciaBase}:sale`,
            medioPago: MedioPago.EFECTIVO,
          }),
          entrada: MovimientoCuenta.crear({
            cuentaId: cajaDestino.id,
            delta: monto,
            concepto: entra,
            saldoResultante: cajaDestino.saldo,
            referenciaId: `${referenciaBase}:entra`,
            medioPago: MedioPago.EFECTIVO,
          }),
        };
      },
    );
    if (resultado.estado === 'cuenta-no-encontrada') {
      throw new CuentaNoEncontradaException(`${input.origenId} o ${input.destinoId}`);
    }
    if (resultado.estado === 'ya-aplicado') {
      const [o, d] = await Promise.all([
        this.cuentas.buscarPorId(UniqueEntityId.desde(input.origenId)),
        this.cuentas.buscarPorId(UniqueEntityId.desde(input.destinoId)),
      ]);
      return {
        saldoOrigen: o?.saldo.pesos ?? 0,
        saldoDestino: d?.saldo.pesos ?? 0,
        localOrigen: origen.nombre,
        localDestino: destino.nombre,
      };
    }
    await this.publisher.publish([...resultado.origen.pullDomainEvents(), ...resultado.destino.pullDomainEvents()]);
    return {
      saldoOrigen: resultado.origen.saldo.pesos,
      saldoDestino: resultado.destino.saldo.pesos,
      localOrigen: origen.nombre,
      localDestino: destino.nombre,
    };
  }
}
