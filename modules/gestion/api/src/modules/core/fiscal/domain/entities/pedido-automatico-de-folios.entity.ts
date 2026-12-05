import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { diaChileno } from '@shared/domain/dia-chileno';
import { Caf } from './caf.entity';
import { DIAS_DE_CONSUMO_MIRADOS } from './aviso-de-folios.entity';
import { FoliosPedidosSolos } from '../events/folios-pedidos-solos.event';
import { PedidoAutomaticoDeFoliosFallo } from '../events/pedido-automatico-de-folios-fallo.event';
import {
  CantidadDeFoliosFueraDeRangoException,
  FrecuenciaDePedidoNoPermitidaException,
} from '../../fiscal.exceptions';

/** Cada cuántos días se puede revisar: todos los días, por semana, por quincena o por mes. */
export const CADA_DIAS_PERMITIDOS = [1, 7, 15, 30] as const;
export const CANTIDAD_MINIMA_DE_FOLIOS = 1;
export const CANTIDAD_MAXIMA_DE_FOLIOS = 5000;
/** Lo que muestra la pantalla para un tipo que todavía no se configuró. */
export const CANTIDAD_POR_DEFECTO = 100;
export const CADA_DIAS_POR_DEFECTO = 7;

/**
 * Tres fallos seguidos y se deja de intentar solo. Un negocio con un problema
 * que no se arregla solo (la verificación de actividades pendiente, el
 * certificado vencido, el sistema gratuito del SII) recibiría si no un intento
 * por día para siempre, y un aviso de fallo por día que nadie lee.
 */
export const FALLOS_PARA_DETENERSE = 3;
/** Ni bueno ni malo: después de un intento, nada por esta vía hasta que pasen estas horas. */
export const HORAS_DE_ESPERA_TRAS_UN_INTENTO = 20;
/** Urgente es que los folios no alcancen para esta cantidad de días de venta. */
export const DIAS_QUE_TIENEN_QUE_ALCANZAR = 2;
/** Y si no hay consumo con qué medir los días, urgente es tener menos que esto. */
export const FOLIOS_MINIMOS_SIN_CONSUMO = 10;
/**
 * Pasado este tiempo, un candado tomado se da por abandonado (el proceso que lo
 * tomó se cayó a la mitad) y otra vuelta lo puede reclamar.
 */
export const MINUTOS_DEL_CANDADO = 15;

const MS_POR_MINUTO = 60 * 1000;
const MS_POR_HORA = 60 * MS_POR_MINUTO;
const MS_POR_DIA = 24 * MS_POR_HORA;

export type ResultadoDelIntento = 'pedido' | 'rechazado' | 'error';

export interface UltimoIntento {
  en: Date;
  resultado: ResultadoDelIntento;
  /** El rango que entregó el SII; null si no entregó nada. */
  desde: number | null;
  hasta: number | null;
  /** Por qué falló, en texto para el dueño; null si salió bien. */
  mensaje: string | null;
}

/** Cómo está hoy un tipo de documento: lo que queda y a qué ritmo se gasta. */
export interface FoliosDelTipo {
  /** Folios sin usar en los CAF vigentes (no vencidos) de ese tipo. */
  disponibles: number;
  usadosUltimos7Dias: number;
}

/** Lo que la regla necesita saber del pedido. */
export interface EstadoDelPedido {
  activo: boolean;
  cantidad: number;
  cadaDias: number;
  proximaRevision: Date | null;
  ultimoIntentoEn: Date | null;
  fallosSeguidos: number;
}

export type DecisionDelPedido =
  | { accion: 'nada'; porque: 'inactivo' | 'detenido' | 'esperando' | 'no_toca' }
  | { accion: 'pedir'; cantidad: number; urgente: boolean }
  | { accion: 'posponer'; hasta: Date };

/**
 * QUEDAN POCOS FOLIOS PARA LO QUE SE VENDE.
 *
 * Al ritmo de la última semana, que es el mismo con que se avisa que se acaban
 * (`nivelDeFolios`). Sin consumo con qué calcular días, un piso en folios.
 * La cuenta va en enteros: `disponibles / (usados / 7) < 2` es lo mismo que
 * `disponibles * 7 < 2 * usados`, y así un 1,9 no se redondea a 2.
 */
export function quedanPocosFolios(folios: FoliosDelTipo): boolean {
  if (folios.disponibles <= 0) {
    return true;
  }
  if (folios.usadosUltimos7Dias > 0) {
    return folios.disponibles * DIAS_DE_CONSUMO_MIRADOS < DIAS_QUE_TIENEN_QUE_ALCANZAR * folios.usadosUltimos7Dias;
  }
  return folios.disponibles < FOLIOS_MINIMOS_SIN_CONSUMO;
}

/**
 * NUNCA DOS PEDIDOS EL MISMO DÍA POR ESTA VÍA.
 *
 * Las 20 horas dejan que la revisión de mañana a la misma hora no se salte por
 * unos segundos de diferencia. El día chileno cubre lo que las 20 horas no: un
 * intento a las 00:40 y otro a las 20:40 del mismo día. Sin él, el aviso de
 * fallo que dice "lo volvemos a intentar mañana" mentiría.
 */
function esperandoTrasUnIntento(ultimoIntentoEn: Date | null, ahora: Date): boolean {
  if (ultimoIntentoEn === null) {
    return false;
  }
  const horas = (ahora.getTime() - ultimoIntentoEn.getTime()) / MS_POR_HORA;
  return horas < HORAS_DE_ESPERA_TRAS_UN_INTENTO || diaChileno(ultimoIntentoEn) === diaChileno(ahora);
}

/**
 * LA REGLA DEL PEDIDO AUTOMÁTICO: qué hacer en esta vuelta con un tipo de
 * documento. Función pura y en este orden, porque el orden es la regla:
 *
 * 1. Inactivo: nada.
 * 2. Detenido por tres fallos seguidos: nada, hasta que el dueño vuelva a guardar.
 * 3. Hubo un intento hace poco (ver `esperandoTrasUnIntento`): nada.
 * 4. Quedan pocos folios para lo que se vende: se pide YA, aunque no toque
 *    revisar. Sin folios la caja vende sin boleta, y eso es multable.
 * 5. Tocaba revisar: si quedan menos que `cantidad`, se pide `cantidad`; si
 *    quedan más, se corre la revisión `cadaDias` días. Es RELLENAR, no pedir a
 *    ciegas: los folios vencen a los seis meses y lo que el SII entrega no se
 *    devuelve.
 * 6. Si no, nada.
 */
export function decidirPedidoAutomatico(estado: EstadoDelPedido, folios: FoliosDelTipo, ahora: Date): DecisionDelPedido {
  if (!estado.activo) {
    return { accion: 'nada', porque: 'inactivo' };
  }
  if (estado.fallosSeguidos >= FALLOS_PARA_DETENERSE) {
    return { accion: 'nada', porque: 'detenido' };
  }
  if (esperandoTrasUnIntento(estado.ultimoIntentoEn, ahora)) {
    return { accion: 'nada', porque: 'esperando' };
  }
  if (quedanPocosFolios(folios)) {
    return { accion: 'pedir', cantidad: estado.cantidad, urgente: true };
  }
  const tocaRevisar = estado.proximaRevision === null || ahora.getTime() >= estado.proximaRevision.getTime();
  if (!tocaRevisar) {
    return { accion: 'nada', porque: 'no_toca' };
  }
  if (folios.disponibles < estado.cantidad) {
    return { accion: 'pedir', cantidad: estado.cantidad, urgente: false };
  }
  return { accion: 'posponer', hasta: revisionSiguiente(ahora, estado.cadaDias) };
}

/**
 * `cadaDias` después, en el mismo minuto del reloj. Sin cortar los segundos,
 * cada vuelta empujaría la revisión siguiente justo después de la hora en que
 * corre el proceso, y la revisión se iría corriendo una hora por vez.
 */
function revisionSiguiente(ahora: Date, cadaDias: number): Date {
  const alMinuto = Math.floor(ahora.getTime() / MS_POR_MINUTO) * MS_POR_MINUTO;
  return new Date(alMinuto + cadaDias * MS_POR_DIA);
}

/** Folios sin usar por tipo, sumando solo los CAF que a `hoy` no vencieron. */
export function foliosDisponiblesPorTipo(cafs: Caf[], hoy: Date): Map<number, number> {
  const porTipo = new Map<number, number>();
  for (const caf of cafs) {
    if (caf.estaVencido(hoy)) {
      continue;
    }
    porTipo.set(caf.tipoDte.codigo, (porTipo.get(caf.tipoDte.codigo) ?? 0) + caf.foliosDisponibles());
  }
  return porTipo;
}

export interface EleccionDelDueno {
  activo: boolean;
  cantidad: number;
  cadaDias: number;
}

export interface PedidoAutomaticoDeFoliosProps extends EleccionDelDueno {
  tipoDte: number;
  proximaRevision: Date | null;
  ultimoIntento: UltimoIntento | null;
  fallosSeguidos: number;
  /**
   * Cuándo guardó el dueño su elección por última vez; null si nunca. La vuelta
   * del proceso la usa para saber si el dueño guardó mientras ella pedía: si
   * guardó, lo de él manda (ver `PedidoAutomaticoDeFoliosRepository.registrarVuelta`).
   */
  eleccionGuardadaEn: Date | null;
}

/** El SII ya asignó un rango que no quedó cargado (`FoliosAsignadosSinCargarException`). */
export interface RangoSinCargar {
  rango: { desde: number; hasta: number } | null;
  /** Qué falló, en pocas palabras: va en el aviso. */
  motivo: string;
  /** El texto completo, con qué hacer: es lo que muestra la pantalla. */
  explicacion: string;
}

/**
 * EL PEDIDO AUTOMÁTICO DE FOLIOS de un tipo de documento: lo que eligió el
 * dueño (si está activo, cuántos pedir cada vez y cada cuántos días revisar) y
 * cómo le fue la última vez.
 *
 * Uno por tipo por negocio, y esa es su identidad: el id se deriva del tipo y
 * la tabla tiene de clave (negocio, tipo).
 */
export class PedidoAutomaticoDeFolios extends AggregateRoot<PedidoAutomaticoDeFoliosProps> {
  private constructor(props: PedidoAutomaticoDeFoliosProps) {
    super(props, UniqueEntityId.derivado(`pedido-automatico-de-folios:${props.tipoDte}`));
  }

  /** Un tipo que nadie configuró: apagado y con lo que propone la pantalla. */
  static nuevo(tipoDte: number): PedidoAutomaticoDeFolios {
    return new PedidoAutomaticoDeFolios({
      tipoDte,
      activo: false,
      cantidad: CANTIDAD_POR_DEFECTO,
      cadaDias: CADA_DIAS_POR_DEFECTO,
      proximaRevision: null,
      ultimoIntento: null,
      fallosSeguidos: 0,
      eleccionGuardadaEn: null,
    });
  }

  static desdePersistencia(props: PedidoAutomaticoDeFoliosProps): PedidoAutomaticoDeFolios {
    return new PedidoAutomaticoDeFolios(props);
  }

  /**
   * Lo que elige el dueño. GUARDAR DESTRABA: los fallos vuelven a cero, que es
   * la única salida de un pedido detenido, a propósito. Quien lo vuelve a
   * guardar es quien sabe si el problema del SII ya se arregló.
   *
   * Activo, la revisión queda para la vuelta siguiente: si con lo nuevo faltan
   * folios, se piden ahí (siempre respetando la espera tras el último intento).
   */
  configurar(eleccion: EleccionDelDueno, ahora: Date): void {
    if (
      !Number.isInteger(eleccion.cantidad) ||
      eleccion.cantidad < CANTIDAD_MINIMA_DE_FOLIOS ||
      eleccion.cantidad > CANTIDAD_MAXIMA_DE_FOLIOS
    ) {
      throw new CantidadDeFoliosFueraDeRangoException(eleccion.cantidad, CANTIDAD_MINIMA_DE_FOLIOS, CANTIDAD_MAXIMA_DE_FOLIOS);
    }
    if (!(CADA_DIAS_PERMITIDOS as readonly number[]).includes(eleccion.cadaDias)) {
      throw new FrecuenciaDePedidoNoPermitidaException(eleccion.cadaDias, CADA_DIAS_PERMITIDOS);
    }
    this.props.activo = eleccion.activo;
    this.props.cantidad = eleccion.cantidad;
    this.props.cadaDias = eleccion.cadaDias;
    this.props.fallosSeguidos = 0;
    this.props.proximaRevision = eleccion.activo ? ahora : null;
    this.props.eleccionGuardadaEn = ahora;
  }

  decidir(folios: FoliosDelTipo, ahora: Date): DecisionDelPedido {
    return decidirPedidoAutomatico(
      {
        activo: this.props.activo,
        cantidad: this.props.cantidad,
        cadaDias: this.props.cadaDias,
        proximaRevision: this.props.proximaRevision,
        ultimoIntentoEn: this.props.ultimoIntento?.en ?? null,
        fallosSeguidos: this.props.fallosSeguidos,
      },
      folios,
      ahora,
    );
  }

  /** Tocaba revisar y alcanzaba: la próxima revisión, `cadaDias` después. */
  posponer(ahora: Date): void {
    this.props.proximaRevision = revisionSiguiente(ahora, this.props.cadaDias);
  }

  /** El SII entregó el rango y el CAF ya está guardado. Registra `folios.pedidos_solos`. */
  registrarPedido(rango: { desde: number; hasta: number }, ahora: Date): void {
    this.props.ultimoIntento = { en: ahora, resultado: 'pedido', desde: rango.desde, hasta: rango.hasta, mensaje: null };
    this.props.fallosSeguidos = 0;
    this.props.proximaRevision = revisionSiguiente(ahora, this.props.cadaDias);
    this.record(
      new FoliosPedidosSolos(this.id.toString(), this.props.tipoDte, rango.hasta - rango.desde + 1, rango.desde, rango.hasta),
    );
  }

  /**
   * No hubo folios. La próxima revisión no se mueve: si tocaba, sigue tocando,
   * y el intento siguiente lo frena la espera, no la fecha. Registra
   * `folios.pedido_automatico_fallo`, que dice si con este quedó detenido.
   */
  registrarFallo(resultado: 'rechazado' | 'error', motivo: string, ahora: Date): void {
    this.props.ultimoIntento = { en: ahora, resultado, desde: null, hasta: null, mensaje: motivo };
    this.props.fallosSeguidos += 1;
    this.record(new PedidoAutomaticoDeFoliosFallo(this.id.toString(), this.props.tipoDte, motivo, this.detenido));
  }

  /**
   * EL SII YA ASIGNÓ UN RANGO QUE NO QUEDÓ CARGADO: se detiene de inmediato,
   * sin esperar los tres fallos. Mañana volvería a pedir y quemaría otro rango,
   * y el que se perdió sigue ahí, en el sitio del SII, esperando que lo bajen.
   * Guardar de nuevo lo destraba, igual que siempre.
   */
  registrarRangoSinCargar(sinCargar: RangoSinCargar, ahora: Date): void {
    this.props.ultimoIntento = {
      en: ahora,
      resultado: 'error',
      desde: sinCargar.rango?.desde ?? null,
      hasta: sinCargar.rango?.hasta ?? null,
      mensaje: sinCargar.explicacion,
    };
    this.props.fallosSeguidos = Math.max(this.props.fallosSeguidos + 1, FALLOS_PARA_DETENERSE);
    this.record(
      new PedidoAutomaticoDeFoliosFallo(
        this.id.toString(),
        this.props.tipoDte,
        sinCargar.motivo,
        true,
        true,
        sinCargar.rango?.desde ?? null,
        sinCargar.rango?.hasta ?? null,
      ),
    );
  }

  get tipoDte(): number {
    return this.props.tipoDte;
  }

  get eleccionGuardadaEn(): Date | null {
    return this.props.eleccionGuardadaEn;
  }

  get activo(): boolean {
    return this.props.activo;
  }

  get cantidad(): number {
    return this.props.cantidad;
  }

  get cadaDias(): number {
    return this.props.cadaDias;
  }

  get proximaRevision(): Date | null {
    return this.props.proximaRevision;
  }

  get ultimoIntento(): UltimoIntento | null {
    return this.props.ultimoIntento === null ? null : { ...this.props.ultimoIntento };
  }

  get fallosSeguidos(): number {
    return this.props.fallosSeguidos;
  }

  /** Tres fallos seguidos: no se vuelve a intentar solo hasta que el dueño guarde otra vez. */
  get detenido(): boolean {
    return this.props.fallosSeguidos >= FALLOS_PARA_DETENERSE;
  }
}
