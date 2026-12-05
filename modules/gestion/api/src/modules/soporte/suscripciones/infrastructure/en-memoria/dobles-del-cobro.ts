import { TenantContext } from '@shared/infrastructure/tenant-context';
import { finDelMesGratis } from '@modules/tenancy/application/plan/precios-por-plan';
import {
  AdicionalesDelNegocioPort,
  CantidadesDeAdicionales,
  EstadoDeAdicionales,
} from '../../application/ports/adicionales-del-negocio.port';
import { CandadoDelNegocioPort } from '../../application/ports/candado-del-negocio.port';
import { LineaDeAdicional } from '../../application/ports/pasarela-de-cobro.port';
import { DatosDelNegocioParaCobrar, DatosDelNegocioPort } from '../../application/ports/datos-del-negocio.port';
import {
  CargoDeAdicionales,
  PagoConTarjeta,
  RegistroDePagosPort,
  ResultadoDelRegistro,
} from '../../application/ports/registro-de-pagos.port';
import { PruebaDelNegocioPort } from '../../application/ports/prueba-del-negocio.port';
import { TarifasPort } from '../../application/ports/tarifas.port';
import { Periodicidad, PlanContratado } from '../../domain/value-objects/plan-contratado';

/**
 * DOBLES DE PRUEBA del cobro con tarjeta. Ningún módulo Nest los cablea: son
 * para los tests unitarios, igual que los repositorios en memoria.
 */

/**
 * El registro de pagos con la regla que importa del de verdad: una referencia
 * por proveedor. La segunda vez contesta `ya_estaba` y no anota nada (O3-RN1).
 */
export class RegistroDePagosEnMemoria extends RegistroDePagosPort {
  readonly pagos: PagoConTarjeta[] = [];
  /** Aparte a propósito: lo pagado sale de `pagos`, y estos no pagan el plan. */
  readonly cargosDeAdicionales: CargoDeAdicionales[] = [];

  registrarCargoDeAdicionales(cargo: CargoDeAdicionales): Promise<ResultadoDelRegistro> {
    if (this.cargosDeAdicionales.some((c) => c.proveedor === cargo.proveedor && c.referencia === cargo.referencia)) {
      return Promise.resolve('ya_estaba');
    }
    this.cargosDeAdicionales.push({ ...cargo });
    return Promise.resolve('registrado');
  }

  registrarPagoConTarjeta(pago: PagoConTarjeta): Promise<ResultadoDelRegistro> {
    const yaEstaba = this.pagos.some((p) => p.proveedor === pago.proveedor && p.referencia === pago.referencia);
    if (yaEstaba) {
      return Promise.resolve('ya_estaba');
    }
    this.pagos.push({ ...pago });
    return Promise.resolve('registrado');
  }

  /** El `pagadoHasta` que dejarían estos pagos: el mayor fin de período. */
  pagadoHastaDe(negocioId: string): Date | null {
    const fines = this.pagos.filter((p) => p.negocioId === negocioId).map((p) => p.periodoHasta.getTime());
    return fines.length === 0 ? null : new Date(Math.max(...fines));
  }

  /** Lo que tenancy diría que tiene pagado: el plan del pago que llega más lejos, y hasta cuándo. */
  pagadoDe(negocioId: string): { plan: string; hasta: Date } | null {
    const delNegocio = this.pagos.filter((p) => p.negocioId === negocioId);
    if (delNegocio.length === 0) {
      return null;
    }
    const ultimo = delNegocio.reduce((a, b) => (b.periodoHasta > a.periodoHasta ? b : a));
    return { plan: ultimo.plan, hasta: ultimo.periodoHasta };
  }
}

/** Corre el trabajo en el contexto del negocio, de a uno por negocio. */
export class CandadoEnMemoria extends CandadoDelNegocioPort {
  private readonly colas = new Map<string, Promise<unknown>>();

  conCandado<T>(negocioId: string, trabajo: () => Promise<T>): Promise<T> {
    const anterior = this.colas.get(negocioId) ?? Promise.resolve();
    const siguiente = anterior.then(
      () => TenantContext.run(negocioId, trabajo),
      () => TenantContext.run(negocioId, trabajo),
    );
    this.colas.set(
      negocioId,
      siguiente.catch(() => undefined),
    );
    return siguiente;
  }
}

/**
 * La prueba de cada negocio, con la regla que importa de tenancy: se estira
 * HASTA una fecha y no suma días. Anota cada pedido, para ver cuántas veces se
 * pidió y con qué fecha.
 */
export class PruebaDelNegocioEnMemoria extends PruebaDelNegocioPort {
  private readonly hastas = new Map<string, Date | null>();
  readonly pedidos: Array<{ negocioId: string; hasta: Date }> = [];
  /** Para probar qué pasa si tenancy no contesta. */
  falla = false;

  fijar(negocioId: string, hasta: Date | null): this {
    this.hastas.set(negocioId, hasta);
    return this;
  }

  hastaDe(negocioId: string): Date | null {
    return this.hastas.get(negocioId) ?? null;
  }

  cubrirHasta(negocioId: string, hasta: Date): Promise<void> {
    if (this.falla) {
      return Promise.reject(new Error('La base no contesta'));
    }
    this.pedidos.push({ negocioId, hasta: new Date(hasta.getTime()) });
    const actual = this.hastaDe(negocioId);
    if (actual === null || actual.getTime() < hasta.getTime()) {
      this.hastas.set(negocioId, new Date(hasta.getTime()));
    }
    return Promise.resolve();
  }
}

export class DatosDelNegocioEnMemoria extends DatosDelNegocioPort {
  private readonly negocios = new Map<string, Omit<DatosDelNegocioParaCobrar, 'pagado' | 'prueba'>>();

  /**
   * Con el registro de pagos, lo pagado sale de ahí, como en la base: los
   * pagos son los que corren el `pagadoHasta`. Sin registro, nada pagado. El
   * que no tiene nada pagado está en prueba, hasta lo que diga `prueba`.
   */
  constructor(
    private readonly registro?: RegistroDePagosEnMemoria,
    private readonly prueba?: PruebaDelNegocioEnMemoria,
  ) {
    super();
  }

  con(negocioId: string, datos: Omit<DatosDelNegocioParaCobrar, 'pagado' | 'prueba'>): this {
    this.negocios.set(negocioId, datos);
    return this;
  }

  buscar(negocioId: string): Promise<DatosDelNegocioParaCobrar | null> {
    const datos = this.negocios.get(negocioId);
    if (datos === undefined) {
      return Promise.resolve(null);
    }
    const pagado = this.registro?.pagadoDe(negocioId) ?? null;
    return Promise.resolve({
      ...datos,
      pagado,
      prueba: pagado === null ? { hasta: this.prueba?.hastaDe(negocioId) ?? null } : null,
    });
  }
}

interface AdicionalesGuardados {
  vigentes: CantidadesDeAdicionales;
  proximos: CantidadesDeAdicionales | null;
  bajanEl: Date | null;
  enPrueba: boolean;
}

const SIN_ADICIONALES = { sucursales: 0, usuarios: 0, packs: 0 };

/** Los adicionales de cada negocio, con la regla de tenancy: lo que baja llega en su fecha. */
export class AdicionalesDelNegocioEnMemoria extends AdicionalesDelNegocioPort {
  private readonly negocios = new Map<string, AdicionalesGuardados>();

  /** Sin fijar, un negocio ya pagó: no está en prueba y no tiene adicionales. */
  fijar(negocioId: string, datos: Partial<AdicionalesGuardados>): this {
    this.negocios.set(negocioId, { ...this.de(negocioId), ...datos });
    return this;
  }

  de(negocioId: string): AdicionalesGuardados {
    return (
      this.negocios.get(negocioId) ?? { vigentes: { ...SIN_ADICIONALES }, proximos: null, bajanEl: null, enPrueba: false }
    );
  }

  consultar(negocioId: string, ahora: Date): Promise<EstadoDeAdicionales | null> {
    const datos = this.de(negocioId);
    const llego = datos.bajanEl !== null && datos.proximos !== null && ahora.getTime() >= datos.bajanEl.getTime();
    return Promise.resolve({
      vigentes: llego ? (datos.proximos as CantidadesDeAdicionales) : datos.vigentes,
      proximos: llego ? null : datos.proximos,
      bajanEl: llego ? null : datos.bajanEl,
      enPrueba: datos.enPrueba,
    });
  }

  exigirValidos(cantidades: CantidadesDeAdicionales): void {
    if (Object.values(cantidades).some((n) => !Number.isInteger(n) || n < 0)) {
      throw new Error('Cantidad inválida');
    }
  }

  dejar(negocioId: string, cantidades: CantidadesDeAdicionales): Promise<void> {
    this.fijar(negocioId, { vigentes: { ...cantidades }, proximos: null, bajanEl: null });
    return Promise.resolve();
  }

  programarBaja(negocioId: string, proximos: CantidadesDeAdicionales, bajanEl: Date): Promise<void> {
    this.fijar(negocioId, { proximos: { ...proximos }, bajanEl });
    return Promise.resolve();
  }
}

/** Los precios de los planes que se venden (O2-RF7), para los tests: el anual, diez meses. */
export class TarifasFijas extends TarifasPort {
  monto(plan: PlanContratado, periodicidad: Periodicidad): number {
    const mensual = { inicio: 39_990 }[plan];
    return periodicidad === 'anual' ? mensual * 10 : mensual;
  }

  finDelMesGratis(pruebaHasta: Date | null, ahora: Date): Date {
    return finDelMesGratis(pruebaHasta, ahora);
  }

  mensualDeAdicionales(c: CantidadesDeAdicionales): number {
    return c.sucursales * 19_990 + c.usuarios * 2_000 + c.packs * 5_000;
  }

  lineasDeAdicionales(c: CantidadesDeAdicionales): LineaDeAdicional[] {
    return [
      { tipo: 'sucursal', precio: 19_990, cantidad: c.sucursales },
      { tipo: 'usuario', precio: 2_000, cantidad: c.usuarios },
      { tipo: 'pack', precio: 5_000, cantidad: c.packs },
    ];
  }
}
