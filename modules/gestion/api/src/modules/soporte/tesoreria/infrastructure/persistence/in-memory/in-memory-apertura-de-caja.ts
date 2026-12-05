import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CierreCaja } from '../../../domain/entities/cierre-caja.entity';
import { AperturaDeCaja, AperturaDeCajaPort } from '../../../application/ports/apertura-de-caja.port';
import {
  CajaYaAbiertaException,
  CuentaInactivaException,
  CuentaNoEncontradaException,
  TurnoFueraDeUnaCajaException,
} from '../../../tesoreria.exceptions';
import { InMemoryCuentaRepository } from './in-memory-cuenta.repository';
import { InMemoryCierreCajaRepository } from './in-memory-cierre-caja.repository';
import { Money } from '@shared/domain/value-objects/money.vo';
import { MovimientoCuenta } from '../../../domain/entities/movimiento-cuenta.entity';
import { MedioPago } from '../../../domain/value-objects/medio-pago.vo';
import {
  conceptoDeLaPrimeraApertura,
  conceptoDelAjusteAlAbrir,
  conceptoDelDescuadre,
  conceptoDelRetiroAlCerrar,
  referenciaDelAjusteAlAbrir,
  referenciaDelDescuadre,
  referenciaDelRetiroAlCerrar,
} from '../../../application/cierre-caja/descuadre-al-cerrar';

/**
 * Doble en memoria de `AperturaDeCajaPort`: mismas reglas y mismos errores, en
 * secuencia. El `reloj` se inyecta para poder probar "se abrió tal noche" sin
 * esperar a esa noche (mismo criterio que `DetectarTurnosSinCerrarUseCase`).
 *
 * Lo que NO prueba: el lock de la fila, el índice único de turno abierto y el
 * cruce con una desactivación simultánea — eso solo se verifica contra
 * Postgres, en `test/concurrencia/b1-*.e2e-spec.ts`.
 */
export class InMemoryAperturaDeCaja implements AperturaDeCajaPort {
  constructor(
    private readonly cuentas: InMemoryCuentaRepository,
    private readonly cierres: InMemoryCierreCajaRepository,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  async abrir(cuentaId: UniqueEntityId, contado: number | null = null): Promise<AperturaDeCaja> {
    const cuenta = await this.cuentas.buscarPorId(cuentaId);
    if (cuenta === null) {
      throw new CuentaNoEncontradaException(cuentaId.toString());
    }
    if (!cuenta.activa) {
      throw new CuentaInactivaException(cuenta.nombre);
    }
    if (!cuenta.tipo.esCaja()) {
      throw new TurnoFueraDeUnaCajaException(cuenta.nombre);
    }
    const abierta = await this.cierres.buscarAbiertoPorCuenta(cuentaId);
    if (abierta !== null) {
      throw new CajaYaAbiertaException(abierta.id.toString(), cuenta.nombre, abierta.fecha);
    }
    const turnoDelLocal = await this.cierres.buscarAbiertoPorLocal();
    if (turnoDelLocal !== null) {
      const cuentaDelTurno = await this.cuentas.buscarPorId(turnoDelLocal.cuentaId);
      throw new CajaYaAbiertaException(
        turnoDelLocal.id.toString(),
        cuentaDelTurno?.nombre ?? 'otra caja de este local',
        turnoDelLocal.fecha,
      );
    }
    const fecha = this.reloj();
    const id = UniqueEntityId.crear();
    let saldo = cuenta.saldo;
    let ajusteAlAbrir: number | null = null;
    let descuadreAnteriorAsentado = 0;
    if (contado !== null) {
      // Las mismas dos reglas que el store real, en secuencia (ver `AbrirCajaAtomicoStore`).
      const ultimo = await this.cierres.buscarUltimoCerradoPorCuenta(cuentaId);
      const descuadre = ultimo?.resumen?.descuadre().pesos ?? 0;
      if (ultimo && descuadre !== 0) {
        const r = await this.anotar(cuentaId, descuadre, conceptoDelDescuadre(descuadre, 'del cierre anterior'), referenciaDelDescuadre(ultimo.id.toString()), new Date(fecha.getTime() - 3));
        if (r) descuadreAnteriorAsentado = descuadre;
      }
      const retiro = ultimo?.retiroAlCerrar?.pesos ?? 0;
      if (ultimo && retiro > 0) {
        await this.anotar(cuentaId, -retiro, conceptoDelRetiroAlCerrar(retiro), referenciaDelRetiroAlCerrar(ultimo.id.toString()), new Date(fecha.getTime() - 2));
      }
      saldo = (await this.cuentas.buscarPorId(cuentaId))!.saldo;
      const primeraVez = (await this.cierres.buscarUltimoPorCuenta(cuentaId)) === null;
      const diferencia = contado - saldo.pesos;
      if (diferencia !== 0) {
        const concepto = primeraVez ? conceptoDeLaPrimeraApertura(contado) : conceptoDelAjusteAlAbrir(diferencia);
        await this.anotar(cuentaId, diferencia, concepto, referenciaDelAjusteAlAbrir(id.toString()), new Date(fecha.getTime() - 1));
      }
      ajusteAlAbrir = primeraVez ? 0 : diferencia;
      saldo = (await this.cuentas.buscarPorId(cuentaId))!.saldo;
    }
    const cierre = CierreCaja.crearConId({ cuentaId, fecha, saldoAlAbrir: saldo }, id);
    await this.cierres.guardar(cierre);
    return { cierreId: cierre.id.toString(), saldoAlAbrir: saldo.pesos, fecha, ajusteAlAbrir, descuadreAnteriorAsentado };
  }

  /** `true` si quedó anotado ahora; `false` si esa referencia ya estaba. */
  private async anotar(cuentaId: UniqueEntityId, pesos: number, concepto: string, referenciaId: string, fecha: Date): Promise<boolean> {
    const delta = Money.desdePesos(pesos);
    const r = await this.cuentas.aplicarMovimientoAtomico(cuentaId, referenciaId, (c) => {
      c.aplicarMovimiento(delta, concepto);
      return MovimientoCuenta.crear({
        cuentaId,
        delta,
        concepto,
        saldoResultante: c.saldo,
        referenciaId,
        medioPago: MedioPago.desdeCodigo('efectivo'),
        fecha,
      });
    });
    return r.estado === 'aplicado';
  }
}
