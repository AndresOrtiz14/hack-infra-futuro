import { CafRepository } from '../../domain/repositories/caf.repository';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { EmisorRepository } from '../../domain/repositories/emisor.repository';
import { CertificacionDeBoletaRepository } from '../../domain/repositories/certificacion-de-boleta.repository';
import { CertificacionDeBoleta } from '../../domain/entities/certificacion-de-boleta.entity';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { LecturaDeCertificacion, lecturaDeCertificacion } from './lectura-de-certificacion';

const BOLETA = 39;

/**
 * LO QUE EL NEGOCIO TIENE, O NO, PARA LA CERTIFICACIÓN: si el SII ya lo
 * autorizó y qué le falta para poder armar el set.
 */
export class PreparacionParaElSet {
  constructor(
    private readonly cafs: CafRepository,
    private readonly emisores: EmisorRepository,
    private readonly certificados: CertificadoRepository,
  ) {}

  /**
   * TENER FOLIOS DE BOLETA DE PRODUCCIÓN ES LA PRUEBA de que el SII ya lo
   * autorizó: sin autorización, el SII no los entrega. A ese negocio no se le
   * muestra el camino del set.
   */
  async yaAutorizado(): Promise<boolean> {
    const cafs = await this.cafs.listar();
    return cafs.some((caf) => caf.tipoDte.codigo === BOLETA && caf.ambiente.equals(AmbienteSii.PRODUCCION));
  }

  /** Lo que falta para armar el set, en palabras. Vacío si está todo. */
  async faltaParaElSet(ahora: Date): Promise<string[]> {
    const [emisor, certificado] = await Promise.all([this.emisores.buscar(), this.certificados.vigente(ahora)]);
    const faltantes: string[] = [];
    if (emisor === null) faltantes.push('los datos del emisor');
    if (certificado === null) faltantes.push('el certificado digital vigente');
    return faltantes;
  }

  async leer(certificacion: CertificacionDeBoleta | null, ahora: Date): Promise<LecturaDeCertificacion> {
    const [yaAutorizado, faltaParaElSet] = await Promise.all([this.yaAutorizado(), this.faltaParaElSet(ahora)]);
    return lecturaDeCertificacion(certificacion, { yaAutorizado, faltaParaElSet });
  }
}

/** En qué va la certificación del negocio activo. Solo lectura. */
export class ConsultarCertificacionUseCase {
  constructor(
    private readonly certificaciones: CertificacionDeBoletaRepository,
    private readonly preparacion: PreparacionParaElSet,
  ) {}

  async execute(ahora: Date): Promise<LecturaDeCertificacion> {
    return this.preparacion.leer(await this.certificaciones.buscar(), ahora);
  }
}

export interface CertificacionesDeLaPlataforma {
  /** Los negocios que ya emiten boletas por HiGestio, rumbo a los diez del SII. */
  negociosQueEmitenBoletas: number;
  certificaciones: Array<{ negocioId: string } & LecturaDeCertificacion>;
}

/**
 * LAS CERTIFICACIONES DE TODOS LOS NEGOCIOS, para la consola. Sin lo que falta
 * de cada uno (emisor, certificado): eso se pide al abrir uno, porque obliga a
 * entrar a cada negocio.
 */
export class ListarCertificacionesUseCase {
  constructor(private readonly certificaciones: CertificacionDeBoletaRepository) {}

  async execute(): Promise<CertificacionesDeLaPlataforma> {
    const [todas, negociosQueEmitenBoletas] = await Promise.all([
      this.certificaciones.listarDeTodosLosNegocios(),
      this.certificaciones.contarNegociosQueEmitenBoletas(),
    ]);
    return {
      negociosQueEmitenBoletas,
      certificaciones: todas.map(({ negocioId, certificacion }) => ({
        negocioId,
        ...lecturaDeCertificacion(certificacion, { yaAutorizado: false, faltaParaElSet: [] }),
      })),
    };
  }
}
