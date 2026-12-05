import { diaChileno } from '@shared/domain/dia-chileno';
import { CertificacionDeBoletaRepository } from '../../domain/repositories/certificacion-de-boleta.repository';
import { CertificacionDeBoleta, PasoMarcable } from '../../domain/entities/certificacion-de-boleta.entity';
import { LecturaDeCertificacion } from './lectura-de-certificacion';
import { PreparacionParaElSet } from './consultar-certificacion.use-case';

/**
 * "YA LO HICE". Los pasos que el dueño hace en el sitio del SII con su clave,
 * o que llegan por correo, como la aprobación. La certificación nace con el
 * primer paso marcado.
 */
export class MarcarPasoDeCertificacionUseCase {
  constructor(
    private readonly certificaciones: CertificacionDeBoletaRepository,
    private readonly preparacion: PreparacionParaElSet,
  ) {}

  async execute(paso: PasoMarcable, datos: { dia?: string }, ahora: Date): Promise<LecturaDeCertificacion> {
    const certificacion = (await this.certificaciones.buscar()) ?? CertificacionDeBoleta.nueva();
    switch (paso) {
      case 'postulado':
        certificacion.marcarPostulacion(datos.dia ?? diaChileno(ahora));
        break;
      case 'set_pedido':
        certificacion.marcarSetPedido(ahora);
        break;
      case 'revision_pedida':
        certificacion.marcarRevisionPedida(ahora);
        break;
      case 'set_aprobado':
        certificacion.marcarAprobado(ahora);
        break;
      case 'declaracion':
        certificacion.marcarDeclaracion(ahora);
        break;
      case 'desafiliado':
        certificacion.marcarDesafiliacion(ahora);
        break;
    }
    await this.certificaciones.guardar(certificacion);
    return this.preparacion.leer(certificacion, ahora);
  }
}

/** Deshacer un paso marcado por error, si lo que viene después no pasó todavía. */
export class DesmarcarPasoDeCertificacionUseCase {
  constructor(
    private readonly certificaciones: CertificacionDeBoletaRepository,
    private readonly preparacion: PreparacionParaElSet,
  ) {}

  async execute(paso: PasoMarcable, ahora: Date): Promise<LecturaDeCertificacion> {
    const certificacion = await this.certificaciones.buscar();
    if (certificacion === null) {
      return this.preparacion.leer(null, ahora);
    }
    certificacion.desmarcar(paso);
    await this.certificaciones.guardar(certificacion);
    return this.preparacion.leer(certificacion, ahora);
  }
}

/** Si hoy emite en el sistema gratuito del SII: de eso depende el último paso. */
export class ResponderSistemaGratuitoUseCase {
  constructor(
    private readonly certificaciones: CertificacionDeBoletaRepository,
    private readonly preparacion: PreparacionParaElSet,
  ) {}

  async execute(usa: boolean, ahora: Date): Promise<LecturaDeCertificacion> {
    const certificacion = (await this.certificaciones.buscar()) ?? CertificacionDeBoleta.nueva();
    certificacion.responderSistemaGratuito(usa);
    await this.certificaciones.guardar(certificacion);
    return this.preparacion.leer(certificacion, ahora);
  }
}
