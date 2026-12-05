import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { PagoDelPlanOcupadoException } from '../../suscripciones.exceptions';
import { CANDADOS_A_LA_VEZ, CandadoDelNegocioAdapter, ESPERANDO_POR_NEGOCIO } from './candado-del-negocio.adapter';

/** El pool por defecto de la base: diez conexiones. */
const CONEXIONES_DEL_POOL = 10;

/**
 * Un pool como el de verdad en lo que acá importa: entrega hasta N conexiones y
 * el que pide una más ESPERA a que otro devuelva la suya.
 */
class PoolDeMentira {
  private libres: number;
  private readonly esperando: Array<() => void> = [];
  /** El máximo de conexiones que estuvieron tomadas a la vez. */
  maximoTomadas = 0;

  constructor(private readonly tamano: number) {
    this.libres = tamano;
  }

  tomar(): Promise<void> {
    if (this.libres > 0) {
      this.libres -= 1;
      this.maximoTomadas = Math.max(this.maximoTomadas, this.tamano - this.libres);
      return Promise.resolve();
    }
    return new Promise<void>((resolver) => this.esperando.push(resolver));
  }

  soltar(): void {
    const siguiente = this.esperando.shift();
    if (siguiente !== undefined) siguiente();
    else this.libres += 1;
  }

  get conexionesLibres(): number {
    return this.libres;
  }
}

const unMomento = (ms = 1) => new Promise<void>((resolver) => setTimeout(resolver, ms));

function armar() {
  const pool = new PoolDeMentira(CONEXIONES_DEL_POOL);
  const consultas: string[] = [];
  let candadosConConexion = 0;
  let maximoDeCandadosConConexion = 0;
  /** Lo que responde `pg_advisory_lock`: por defecto lo entrega al tiro. */
  let alTomarElCandado: () => Promise<void> = () => Promise.resolve();

  const dataSource = {
    createQueryRunner: () => ({
      connect: async () => {
        await pool.tomar();
        candadosConConexion += 1;
        maximoDeCandadosConConexion = Math.max(maximoDeCandadosConConexion, candadosConConexion);
      },
      startTransaction: () => Promise.resolve(),
      commitTransaction: () => Promise.resolve(),
      rollbackTransaction: () => Promise.resolve(),
      query: async (sql: string) => {
        consultas.push(sql);
        if (sql.includes('pg_advisory_lock')) await alTomarElCandado();
        return [];
      },
      release: () => {
        candadosConConexion -= 1;
        pool.soltar();
        return Promise.resolve();
      },
    }),
  } as unknown as DataSource;

  /** Lo que hace cualquier repositorio adentro del trabajo: pide OTRA conexión, consulta y la devuelve. */
  const consultarLaBase = async () => {
    await pool.tomar();
    await unMomento();
    pool.soltar();
  };

  return {
    candado: new CandadoDelNegocioAdapter(dataSource),
    pool,
    consultas,
    consultarLaBase,
    maximoDeCandadosConConexion: () => maximoDeCandadosConConexion,
    cuandoSeTomeElCandado: (respuesta: () => Promise<void>) => {
      alTomarElCandado = respuesta;
    },
  };
}

/** `'terminaron'` si las promesas se resuelven antes del plazo; `'trabado'` si no. */
function oSeTraba(promesas: Array<Promise<unknown>>, plazoMs = 1000): Promise<'terminaron' | 'trabado'> {
  let reloj: NodeJS.Timeout;
  const plazo = new Promise<'trabado'>((resolver) => {
    reloj = setTimeout(() => resolver('trabado'), plazoMs);
  });
  return Promise.race([Promise.all(promesas).then(() => 'terminaron' as const), plazo]).finally(() =>
    clearTimeout(reloj),
  );
}

describe('CandadoDelNegocioAdapter', () => {
  /**
   * LO QUE BOTABA LA API ENTERA (12-11-2026).
   *
   * Cada candado tomaba una conexión para esperar su turno y el trabajo de
   * adentro pedía otra. Con tantos pedidos a la vez como conexiones tiene el
   * pool, cada uno se quedaba con la suya esperando una segunda que no existía:
   * nadie soltaba nada, y ninguna otra consulta de la aplicación conseguía
   * conexión. No hacía falta que fueran del mismo negocio.
   */
  it('doce pagos a la vez, de doce negocios, no dejan la base sin conexiones', async () => {
    const { candado, consultarLaBase, pool } = armar();
    const negocios = Array.from({ length: 12 }, (_, i) => `negocio-${i}`);

    const pagos = negocios.map((negocio) => candado.conCandado(negocio, consultarLaBase));

    await expect(oSeTraba(pagos)).resolves.toBe('terminaron');
    expect(pool.conexionesLibres).toBe(CONEXIONES_DEL_POOL);
  });

  it('y tampoco doce del MISMO negocio, que es el botón apretado doce veces', async () => {
    const { candado, consultarLaBase, pool } = armar();

    // Entran los que caben en la fila; el resto se rechaza al tiro. Ninguno se cuelga.
    const pagos = Array.from({ length: 12 }, () =>
      candado.conCandado('negocio', consultarLaBase).catch((error: unknown) => error),
    );

    await expect(oSeTraba(pagos)).resolves.toBe('terminaron');
    expect(pool.conexionesLibres).toBe(CONEXIONES_DEL_POOL);
  });

  it('los candados nunca ocupan más conexiones que su tope, y el tope es menor que el pool', async () => {
    const { candado, consultarLaBase, maximoDeCandadosConConexion, pool } = armar();
    const negocios = Array.from({ length: 30 }, (_, i) => `negocio-${i}`);

    await Promise.all(negocios.map((negocio) => candado.conCandado(negocio, consultarLaBase)));

    expect(maximoDeCandadosConConexion()).toBeLessThanOrEqual(CANDADOS_A_LA_VEZ);
    // Cada candado con su consulta adentro: a lo más el doble del tope, y sobra pool para vender.
    expect(pool.maximoTomadas).toBeLessThanOrEqual(CANDADOS_A_LA_VEZ * 2);
    expect(CANDADOS_A_LA_VEZ * 2).toBeLessThan(CONEXIONES_DEL_POOL);
  });

  it('el mismo negocio va de a uno y en orden, y cada trabajo corre en el contexto de su negocio', async () => {
    const { candado } = armar();
    const orden: string[] = [];
    const trabajo = (nombre: string) => async () => {
      orden.push(`entra ${nombre} en ${TenantContext.currentTenantId()}`);
      await unMomento(5);
      orden.push(`sale ${nombre}`);
    };

    await Promise.all([
      candado.conCandado('negocio-a', trabajo('1')),
      candado.conCandado('negocio-a', trabajo('2')),
    ]);

    expect(orden).toEqual(['entra 1 en negocio-a', 'sale 1', 'entra 2 en negocio-a', 'sale 2']);
  });

  it('si el trabajo falla, suelta el candado de Postgres y devuelve la conexión', async () => {
    const { candado, consultas, pool } = armar();

    await expect(candado.conCandado('negocio', () => Promise.reject(new Error('Flow no contestó')))).rejects.toThrow(
      'Flow no contestó',
    );

    expect(consultas.filter((sql) => sql.includes('pg_advisory_unlock'))).toHaveLength(1);
    expect(pool.conexionesLibres).toBe(CONEXIONES_DEL_POOL);
  });

  it('la espera del candado de Postgres tiene tope, y el tope no queda pegado en la conexión', async () => {
    const { candado, consultas } = armar();

    await candado.conCandado('negocio', () => Promise.resolve());

    const tope = consultas.find((sql) => sql.includes('lock_timeout'));
    // SET LOCAL: muere con la transacción. Un SET a secas quedaría en la conexión que vuelve al pool.
    expect(tope).toMatch(/^SET LOCAL lock_timeout = \d+$/);
    expect(consultas.indexOf(tope!)).toBeLessThan(consultas.findIndex((sql) => sql.includes('pg_advisory_lock')));
  });

  it('si otro servidor tiene el candado y se acaba la espera, responde que el pago está ocupado y no deja nada tomado', async () => {
    const { candado, cuandoSeTomeElCandado, consultas, pool } = armar();
    // Lo que lanza Postgres cuando se cumple `lock_timeout`.
    cuandoSeTomeElCandado(() => Promise.reject(Object.assign(new Error('canceling statement due to lock timeout'), { code: '55P03' })));
    const trabajo = jest.fn(() => Promise.resolve());

    await expect(candado.conCandado('negocio', trabajo)).rejects.toBeInstanceOf(PagoDelPlanOcupadoException);

    expect(trabajo).not.toHaveBeenCalled();
    // No tomó el candado, así que no hay nada que soltar.
    expect(consultas.some((sql) => sql.includes('pg_advisory_unlock'))).toBe(false);
    expect(pool.conexionesLibres).toBe(CONEXIONES_DEL_POOL);
  });

  it('cuando la fila de un negocio está llena, el que no cabe recibe "pago ocupado" y no se queda esperando', async () => {
    const { candado } = armar();
    let terminar!: () => void;
    const abierto = new Promise<void>((resolver) => {
      terminar = resolver;
    });

    const corriendo = candado.conCandado('negocio', () => abierto);
    const esperando = Array.from({ length: ESPERANDO_POR_NEGOCIO }, () =>
      candado.conCandado('negocio', () => Promise.resolve()),
    );

    await expect(candado.conCandado('negocio', () => Promise.resolve())).rejects.toBeInstanceOf(
      PagoDelPlanOcupadoException,
    );

    terminar();
    await Promise.all([corriendo, ...esperando]);
  });
});
