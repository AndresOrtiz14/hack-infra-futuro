import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { diasHastaVencimiento, NivelAlerta, nivelAlertaPara } from '../alertas-vencimiento';
import { CertificadoPorVencer } from '../events/certificado-por-vencer.event';
import { CertificadoVencido } from '../events/certificado-vencido.event';
import { CertificadoVencidoException } from '../../fiscal.exceptions';


export interface CertificadoDigitalProps {
  /** Contribuyente titular del certificado (RUT del SII). */
  rutContribuyente: Rut;
  /** Fin de vigencia del certificado (campo notValidAfter del X.509). */
  notValidAfter: Date;
  /** Serie/alias con que se identifica el certificado en el keystore. */
  serie: string;
  /**
   * El último peldaño de "por vencer" que ya se avisó de ESTE certificado.
   * Se guarda (01-12-2026): antes vivía solo en memoria, se perdía en cada
   * lectura de la base y el mismo aviso llegaba todos los días por ~58 días.
   */
  ultimoNivelNotificado?: NivelAlerta | null;
}

export interface CrearCertificadoDigital {
  rutContribuyente: Rut;
  notValidAfter: Date;
  serie: string;
}

/**
 * Certificado digital del contribuyente: la clave con que se FIRMA cada DTE
 * antes de enviarlo al SII. Sin certificado vigente no se firma nada (RN-12).
 *
 * El reloj SIEMPRE llega por parámetro (`hoy: Date`); la vigencia se pregunta,
 * nunca se asume de la hora del sistema.
 */
export class CertificadoDigital extends AggregateRoot<CertificadoDigitalProps> {
  private constructor(props: CertificadoDigitalProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** Sin evento de creación: los avisos aparecen recién al acercarse el vencimiento. */
  static crear(datos: CrearCertificadoDigital): CertificadoDigital {
    return new CertificadoDigital({
      rutContribuyente: datos.rutContribuyente,
      notValidAfter: datos.notValidAfter,
      serie: datos.serie,
    });
  }

  /** Rehidrata desde persistencia: sin eventos ni validaciones (el estado guardado ya fue válido). */
  static desdePersistencia(props: CertificadoDigitalProps, id: UniqueEntityId): CertificadoDigital {
    return new CertificadoDigital(props, id);
  }

  /** RN-12: vigente mientras `hoy` no haya alcanzado notValidAfter. */
  estaVigente(hoy: Date): boolean {
    return hoy.getTime() < this.props.notValidAfter.getTime();
  }

  /** RN-12: exige vigencia antes de firmar; si venció lanza `CertificadoVencidoException`. */
  exigirVigencia(hoy: Date): void {
    if (!this.estaVigente(hoy)) {
      throw new CertificadoVencidoException(this.id.toString(), this.props.notValidAfter);
    }
  }

  /** Días completos que faltan para el vencimiento (0 o negativo si ya venció). */
  diasParaVencer(hoy: Date): number {
    return diasHastaVencimiento(hoy, this.props.notValidAfter);
  }

  /**
   * RN-13: peldaño de la escalera (60/30/15/7) para `hoy`, o null si falta más
   * de 60 días o si ya venció.
   */
  nivelAlerta(hoy: Date): NivelAlerta | null {
    return nivelAlertaPara(this.diasParaVencer(hoy));
  }

  /**
   * RN-13: registra `certificado.por_vencer` UNA vez por peldaño alcanzado.
   * `hoy` llega por parámetro (cron de application).
   *
   * EL ÚLTIMO DÍA Y DESPUÉS, `certificado.vencido` en cada revisión: con menos
   * de un día (o ya vencido) la escalera ya no sirve, lo que hay que decir es
   * que hoy deja de firmar, o que ya no firma. `avisarVencido: false` lo calla
   * cuando ese aviso no corresponde (hay otro certificado que sí sirve, o el
   * negocio no emite).
   */
  evaluarAlertaVencimiento(hoy: Date, opciones: { avisarVencido?: boolean } = {}): void {
    if (this.diasParaVencer(hoy) <= 1) {
      if (opciones.avisarVencido !== false) {
        this.record(
          new CertificadoVencido(
            this.id.toString(),
            this.props.rutContribuyente.valor,
            this.props.notValidAfter.toISOString(),
            !this.estaVigente(hoy),
          ),
        );
      }
      return;
    }
    const nivel = this.nivelAlerta(hoy);
    if (nivel === null) {
      return;
    }
    const yaAvisado = this.props.ultimoNivelNotificado ?? null;
    if (yaAvisado !== null && nivel >= yaAvisado) {
      return;
    }
    this.props.ultimoNivelNotificado = nivel;
    this.record(
      new CertificadoPorVencer(
        this.id.toString(),
        this.props.rutContribuyente.valor,
        nivel,
        this.diasParaVencer(hoy),
      ),
    );
  }

  get rutContribuyente(): Rut {
    return this.props.rutContribuyente;
  }

  get notValidAfter(): Date {
    return this.props.notValidAfter;
  }

  get serie(): string {
    return this.props.serie;
  }

  get ultimoNivelNotificado(): NivelAlerta | null {
    return this.props.ultimoNivelNotificado ?? null;
  }
}
