import { diaChileno } from '@shared/domain/dia-chileno';
import { CertificacionDeBoletaRepository } from '../../domain/repositories/certificacion-de-boleta.repository';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { EmisorRepository } from '../../domain/repositories/emisor.repository';
import { AlmacenFirmaPort } from '../../domain/ports/almacen-firma.port';
import { FirmaDelSiiEnLosFoliosPort } from '../../domain/ports/firma-del-sii-en-los-folios.port';
import { FirmaDelSet, SetDePruebasPort } from '../../domain/ports/set-de-pruebas.port';
import { CertificacionDeBoleta } from '../../domain/entities/certificacion-de-boleta.entity';
import { EmisorFiscal } from '../../domain/datos-dte-origen';
import { leerFoliosDePrueba } from '../../domain/folios-de-prueba';
import {
  FaltaParaEmitirElSetException,
  FoliosDePruebaInsuficientesException,
  FoliosDePruebaNoSirvenException,
  PasoDeCertificacionFueraDeOrdenException,
  SetSinEnvioException,
} from '../../fiscal.exceptions';
import { LecturaDeCertificacion } from './lectura-de-certificacion';
import { PreparacionParaElSet } from './consultar-certificacion.use-case';

/**
 * LOS DATOS CON QUE SE ARMA EL SET: el emisor y la firma del negocio, los
 * mismos con que va a emitir de verdad. Si falta algo, lo dice todo junto.
 */
class DatosDelNegocio {
  constructor(
    private readonly emisores: EmisorRepository,
    private readonly certificados: CertificadoRepository,
    private readonly almacenFirma: AlmacenFirmaPort,
  ) {}

  async obtener(ahora: Date): Promise<{ emisor: EmisorFiscal; firma: FirmaDelSet }> {
    const [emisor, certificado] = await Promise.all([this.emisores.buscar(), this.certificados.vigente(ahora)]);
    const faltantes: string[] = [];
    if (emisor === null) faltantes.push('los datos del emisor');
    if (certificado === null) faltantes.push('el certificado digital vigente');
    if (emisor === null || certificado === null) {
      throw new FaltaParaEmitirElSetException(faltantes);
    }
    const credenciales = await this.almacenFirma.obtenerCredenciales(certificado);
    return {
      emisor: { ...emisor, codigoSucursalSii: null },
      firma: { pfx: credenciales.pfx, password: credenciales.password, rutTitular: credenciales.rutTitular },
    };
  }
}

async function certificacionEmpezada(certificaciones: CertificacionDeBoletaRepository): Promise<CertificacionDeBoleta> {
  const certificacion = await certificaciones.buscar();
  if (certificacion === null) {
    throw new PasoDeCertificacionFueraDeOrdenException('set_emitido', 'postular al ambiente de pruebas');
  }
  return certificacion;
}

/**
 * SUBIR LOS FOLIOS DE PRUEBA. Se aceptan solo si son de boleta, del ambiente
 * de pruebas y del RUT del negocio (ver `leerFoliosDePrueba`). Van cifrados a
 * la certificación, nunca a la tabla de folios con que se emite de verdad.
 *
 * Y si los firmó el SII con su llave de pruebas (100), la misma revisión que
 * la carga de folios (01-12-2026). Antes no se miraba: un archivo armado con
 * la forma del SII entraba, y el set salía con timbres que el SII rechaza.
 */
export class CargarFoliosDePruebaUseCase {
  constructor(
    private readonly certificaciones: CertificacionDeBoletaRepository,
    private readonly emisores: EmisorRepository,
    private readonly preparacion: PreparacionParaElSet,
    /** Opcional: sin él no se revisa la firma del SII (el modo simulado). */
    private readonly firmaDelSii?: FirmaDelSiiEnLosFoliosPort,
  ) {}

  async execute(cafXml: string, ahora: Date): Promise<LecturaDeCertificacion> {
    const emisor = await this.emisores.buscar();
    if (emisor === null) {
      throw new FaltaParaEmitirElSetException(['los datos del emisor']);
    }
    // Ya exige la llave 100 (el ambiente de pruebas): la firma se revisa con esa.
    const { desde, hasta } = leerFoliosDePrueba(cafXml, emisor.rut);
    if (this.firmaDelSii !== undefined && this.firmaDelSii.revisar(cafXml) !== 'valida') {
      throw new FoliosDePruebaNoSirvenException(
        'no trae la firma del SII o se modificó después de bajarlo. Bájalo de nuevo desde el ambiente de pruebas del SII y súbelo sin abrirlo ni editarlo.',
      );
    }
    const certificacion = await certificacionEmpezada(this.certificaciones);
    certificacion.cargarFoliosDePrueba(desde, hasta, ahora);
    await this.certificaciones.guardarFoliosDePrueba(certificacion, cafXml);
    return this.preparacion.leer(certificacion, ahora);
  }
}

/**
 * EMITIR EL SET: las cinco boletas, firmadas con el certificado del negocio,
 * al ambiente de pruebas del SII.
 *
 * Si el SII no recibe el sobre, no se anota nada: esos folios no se quemaron y
 * el próximo intento los vuelve a usar. Si lo recibe, quedan quemados pase lo
 * que pase después, y el siguiente intento arranca más arriba.
 */
export class EmitirSetDePruebasUseCase {
  private readonly datos: DatosDelNegocio;

  constructor(
    private readonly certificaciones: CertificacionDeBoletaRepository,
    emisores: EmisorRepository,
    certificados: CertificadoRepository,
    almacenFirma: AlmacenFirmaPort,
    private readonly setDePruebas: SetDePruebasPort,
    private readonly preparacion: PreparacionParaElSet,
  ) {
    this.datos = new DatosDelNegocio(emisores, certificados, almacenFirma);
  }

  async execute(ahora: Date): Promise<LecturaDeCertificacion> {
    const certificacion = await certificacionEmpezada(this.certificaciones);
    const { desde, hasta } = certificacion.foliosParaElSet();
    const [{ emisor, firma }, cafXml] = await Promise.all([
      this.datos.obtener(ahora),
      this.certificaciones.abrirFoliosDePrueba(),
    ]);
    if (cafXml === null) {
      throw new FoliosDePruebaInsuficientesException(0);
    }

    const { trackId } = await this.setDePruebas.emitir({
      emisor,
      fechaResolucion: certificacion.postuladoEl!,
      dia: diaChileno(ahora),
      cafXml,
      primerFolio: desde,
      firma,
    });

    certificacion.registrarEnvio(trackId, desde, hasta, ahora);
    await this.certificaciones.guardar(certificacion);
    return this.preparacion.leer(certificacion, ahora);
  }
}

/** Preguntarle al SII cómo le fue al último envío. */
export class ConsultarEstadoDelSetUseCase {
  private readonly datos: DatosDelNegocio;

  constructor(
    private readonly certificaciones: CertificacionDeBoletaRepository,
    emisores: EmisorRepository,
    certificados: CertificadoRepository,
    almacenFirma: AlmacenFirmaPort,
    private readonly setDePruebas: SetDePruebasPort,
    private readonly preparacion: PreparacionParaElSet,
  ) {
    this.datos = new DatosDelNegocio(emisores, certificados, almacenFirma);
  }

  async execute(ahora: Date): Promise<LecturaDeCertificacion> {
    const certificacion = await certificacionEmpezada(this.certificaciones);
    const ultimo = certificacion.ultimoEnvio();
    if (ultimo === null) {
      throw new SetSinEnvioException();
    }
    const { emisor, firma } = await this.datos.obtener(ahora);
    const estado = await this.setDePruebas.consultar(emisor.rut, ultimo.trackId, firma);
    certificacion.registrarEstado(ultimo.trackId, estado, ahora);
    await this.certificaciones.guardar(certificacion);
    return this.preparacion.leer(certificacion, ahora);
  }
}

/**
 * EL REPORTE DE FOLIOS DEL SET: los cinco del envío aceptado como utilizados y
 * los quemados en intentos malos como anulados, del día en que se emitió.
 */
export class EnviarReporteDelSetUseCase {
  private readonly datos: DatosDelNegocio;

  constructor(
    private readonly certificaciones: CertificacionDeBoletaRepository,
    emisores: EmisorRepository,
    certificados: CertificadoRepository,
    almacenFirma: AlmacenFirmaPort,
    private readonly setDePruebas: SetDePruebasPort,
    private readonly preparacion: PreparacionParaElSet,
  ) {
    this.datos = new DatosDelNegocio(emisores, certificados, almacenFirma);
  }

  async execute(ahora: Date): Promise<LecturaDeCertificacion> {
    const certificacion = await certificacionEmpezada(this.certificaciones);
    const aceptado = certificacion.envioAceptado();
    if (aceptado === null) {
      throw new PasoDeCertificacionFueraDeOrdenException('set_emitido', 'que el SII acepte las cinco boletas del set');
    }
    const { emisor, firma } = await this.datos.obtener(ahora);
    const dia = diaChileno(aceptado.enviadoEl);
    const secuencia = certificacion.secuenciaDelReporte(dia);
    const { trackId } = await this.setDePruebas.enviarReporte({
      emisor,
      fechaResolucion: certificacion.postuladoEl!,
      dia,
      emitidos: Array.from({ length: aceptado.hasta - aceptado.desde + 1 }, (_, i) => aceptado.desde + i),
      anulados: certificacion.foliosQuemados(),
      secuencia,
      firma,
    });
    certificacion.registrarReporte(trackId, dia, secuencia, ahora);
    await this.certificaciones.guardar(certificacion);
    return this.preparacion.leer(certificacion, ahora);
  }
}
