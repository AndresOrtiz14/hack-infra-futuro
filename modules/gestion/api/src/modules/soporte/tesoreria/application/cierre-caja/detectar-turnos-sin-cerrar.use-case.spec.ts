import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { DetectarTurnosSinCerrarUseCase, pasoElAvisoDelTurno } from './detectar-turnos-sin-cerrar.use-case';
import { TurnoCandidato, TurnosSinCerrarPort } from '../ports/turnos-sin-cerrar.port';

/** Un instante que en CHILE (UTC-4 en agosto) es `hh:mm`. */
const enChileALas = (hh: number, mm: number, dia = 16) => new Date(Date.UTC(2026, 7, dia, hh + 4, mm, 0));

/**
 * El recordatorio de cierre (C5-RF2) con el reloj inyectado: se prueba "son
 * las 22:45 en Chile" sin esperar a las 22:45, y la hora es la chilena, no la
 * del servidor (C5-RN3).
 *
 * "Una vez por turno" ya no vive en un Set del proceso sino en la MARCA del
 * turno (`marcarAvisado`, un claim condicional en la base): el doble de acá la
 * modela igual, así que estos tests prueban el contrato que sobrevive
 * reinicios y réplicas.
 */
describe('DetectarTurnosSinCerrarUseCase', () => {
  /** El puerto de mentira: la marca vive en `avisados`, como la columna en la base. */
  const puertoCon = (lista: () => TurnoCandidato[]) => {
    const avisados = new Set<string>();
    const puerto: TurnosSinCerrarPort = {
      candidatos: async () => lista().filter((c) => !avisados.has(c.cierreId)),
      marcarAvisado: async (cierreId) => {
        if (avisados.has(cierreId)) return false;
        avisados.add(cierreId);
        return true;
      },
    };
    return puerto;
  };
  const enTenant = async <T,>(_tenantId: string, fn: () => Promise<T>) => fn();
  // Abrió a las 09:00 y el local cierra a las 22:00: se avisa desde las 23:00.
  const casaMatriz: TurnoCandidato = {
    tenantId: 't1',
    cierreId: 'cierre-1',
    sucursalId: 's1',
    local: 'Casa matriz',
    horaDeCierre: '22:00',
    abiertoEl: enChileALas(9, 0),
  };

  it('a las 23:05 con hora de cierre 22:00 publica caja.turno-sin-cerrar UNA vez, y a las 23:20 no repite para el mismo turno', async () => {
    const publisher = new InMemoryEventPublisher();
    let ahora = enChileALas(23, 5);
    const uc = new DetectarTurnosSinCerrarUseCase(puertoCon(() => [casaMatriz]), publisher, enTenant, () => ahora);

    expect(await uc.execute()).toEqual(['cierre-1']);
    expect(publisher.nombres).toEqual(['caja.turno-sin-cerrar']);
    const evento = publisher.publicados[0] as any;
    expect(evento).toMatchObject({ aggregateId: 'cierre-1', local: 'Casa matriz', horaDeCierre: '22:00', horaActual: '23:05' });

    ahora = enChileALas(23, 20);
    expect(await uc.execute()).toEqual([]);
    expect(publisher.nombres).toHaveLength(1);
  });

  /**
   * LA MARCA SOBREVIVE AL PROCESO: un caso de uso nuevo (reinicio del
   * servidor, u otra réplica) contra el MISMO puerto no vuelve a avisar. Con
   * el Set en memoria esto fallaba: cada reinicio traía otro aviso, y el dueño
   * aprende rapidísimo a ignorar una campana que repite.
   */
  it('un proceso reiniciado (u otra réplica) no repite el aviso: la marca está en los datos, no en la memoria', async () => {
    const publisher = new InMemoryEventPublisher();
    const puerto = puertoCon(() => [casaMatriz]);
    await new DetectarTurnosSinCerrarUseCase(puerto, publisher, enTenant, () => enChileALas(23, 5)).execute();
    // "Reinicio": otra instancia del caso de uso, cero memoria compartida.
    const replica = new DetectarTurnosSinCerrarUseCase(puerto, publisher, enTenant, () => enChileALas(23, 20));
    expect(await replica.execute()).toEqual([]);
    expect(publisher.nombres).toHaveLength(1);
  });

  it('dos corridas EN PARALELO (dos replicas disparando el mismo tick) avisan una sola vez', async () => {
    const publisher = new InMemoryEventPublisher();
    const puerto = puertoCon(() => [casaMatriz]);
    const replicaA = new DetectarTurnosSinCerrarUseCase(puerto, publisher, enTenant, () => enChileALas(23, 5));
    const replicaB = new DetectarTurnosSinCerrarUseCase(puerto, publisher, enTenant, () => enChileALas(23, 5));
    const [deA, deB] = await Promise.all([replicaA.execute(), replicaB.execute()]);
    expect([...deA, ...deB]).toEqual(['cierre-1']);
    expect(publisher.nombres).toEqual(['caja.turno-sin-cerrar']);
  });

  it('antes de la hora más la gracia (22:50) no avisa; un local sin hora de cierre nunca entra', async () => {
    const publisher = new InMemoryEventPublisher();
    const uc = new DetectarTurnosSinCerrarUseCase(puertoCon(() => [casaMatriz]), publisher, enTenant, () => enChileALas(22, 50));
    expect(await uc.execute()).toEqual([]);
    expect(publisher.nombres).toEqual([]);
    // Un local sin hora no es candidato: la consulta no lo devuelve. Acá, la lista vacía.
    const sinHora = new DetectarTurnosSinCerrarUseCase(puertoCon(() => []), publisher, enTenant, () => enChileALas(23, 59));
    expect(await sinHora.execute()).toEqual([]);
  });

  it('cuando el turno se cierra y se abre otro, el nuevo se avisa aunque el anterior ya se haya avisado', async () => {
    const publisher = new InMemoryEventPublisher();
    let candidatos = [casaMatriz];
    const uc = new DetectarTurnosSinCerrarUseCase(puertoCon(() => candidatos), publisher, enTenant, () => enChileALas(23, 5));
    await uc.execute();
    // El turno nuevo (otro cierre, incluso el que nace de una reapertura) trae
    // su marca en null: recibe su propio aviso.
    candidatos = [{ ...casaMatriz, cierreId: 'cierre-2' }];
    expect(await uc.execute()).toEqual(['cierre-2']);
  });

  /**
   * EL AVISO SALE UNA HORA DESPUÉS DEL CIERRE DE ESE TURNO (#77 de la lista del
   * 29-11), contado desde que se abrió. Antes se comparaba solo la hora del día:
   * en un local que cierra a medianoche el aviso salía a media mañana, recién
   * abierta la caja, y el de verdad ya no salía.
   */
  describe('cuándo toca avisar', () => {
    const abrio = enChileALas(9, 0);

    it('una hora después del cierre, en hora chilena', () => {
      expect(pasoElAvisoDelTurno(enChileALas(22, 59), abrio, '22:00', 60)).toBe(false);
      expect(pasoElAvisoDelTurno(enChileALas(23, 0), abrio, '22:00', 60)).toBe(true);
      // El local que cierra a las 21:00 recibe el aviso a las 22:00, no a las 23:30.
      expect(pasoElAvisoDelTurno(enChileALas(22, 0), abrio, '21:00', 60)).toBe(true);
    });

    it('el local que cierra a medianoche no avisa a media mañana: avisa a la 01:00 del día siguiente', () => {
      expect(pasoElAvisoDelTurno(enChileALas(10, 30), abrio, '00:00', 60)).toBe(false);
      expect(pasoElAvisoDelTurno(enChileALas(23, 59), abrio, '00:00', 60)).toBe(false);
      expect(pasoElAvisoDelTurno(enChileALas(1, 0, 17), abrio, '00:00', 60)).toBe(true);
    });

    it('el que cierra a las 23:30 avisa a las 00:30, y el que abre de noche y cierra de madrugada, al día siguiente', () => {
      expect(pasoElAvisoDelTurno(enChileALas(23, 45), abrio, '23:30', 60)).toBe(false);
      expect(pasoElAvisoDelTurno(enChileALas(0, 30, 17), abrio, '23:30', 60)).toBe(true);
      const botilleria = enChileALas(18, 0);
      expect(pasoElAvisoDelTurno(enChileALas(23, 0), botilleria, '02:00', 60)).toBe(false);
      expect(pasoElAvisoDelTurno(enChileALas(3, 0, 17), botilleria, '02:00', 60)).toBe(true);
    });

    it('un turno de ayer que nadie cerró ya está para avisar', () => {
      expect(pasoElAvisoDelTurno(enChileALas(9, 0, 17), abrio, '21:00', 60)).toBe(true);
    });
  });
});
