/**
 * EL CANDADO DEL PAGO DEL PLAN, CONTRA POSTGRES DE VERDAD.
 *
 * El 12-11-2026 una auditoría mostró que diez pedidos a la vez sobre el pago del
 * plan dejaban la API entera sin contestar: cada candado tomaba una conexión del
 * pool para esperar su turno y el trabajo de adentro pedía otra. Con el pool
 * (diez) tomado por los que esperaban, nadie conseguía la segunda, nadie soltaba
 * la primera, y ninguna otra consulta de la aplicación entraba.
 *
 * Los tests unitarios lo prueban con un pool de mentira. Acá va con el pool, el
 * candado y la configuración reales, porque lo que falló fue justamente lo que
 * un doble no tiene: un número fijo de conexiones.
 */
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { cerrarApp, crearAppDePruebas } from './utils/app-de-pruebas';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CandadoDelNegocioPort } from '@modules/suscripciones/application/ports/candado-del-negocio.port';
import { CandadoDelNegocioAdapter } from '@modules/suscripciones/infrastructure/adapters/candado-del-negocio.adapter';
import { PagoDelPlanOcupadoException } from '@modules/suscripciones/suscripciones.exceptions';

describe('el candado del pago del plan (Postgres real)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let candado: CandadoDelNegocioPort;

  beforeAll(async () => {
    ({ app } = await crearAppDePruebas());
    dataSource = app.get(DataSource);
    candado = app.get(CandadoDelNegocioPort);
    // Plazo propio: si esta suite es la primera del worker, le toca crear la
    // base y correr todas las migraciones, y eso pasa los 30 segundos de la
    // config cuando la máquina está ocupada.
  }, 180_000);

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Lo que hace el trabajo de verdad: una consulta por el pool, como cualquier repositorio. */
  const consultarLaBase = () => dataSource.query('SELECT pg_sleep(0.05)');

  it('doce pagos a la vez, de doce negocios, terminan todos y la base sigue contestando', async () => {
    const negocios = Array.from({ length: 12 }, () => randomUUID());

    const vistos = await Promise.all(
      negocios.map((negocio) =>
        candado.conCandado(negocio, async () => {
          await consultarLaBase();
          return TenantContext.currentTenantId();
        }),
      ),
    );

    // Cada trabajo corrió, y en el contexto de su negocio.
    expect(vistos).toEqual(negocios);
    await expect(dataSource.query('SELECT 1 AS uno')).resolves.toEqual([{ uno: 1 }]);
  });

  it('veinte pedidos del mismo negocio (el botón apretado veinte veces): ninguno se cuelga', async () => {
    const negocio = randomUUID();

    const resultados = await Promise.all(
      Array.from({ length: 20 }, () =>
        candado.conCandado(negocio, consultarLaBase).then(
          () => 'hecho',
          (error: unknown) => (error instanceof PagoDelPlanOcupadoException ? 'ocupado' : 'otro error'),
        ),
      ),
    );

    // Los que caben en la fila se hacen de a uno; al resto se le dice que espere. Nada más.
    expect(resultados).not.toContain('otro error');
    expect(resultados.filter((r) => r === 'hecho').length).toBeGreaterThanOrEqual(1);
    await expect(dataSource.query('SELECT 1 AS uno')).resolves.toEqual([{ uno: 1 }]);
  });

  it('dos servidores sobre el mismo negocio van de a uno: entre réplicas sigue mandando el candado de Postgres', async () => {
    // Otra instancia no comparte la fila en memoria: es como otro servidor.
    const otroServidor = new CandadoDelNegocioAdapter(dataSource);
    const negocio = randomUUID();
    let adentro = 0;
    let maximoAdentro = 0;
    const trabajo = async () => {
      adentro += 1;
      maximoAdentro = Math.max(maximoAdentro, adentro);
      await consultarLaBase();
      adentro -= 1;
    };

    await Promise.all([
      candado.conCandado(negocio, trabajo),
      otroServidor.conCandado(negocio, trabajo),
      candado.conCandado(negocio, trabajo),
      otroServidor.conCandado(negocio, trabajo),
    ]);

    expect(maximoAdentro).toBe(1);
  });

  it('si otro servidor no suelta el candado, la espera se acaba: "pago ocupado", y la conexión vuelve limpia al pool', async () => {
    class CandadoApurado extends CandadoDelNegocioAdapter {
      protected override readonly esperaDelCandadoMs: number = 200;
    }
    const apurado = new CandadoApurado(dataSource);
    const otroServidor = new CandadoDelNegocioAdapter(dataSource);
    const negocio = randomUUID();

    let avisarQueLoTiene!: () => void;
    const loTiene = new Promise<void>((resolver) => {
      avisarQueLoTiene = resolver;
    });
    let soltar!: () => void;
    const hastaQueSuelte = new Promise<void>((resolver) => {
      soltar = resolver;
    });
    const delOtro = otroServidor.conCandado(negocio, async () => {
      avisarQueLoTiene();
      await hastaQueSuelte;
    });
    await loTiene;

    const trabajo = jest.fn(() => Promise.resolve());
    await expect(apurado.conCandado(negocio, trabajo)).rejects.toBeInstanceOf(PagoDelPlanOcupadoException);
    expect(trabajo).not.toHaveBeenCalled();

    soltar();
    await delOtro;

    // El tope de espera no quedó pegado en ninguna conexión: diez consultas a
    // la vez recorren el pool entero.
    const topes = (await Promise.all(
      Array.from({ length: 10 }, () => dataSource.query('SHOW lock_timeout')),
    )) as Array<Array<{ lock_timeout: string }>>;
    expect(topes.map((filas) => filas[0].lock_timeout)).toEqual(Array.from({ length: 10 }, () => '0'));

    // Y el candado quedó libre: el mismo negocio vuelve a entrar.
    await expect(apurado.conCandado(negocio, () => Promise.resolve('entra'))).resolves.toBe('entra');
  });
});
