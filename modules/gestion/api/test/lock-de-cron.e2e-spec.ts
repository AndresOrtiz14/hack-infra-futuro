/**
 * El lock que evita que un job corra dos veces cuando hay más de una réplica.
 *
 * Va contra Postgres real y no con un doble porque lo que se prueba ES el
 * comportamiento de Postgres: `pg_try_advisory_lock` no espera, y el lock es de
 * sesión, no de transacción. Un mock de eso no probaría nada.
 *
 * Dos réplicas se simulan con dos `LockDeCron` sobre el MISMO DataSource: cada
 * llamada toma su propia conexión del pool, que es exactamente la diferencia
 * que importa (el guard `if (this.corriendo)` que ya tenían los crons es una
 * variable de instancia y no cruza procesos).
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas } from './utils/app-de-pruebas';
import { LockDeCron } from '@shared/infrastructure/nest/lock-de-cron';

describe('LockDeCron · un job no corre dos veces aunque haya dos réplicas', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let dataSource: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const replica = () => new LockDeCron(dataSource);

  it('la segunda réplica se salta el tick mientras la primera trabaja', async () => {
    const corridas: string[] = [];
    let soltar: () => void = () => undefined;
    const primeraEnCurso = new Promise<void>((resolve) => {
      soltar = resolve;
    });

    // La primera arranca y se queda adentro del lock.
    const primera = replica().ejecutarSolo('job-de-prueba', async () => {
      corridas.push('primera');
      await primeraEnCurso;
    });
    // Le damos al event loop la chance de llegar a tomar el lock.
    await new Promise((r) => setTimeout(r, 100));

    // La segunda pide el mismo job y NO espera: devuelve false y no trabaja.
    const laSegundaTrabajo = await replica().ejecutarSolo('job-de-prueba', () => {
      corridas.push('segunda');
      return Promise.resolve();
    });

    expect(laSegundaTrabajo).toBe(false);
    expect(corridas).toEqual(['primera']);

    soltar();
    expect(await primera).toBe(true);
  });

  it('cuando la primera termina, el lock queda libre para el tick siguiente', async () => {
    // Si el unlock no corriera, el job no volvería a correr en NINGUNA réplica
    // hasta que el pool reciclara la conexión.
    expect(await replica().ejecutarSolo('job-que-se-suelta', () => Promise.resolve())).toBe(true);
    expect(await replica().ejecutarSolo('job-que-se-suelta', () => Promise.resolve())).toBe(true);
  });

  it('si el job lanza, el lock igual se suelta', async () => {
    await expect(
      replica().ejecutarSolo('job-que-falla', () => Promise.reject(new Error('el job explotó'))),
    ).rejects.toThrow('el job explotó');

    expect(await replica().ejecutarSolo('job-que-falla', () => Promise.resolve())).toBe(true);
  });

  it('dos jobs distintos no se estorban', async () => {
    const corridas: string[] = [];
    let soltar: () => void = () => undefined;
    const enCurso = new Promise<void>((resolve) => {
      soltar = resolve;
    });

    const uno = replica().ejecutarSolo('job-uno', async () => {
      corridas.push('uno');
      await enCurso;
    });
    await new Promise((r) => setTimeout(r, 100));

    const trabajoElDos = await replica().ejecutarSolo('job-dos', () => {
      corridas.push('dos');
      return Promise.resolve();
    });
    expect(trabajoElDos).toBe(true);
    expect(corridas).toEqual(['uno', 'dos']);

    soltar();
    await uno;
  });

  it('un cron no le quita la llave a una venta aunque su nombre dé el mismo número', async () => {
    // El correlativo de ventas toma `pg_advisory_xact_lock(hashtext(clave))`.
    // Pedir esa misma familia con el mismo texto es forzar el peor choque
    // posible: el nombre del job y la clave de la venta dan el mismo número.
    let soltar: () => void = () => undefined;
    const enCurso = new Promise<void>((resolve) => {
      soltar = resolve;
    });
    const cron = replica().ejecutarSolo('job-que-choca', () => enCurso);
    await new Promise((r) => setTimeout(r, 100));

    const venta = dataSource.createQueryRunner();
    await venta.connect();
    try {
      const [{ tomado }] = (await venta.query('SELECT pg_try_advisory_lock(hashtext($1)) AS tomado', [
        'job-que-choca',
      ])) as Array<{ tomado: boolean }>;
      if (tomado) await venta.query('SELECT pg_advisory_unlock(hashtext($1))', ['job-que-choca']);

      expect(tomado).toBe(true);
    } finally {
      await venta.release();
      soltar();
      await cron;
    }
  });
});
