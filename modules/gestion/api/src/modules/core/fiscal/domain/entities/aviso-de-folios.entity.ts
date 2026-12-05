import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { FoliosPorAcabarse, NivelFolios } from '../events/folios-por-acabarse.event';

/** Cuántos días de ventas se miran para saber a qué ritmo se gastan los folios. */
export const DIAS_DE_CONSUMO_MIRADOS = 7;

/**
 * El juego de folios de un tipo de documento, tal como está hoy: los CAF que no
 * vencieron (agotados incluidos), cuántos folios quedan entre todos y cuántos se
 * usaron en los últimos siete días.
 */
export interface JuegoDeFolios {
  cafIds: string[];
  disponibles: number;
  consumoUltimos7Dias: number;
}

/**
 * EL NIVEL DE AVISO QUE CORRESPONDE (O5-RF3).
 *
 * Por días al ritmo de la última semana, con un piso en folios para cuando no
 * hay consumo con qué calcular (el que recién empieza, o el tipo que casi no se
 * usa): 7 días o 50 folios, y 2 días o 10 folios.
 *
 * La cuenta de días va sin redondear, en enteros: `disponibles / (consumo / 7)
 * <= 7` es lo mismo que `disponibles <= consumo`, y así un 7,9 no se cuela como 7.
 */
export function nivelDeFolios(disponibles: number, consumoUltimos7Dias: number): NivelFolios | null {
  const hayConsumo = consumoUltimos7Dias > 0;
  if (disponibles <= 10 || (hayConsumo && disponibles * DIAS_DE_CONSUMO_MIRADOS <= 2 * consumoUltimos7Dias)) {
    return 2;
  }
  if (disponibles <= 50 || (hayConsumo && disponibles <= consumoUltimos7Dias)) {
    return 7;
  }
  return null;
}

/** Días completos que alcanzan al ritmo de la última semana, o `null` si no se usó ninguno. */
export function diasQueAlcanzan(disponibles: number, consumoUltimos7Dias: number): number | null {
  if (consumoUltimos7Dias <= 0) {
    return null;
  }
  return Math.floor((disponibles * DIAS_DE_CONSUMO_MIRADOS) / consumoUltimos7Dias);
}

export interface AvisoDeFoliosProps {
  tipoDte: number;
  /** El nivel ya avisado para el juego de `cafsAvisados`. */
  nivelAvisado: NivelFolios | null;
  /** Los CAF que formaban el juego cuando se avisó. */
  cafsAvisados: string[];
}

/**
 * LO QUE YA SE LE AVISÓ AL NEGOCIO sobre los folios de un tipo de documento.
 *
 * Existe para avisar UNA vez por nivel: el cron corre todos los días, y repetir
 * "se te acaban los folios" cada noche es la forma más rápida de que el aviso
 * que importa pase desapercibido.
 *
 * Vive APARTE del CAF a propósito. El CAF tiene un solo camino de escritura para
 * su contador de folios (la emisión, bajo lock), y un proceso que lo guardara
 * desde una foto vieja haría retroceder el contador (ver
 * `CafRepository.guardarAlertaVencimiento`). Esto escribe en su propia tabla y no
 * toca `cafs` nunca.
 */
export class AvisoDeFolios extends AggregateRoot<AvisoDeFoliosProps> {
  private constructor(props: AvisoDeFoliosProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** Un tipo del que todavía no se avisó nada. */
  static nuevo(tipoDte: number): AvisoDeFolios {
    return new AvisoDeFolios({ tipoDte, nivelAvisado: null, cafsAvisados: [] });
  }

  static desdePersistencia(props: AvisoDeFoliosProps, id: UniqueEntityId): AvisoDeFolios {
    return new AvisoDeFolios(props, id);
  }

  /**
   * Registra `folios.por_acabarse` si el juego llegó a un nivel más urgente que
   * el ya avisado. Idempotente dentro del mismo nivel.
   *
   * CARGAR FOLIOS NUEVOS REINICIA LA CUENTA: si aparece un CAF que no estaba en
   * el juego avisado, lo avisado era de otro juego y no cuenta. Que un CAF se
   * agote o venza no reinicia nada: el juego es el mismo, con menos.
   */
  evaluar(juego: JuegoDeFolios): void {
    const nivel = nivelDeFolios(juego.disponibles, juego.consumoUltimos7Dias);
    if (nivel === null) {
      return;
    }
    const cargaronFolios = juego.cafIds.some((id) => !this.props.cafsAvisados.includes(id));
    const yaAvisado = cargaronFolios ? null : this.props.nivelAvisado;
    if (yaAvisado !== null && nivel >= yaAvisado) {
      return;
    }
    this.props.nivelAvisado = nivel;
    this.props.cafsAvisados = [...juego.cafIds];
    this.record(
      new FoliosPorAcabarse(
        this.id.toString(),
        this.props.tipoDte,
        nivel,
        juego.disponibles,
        juego.consumoUltimos7Dias,
        diasQueAlcanzan(juego.disponibles, juego.consumoUltimos7Dias),
        UniqueEntityId.derivado([...juego.cafIds].sort().join(',')).toString(),
      ),
    );
  }

  get tipoDte(): number {
    return this.props.tipoDte;
  }

  get nivelAvisado(): NivelFolios | null {
    return this.props.nivelAvisado;
  }

  get cafsAvisados(): string[] {
    return [...this.props.cafsAvisados];
  }
}
