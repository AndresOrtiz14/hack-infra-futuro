import { DataSource } from 'typeorm';
import { LocalesAbiertos } from './locales-abiertos.cache';

const TENANT = '00000000-0000-4000-8000-000000000001';
const CENTRO = '11111111-1111-4111-8111-111111111111';
const NUEVO = '22222222-2222-4222-8222-222222222222';

/** Una base de mentira cuyos locales abiertos se pueden cambiar entre pedidos. */
function base(inicial: string[]) {
  const estado = { abiertos: inicial, consultas: 0 };
  const dataSource = {
    query: () => {
      estado.consultas++;
      return Promise.resolve(estado.abiertos.map((id) => ({ id })));
    },
  } as unknown as DataSource;
  return { estado, locales: new LocalesAbiertos(dataSource) };
}

describe('LocalesAbiertos', () => {
  afterEach(() => jest.useRealTimers());

  it('un local recién abierto vale al instante, aunque la lista ya estuviera leída', async () => {
    // Lo abrió otra instancia de la API: esta no se enteró, pero lo que no está
    // en la lista se vuelve a leer antes de rechazarlo.
    const { estado, locales } = base([CENTRO]);
    expect(await locales.esAbierto(TENANT, CENTRO)).toBe(true);
    estado.abiertos = [CENTRO, NUEVO];
    expect(await locales.esAbierto(TENANT, NUEVO)).toBe(true);
  });

  it('un local cerrado deja de valer al olvidar la lista', async () => {
    const { estado, locales } = base([CENTRO, NUEVO]);
    expect(await locales.esAbierto(TENANT, NUEVO)).toBe(true);
    estado.abiertos = [CENTRO];
    locales.olvidar(TENANT);
    expect(await locales.esAbierto(TENANT, NUEVO)).toBe(false);
  });

  it('cerrado en otra instancia, deja de valer cuando vence la lista', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-18T12:00:00Z') });
    const { estado, locales } = base([CENTRO, NUEVO]);
    expect(await locales.esAbierto(TENANT, NUEVO)).toBe(true);
    estado.abiertos = [CENTRO];
    jest.setSystemTime(new Date('2026-10-18T12:00:30Z'));
    expect(await locales.esAbierto(TENANT, NUEVO)).toBe(true);
    jest.setSystemTime(new Date('2026-10-18T12:01:01Z'));
    expect(await locales.esAbierto(TENANT, NUEVO)).toBe(false);
  });

  it('el mismo id escrito en mayúsculas es el mismo local', async () => {
    const { locales } = base([CENTRO]);
    expect(await locales.esAbierto(TENANT, CENTRO.toUpperCase())).toBe(true);
  });

  it('un negocio que no es un uuid no tiene locales, y no se pregunta', async () => {
    const { estado, locales } = base([CENTRO]);
    expect(await locales.esAbierto('eltrago', CENTRO)).toBe(false);
    expect(estado.consultas).toBe(0);
  });
});
