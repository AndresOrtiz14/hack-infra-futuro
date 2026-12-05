import { Injectable } from '@nestjs/common';
import { LlaveConRegla, ReglaDeIntentos, RegistroDeIntentosPort } from '../../application/ports/registro-de-intentos.port';

interface Anotado {
  /** Los intentos dentro de la ventana, en milisegundos. */
  fallos: number[];
  /** Desde y hasta cuándo está bloqueada, en milisegundos. Quedan puestos después de vencer. */
  bloqueadaDesde: number | null;
  bloqueadaHasta: number | null;
  /** Cuántos bloqueos seguidos lleva: elige cuánto dura el siguiente. */
  bloqueos: number;
  /** Cuánto dura la ventana de esta llave: para saber cuándo se puede olvidar. */
  ventanaMs: number;
}

/**
 * LOS INTENTOS, EN LA MEMORIA DEL PROCESO.
 *
 * Alcanza mientras producción corra UNA réplica (hoy, en Railway). Con dos,
 * cada una llevaría su propia cuenta y el tope se duplicaría: ese día esto pasa
 * a la base detrás del mismo puerto, sin tocar a quien lo usa. Un reinicio
 * borra los contadores, y lo único que regala es que el que estaba probando
 * claves empiece de cero.
 *
 * `anotarIntento` no espera nada entre mirar y anotar: es lo que lo hace un
 * solo paso aunque lleguen veinte pedidos juntos.
 *
 * Se limpia sola: cuando el mapa crece, se barre lo que ya no tiene intentos
 * en la ventana, ni bloqueo vigente, ni un bloqueo reciente que recordar para
 * el siguiente. Sin eso, alguien probando usuarios inventados de a miles
 * llenaría la memoria del servidor.
 */
@Injectable()
export class RegistroDeIntentosEnMemoriaAdapter extends RegistroDeIntentosPort {
  /** Desde cuántas llaves vale la pena barrer. */
  private static readonly BARRER_DESDE = 5_000;

  private readonly anotados = new Map<string, Anotado>();

  anotarIntento(llaves: LlaveConRegla[], ahora: Date, validoDesde: Date | null = null): Promise<Date | null> {
    const ms = ahora.getTime();
    if (this.anotados.size >= RegistroDeIntentosEnMemoriaAdapter.BARRER_DESDE) {
      this.barrer(ms);
    }

    // Primero se mira, sin tocar nada: si una sola está bloqueada, este
    // intento no cuenta (ni se mira la clave).
    let bloqueadaHasta: number | null = null;
    for (const llave of llaves) {
      const anotado = this.anotados.get(llave.llave);
      if (anotado === undefined) continue;
      this.descontarLoAnteriorAlCambio(anotado, llave.validoDesde !== undefined ? llave.validoDesde : validoDesde);
      if (anotado.bloqueadaHasta !== null && anotado.bloqueadaHasta > ms) {
        bloqueadaHasta = Math.max(bloqueadaHasta ?? 0, anotado.bloqueadaHasta);
      }
    }
    if (bloqueadaHasta !== null) {
      return Promise.resolve(new Date(bloqueadaHasta));
    }

    for (const { llave, regla, soloMirar } of llaves) {
      if (soloMirar === true) continue;
      this.anotados.set(llave, this.conUnIntentoMas(this.anotados.get(llave), regla, ms));
    }
    return Promise.resolve(null);
  }

  olvidar(llave: string): Promise<void> {
    this.anotados.delete(llave);
    return Promise.resolve();
  }

  olvidarLasQueEmpiezanCon(prefijo: string): Promise<void> {
    for (const llave of [...this.anotados.keys()]) {
      if (llave.startsWith(prefijo)) this.anotados.delete(llave);
    }
    return Promise.resolve();
  }

  /** Cuántas llaves recuerda. Solo para los tests de la limpieza. */
  get tamano(): number {
    return this.anotados.size;
  }

  private conUnIntentoMas(previo: Anotado | undefined, regla: ReglaDeIntentos, ms: number): Anotado {
    const anotado: Anotado = previo ?? {
      fallos: [],
      bloqueadaDesde: null,
      bloqueadaHasta: null,
      bloqueos: 0,
      ventanaMs: regla.ventanaMs,
    };
    anotado.ventanaMs = regla.ventanaMs;
    anotado.fallos = anotado.fallos.filter((cuando) => cuando > ms - regla.ventanaMs);
    anotado.fallos.push(ms);
    if (anotado.fallos.length >= regla.maximo) {
      // Bloqueos que se alargan si se repiten seguidos: el primero es corto
      // (la cajera con las mayúsculas puestas espera un minuto), el que insiste
      // espera cada vez más. Si el último ya terminó hace más de una ventana,
      // se vuelve a empezar por el corto.
      if (anotado.bloqueadaHasta === null || ms - anotado.bloqueadaHasta > regla.ventanaMs) {
        anotado.bloqueos = 0;
      }
      const duracion = regla.bloqueosMs[Math.min(anotado.bloqueos, regla.bloqueosMs.length - 1)];
      anotado.bloqueos += 1;
      anotado.bloqueadaDesde = ms;
      anotado.bloqueadaHasta = ms + duracion;
      // Al bloquear se empieza de cero: cuando el bloqueo vence, vuelve a tener
      // sus intentos enteros, no uno solo antes del siguiente bloqueo.
      anotado.fallos = [];
    }
    return anotado;
  }

  /** Lo anotado antes del último cambio de clave no cuenta: la cuenta quedó liberada. */
  private descontarLoAnteriorAlCambio(anotado: Anotado, validoDesde: Date | null): void {
    if (validoDesde === null) return;
    const desde = validoDesde.getTime();
    anotado.fallos = anotado.fallos.filter((cuando) => cuando >= desde);
    if (anotado.bloqueadaDesde !== null && anotado.bloqueadaDesde < desde) {
      anotado.bloqueadaDesde = null;
      anotado.bloqueadaHasta = null;
      anotado.bloqueos = 0;
    }
  }

  private barrer(ms: number): void {
    for (const [llave, anotado] of this.anotados) {
      const recordable = anotado.bloqueadaHasta !== null && anotado.bloqueadaHasta > ms - anotado.ventanaMs;
      const conIntentosVivos = anotado.fallos.some((cuando) => cuando > ms - anotado.ventanaMs);
      if (!recordable && !conIntentosVivos) {
        this.anotados.delete(llave);
      }
    }
  }
}
