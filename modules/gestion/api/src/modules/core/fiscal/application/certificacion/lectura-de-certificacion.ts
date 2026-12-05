import {
  CertificacionDeBoleta,
  EnvioDelSet,
  PasoDeCertificacion,
} from '../../domain/entities/certificacion-de-boleta.entity';

export interface LecturaDeEnvio {
  trackId: string;
  desde: number;
  hasta: number;
  enviadoEl: string;
  estado: string | null;
  glosa: string | null;
  aceptados: number | null;
  rechazados: number | null;
  reparos: number | null;
  consultadoEl: string | null;
}

/** Lo que ven las pantallas de la certificación de un negocio. */
export interface LecturaDeCertificacion {
  /**
   * Ya emite boletas de verdad (tiene folios de boleta de producción): el SII
   * ya lo autorizó y no necesita el set. Es el caso de don Claudio.
   */
  yaAutorizado: boolean;
  /** Si ya marcó algo. Antes de eso todo va en `null`. */
  empezada: boolean;
  pasoActual: PasoDeCertificacion | 'completa';
  postuladoEl: string | null;
  setPedidoEl: string | null;
  usaSistemaGratuito: boolean | null;
  foliosDePrueba: { desde: number; hasta: number; cargadosEl: string; libres: number } | null;
  envios: LecturaDeEnvio[];
  /** El envío que se informa al SII, si el último salió bueno. */
  envioAceptado: LecturaDeEnvio | null;
  reporte: { trackId: string; dia: string; secuencia: number; enviadoEl: string } | null;
  revisionPedidaEl: string | null;
  aprobadoEl: string | null;
  declaracionEl: string | null;
  desafiliadoEl: string | null;
  /** Lo que falta en el negocio para armar el set: datos del emisor, certificado. */
  faltaParaElSet: string[];
}

const enTexto = (fecha: Date | null): string | null => (fecha === null ? null : fecha.toISOString());

function lecturaDeEnvio(envio: EnvioDelSet): LecturaDeEnvio {
  return { ...envio, enviadoEl: envio.enviadoEl.toISOString(), consultadoEl: enTexto(envio.consultadoEl) };
}

export function lecturaDeCertificacion(
  certificacion: CertificacionDeBoleta | null,
  extras: { yaAutorizado: boolean; faltaParaElSet: string[] },
): LecturaDeCertificacion {
  const c = certificacion ?? CertificacionDeBoleta.nueva();
  const aceptado = c.envioAceptado();
  const folios = c.foliosDePrueba;
  return {
    yaAutorizado: extras.yaAutorizado,
    empezada: certificacion !== null,
    pasoActual: c.pasoActual(),
    postuladoEl: c.postuladoEl,
    setPedidoEl: enTexto(c.setPedidoEl),
    usaSistemaGratuito: c.usaSistemaGratuito,
    foliosDePrueba:
      folios === null
        ? null
        : { desde: folios.desde, hasta: folios.hasta, cargadosEl: folios.cargadosEl.toISOString(), libres: c.foliosLibres },
    envios: c.envios.map(lecturaDeEnvio),
    envioAceptado: aceptado === null ? null : lecturaDeEnvio(aceptado),
    reporte: c.reporte === null ? null : { ...c.reporte, enviadoEl: c.reporte.enviadoEl.toISOString() },
    revisionPedidaEl: enTexto(c.revisionPedidaEl),
    aprobadoEl: enTexto(c.aprobadoEl),
    declaracionEl: enTexto(c.declaracionEl),
    desafiliadoEl: enTexto(c.desafiliadoEl),
    faltaParaElSet: extras.faltaParaElSet,
  };
}
