import { EventPublisher } from '@shared/application/event-publisher';
import { momentoChileno } from '@shared/domain/dia-chileno';
import { TurnoSinCerrarEvent } from '../../domain/events/turno-sin-cerrar.event';
import { TurnoCandidato, TurnosSinCerrarPort } from '../ports/turnos-sin-cerrar.port';

/**
 * Cuánto después de la hora de cierre del local se avisa: una hora (#77 de la
 * lista del 29-11), lo que tarda en contar y cerrar quien se queda último.
 */
export const MINUTOS_DE_GRACIA = 60;

/** Corre `fn` dentro del alcance de un negocio. Lo inyecta la infraestructura (TenantContext.run). */
export type CorrerEnTenant = <T>(tenantId: string, fn: () => Promise<T>) => Promise<T>;

/**
 * EL RECORDATORIO DE CIERRE (C5-RF2). Cada corrida mira los turnos abiertos de
 * los locales con hora de cierre y, si en Chile ya pasó la hora de cierre de
 * ese turno más una hora (`pasoElAvisoDelTurno`), publica
 * `caja.turno-sin-cerrar` UNA vez por turno. Notificaciones lo
 * convierte en aviso al dueño. El cierre no se fuerza: es aviso, no acción.
 *
 * El reloj se inyecta (nada de `Date.now()` suelto) para poder probar "son las
 * 22:45 en Chile" sin esperar a las 22:45. La comparación es en hora CHILENA
 * (`momentoChileno`), no en la del servidor (C5-RN3): en Railway el reloj es
 * UTC y "las 23:30" son las 23:30 acá.
 *
 * "Una vez por turno" es una decisión POR DATOS (P5): la marca
 * `aviso_sin_cerrar_en` del propio turno, reclamada con un UPDATE condicional
 * (`TurnosSinCerrarPort.marcarAvisado`). Antes era un `Set` en memoria del
 * proceso: cada reinicio habilitaba otro aviso, y con dos réplicas las dos
 * avisaban a la vez — el aviso repetido enseña al dueño a ignorar la campana,
 * que es lo contrario de lo que este recordatorio existe para lograr. Solo la
 * corrida que GANA el claim publica; el costo aceptado es el inverso: si el
 * proceso muere entre la marca y el aviso, ese turno se queda sin recordatorio
 * (una vez), que es más barato que duplicarlo en cada reinicio.
 */
export class DetectarTurnosSinCerrarUseCase {
  constructor(
    private readonly turnos: TurnosSinCerrarPort,
    private readonly publisher: EventPublisher,
    private readonly correrEnTenant: CorrerEnTenant,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  /** Devuelve los ids de los turnos avisados en esta corrida. */
  async execute(): Promise<string[]> {
    const ahora = this.reloj();
    const horaActual = momentoChileno(ahora).slice(11, 16); // "HH:MM"
    // `candidatos()` ya filtra los turnos con aviso: es solo el atajo para no
    // intentar el claim en cada tick — la exclusión real es el claim.
    const candidatos = await this.turnos.candidatos();

    const avisadosAhora: string[] = [];
    for (const turno of candidatos) {
      if (!pasoElAvisoDelTurno(ahora, turno.abiertoEl, turno.horaDeCierre, MINUTOS_DE_GRACIA)) continue;
      // El claim decide: entre este tick, otra réplica y un proceso recién
      // reiniciado, la base deja pasar exactamente uno.
      if (!(await this.turnos.marcarAvisado(turno.cierreId))) continue;
      await this.correrEnTenant(turno.tenantId, () =>
        this.publisher.publish([
          new TurnoSinCerrarEvent(turno.cierreId, turno.sucursalId, turno.local, turno.horaDeCierre, horaActual, ahora),
        ]),
      );
      avisadosAhora.push(turno.cierreId);
    }
    return avisadosAhora;
  }
}

/**
 * ¿YA PASÓ LA HORA DE AVISAR DE ESTE TURNO? (#77 de la lista del 29-11).
 *
 * El cierre del turno se calcula desde que se abrió: el día chileno de la
 * apertura a la hora de cierre del local, o el día siguiente si esa hora ya
 * había pasado al abrir (la botillería que abre a las 18:00 y cierra a las
 * 02:00). Se avisa `gracia` minutos después. Antes se comparaba solo la hora
 * del día, y en un local que cierra a medianoche la condición se cumplía casi
 * todo el día: el aviso salía a media mañana, recién abierta la caja, y el de
 * verdad ya no salía (auditoría del 12-11).
 *
 * Todo en hora chilena (C5-RN3), con las fechas escritas como texto
 * "AAAA-MM-DDTHH:MM", que se comparan bien en orden alfabético.
 */
export function pasoElAvisoDelTurno(ahora: Date, abiertoEl: Date, horaDeCierre: string, gracia: number): boolean {
  const apertura = momentoChileno(abiertoEl);
  const diaDeLaApertura = apertura.slice(0, 10);
  const cierreEseDia = horaDeCierre > apertura.slice(11, 16);
  const [anio, mes, dia] = diaDeLaApertura.split('-').map(Number);
  const [hora, minuto] = horaDeCierre.split(':').map(Number);
  // La cuenta se hace como si fuera UTC solo para sumar días y minutos sobre el
  // reloj de pared chileno, sin que el huso cambie nada.
  const limite = new Date(Date.UTC(anio, mes - 1, dia + (cierreEseDia ? 0 : 1), hora, minuto + gracia));
  return momentoChileno(ahora).slice(0, 16) >= limite.toISOString().slice(0, 16);
}

export type { TurnoCandidato };
