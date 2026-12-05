import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { rutDelArchivoDeFolios } from '../rut-del-archivo-de-folios';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { abrirTextoGuardado, cifrarComoTexto } from '@shared/infrastructure/crypto/cofre';
import { DocumentoTributario, DocumentoTributarioProps } from '../../../domain/entities/documento-tributario.entity';
import { Caf, CafProps } from '../../../domain/entities/caf.entity';
import { CertificadoDigital, CertificadoDigitalProps } from '../../../domain/entities/certificado-digital.entity';
import { TipoDte } from '../../../domain/value-objects/tipo-dte.vo';
import { EstadoDte } from '../../../domain/value-objects/estado-dte.vo';
import { Folio } from '../../../domain/value-objects/folio.vo';
import { TrackId } from '../../../domain/value-objects/track-id.vo';
import { RangoFolios } from '../../../domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '../../../domain/value-objects/archivo-caf.vo';
import { DatosDteOrigen } from '../../../domain/datos-dte-origen';
import { SobreEnvio, SobreEnvioProps, EstadoSobre, TipoSobre } from '../../../domain/entities/sobre-envio.entity';
import { DocumentoTributarioOrmEntity } from './documento-tributario.orm-entity';
import { CafOrmEntity } from './caf.orm-entity';
import { CertificadoDigitalOrmEntity } from './certificado-digital.orm-entity';
import { SobreEnvioOrmEntity } from './sobre-envio.orm-entity';
import { AmbienteSii } from '../../../domain/value-objects/ambiente-sii.vo';

export function documentoTributarioAOrm(dte: DocumentoTributario, tenantId: string): DocumentoTributarioOrmEntity {
  const fila = new DocumentoTributarioOrmEntity();
  fila.id = dte.id.toString();
  fila.tenantId = tenantId;
  fila.tipoDte = dte.tipoDte.codigo;
  fila.documentoOrigenId = dte.documentoOrigenId.toString();
  fila.estado = dte.estado.codigo;
  fila.folio = dte.folio ? dte.folio.valor : null;
  fila.timbradoEn = dte.timbradoEn;
  fila.trackId = dte.trackId ? dte.trackId.valor : null;
  fila.sobreId = dte.sobreId ? dte.sobreId.toString() : null;
  fila.xmlFirmado = dte.xmlFirmado;
  fila.motivoRechazo = dte.motivoRechazo;
  fila.intentosDeSubida = dte.intentosDeSubida;
  fila.rechazosDelSobreEntero = dte.rechazosDelSobreEntero;
  // datosOrigen ya es un DTO plano (fechas incluidas); jsonb serializa fechas como
  // string ISO y Postgres las devuelve como string también al leer sin un tipo de
  // columna `timestamp` — por eso el mapper inverso re-hidrata las fechas a mano.
  fila.datosOrigen = dte.datosOrigen as unknown as Record<string, unknown>;
  return fila;
}

export function documentoTributarioDesdeOrm(fila: DocumentoTributarioOrmEntity): DocumentoTributario {
  const datosOrigen = reviveFechasDatosOrigen(fila.datosOrigen);
  const props: DocumentoTributarioProps = {
    tipoDte: TipoDte.desdeCodigo(fila.tipoDte),
    documentoOrigenId: UniqueEntityId.desde(fila.documentoOrigenId),
    estado: EstadoDte.desdeCodigo(fila.estado),
    folio: fila.folio !== null ? Folio.crear(fila.folio) : null,
    timbradoEn: fila.timbradoEn,
    trackId: fila.trackId !== null ? TrackId.crear(fila.trackId) : null,
    sobreId: fila.sobreId !== null ? UniqueEntityId.desde(fila.sobreId) : null,
    xmlFirmado: fila.xmlFirmado,
    datosOrigen,
    motivoRechazo: fila.motivoRechazo ?? null,
    intentosDeSubida: fila.intentosDeSubida ?? 0,
    rechazosDelSobreEntero: fila.rechazosDelSobreEntero ?? 0,
  };
  return DocumentoTributario.desdePersistencia(props, UniqueEntityId.desde(fila.id));
}

export function sobreEnvioAOrm(sobre: SobreEnvio, tenantId: string): SobreEnvioOrmEntity {
  const fila = new SobreEnvioOrmEntity();
  fila.id = sobre.id.toString();
  fila.tenantId = tenantId;
  fila.tipoSobre = sobre.tipoSobre;
  fila.rutEmisor = sobre.rutEmisor;
  fila.trackId = sobre.trackId !== null ? sobre.trackId.valor : null;
  fila.estado = sobre.estado;
  fila.cantidadDocumentos = sobre.cantidadDocumentos;
  fila.enviadoEn = sobre.enviadoEn;
  fila.intentosConsulta = sobre.intentosConsulta;
  fila.proximaConsultaEn = sobre.proximaConsultaEn;
  fila.ultimaConsultaEn = sobre.ultimaConsultaEn;
  fila.aceptados = sobre.veredicto?.aceptados ?? null;
  fila.rechazados = sobre.veredicto?.rechazados ?? null;
  fila.reparos = sobre.veredicto?.reparos ?? null;
  fila.glosa = sobre.glosa;
  return fila;
}

export function sobreEnvioDesdeOrm(fila: SobreEnvioOrmEntity): SobreEnvio {
  const props: SobreEnvioProps = {
    tipoSobre: fila.tipoSobre as TipoSobre,
    rutEmisor: fila.rutEmisor,
    trackId: fila.trackId !== null ? TrackId.crear(fila.trackId) : null,
    estado: fila.estado as EstadoSobre,
    cantidadDocumentos: fila.cantidadDocumentos,
    enviadoEn: fila.enviadoEn,
    intentosConsulta: fila.intentosConsulta,
    proximaConsultaEn: fila.proximaConsultaEn,
    ultimaConsultaEn: fila.ultimaConsultaEn,
    veredicto:
      fila.aceptados !== null && fila.rechazados !== null && fila.reparos !== null
        ? { aceptados: fila.aceptados, rechazados: fila.rechazados, reparos: fila.reparos }
        : null,
    glosa: fila.glosa,
  };
  return SobreEnvio.desdePersistencia(props, UniqueEntityId.desde(fila.id));
}

/** jsonb devuelve `Date` como string ISO; revive los dos campos de fecha conocidos del DTO. */
function reviveFechasDatosOrigen(json: Record<string, unknown>): DatosDteOrigen {
  const clon = { ...json } as any;
  if (typeof clon.fechaEmision === 'string') {
    clon.fechaEmision = new Date(clon.fechaEmision);
  }
  if (clon.referencia && typeof clon.referencia === 'object' && typeof clon.referencia.fecha === 'string') {
    clon.referencia = { ...clon.referencia, fecha: new Date(clon.referencia.fecha) };
  }
  return clon as DatosDteOrigen;
}

export function cafAOrm(caf: Caf, tenantId: string): CafOrmEntity {
  const fila = new CafOrmEntity();
  fila.id = caf.id.toString();
  fila.tenantId = tenantId;
  fila.tipoDte = caf.tipoDte.codigo;
  fila.ambiente = caf.ambiente.nombre;
  fila.rangoDesde = caf.rango.desde;
  fila.rangoHasta = caf.rango.hasta;
  // EL CAF TRAE LA LLAVE PRIVADA QUE TIMBRA LOS FOLIOS: se guarda cifrado,
  // igual que el certificado. Se cifra en cada escritura (y la asignación de
  // folio reescribe la fila), así que no hay camino que lo deje en claro.
  fila.archivoXml = cifrarComoTexto(caf.archivo.contenidoXml);
  fila.fechaAutorizacion = caf.fechaAutorizacion;
  fila.ultimoFolioAsignado = caf.ultimoFolioAsignado;
  fila.ultimoNivelNotificado = caf.ultimoNivelNotificado;
  // Se saca del archivo en claro, antes de cifrarlo: así cualquier camino que
  // guarde un lote (a mano, pedido solo) deja su RUT.
  const rut = rutDelArchivoDeFolios(caf.archivo.contenidoXml);
  fila.rutEmisor = rut !== null && rut.length <= 20 ? rut : null;
  return fila;
}

export function cafDesdeOrm(fila: CafOrmEntity): Caf {
  const props: CafProps = {
    tipoDte: TipoDte.desdeCodigo(fila.tipoDte),
    ambiente: AmbienteSii.desdeNombre(fila.ambiente),
    rango: RangoFolios.crear(fila.rangoDesde, fila.rangoHasta),
    // Lee las dos formas: la cifrada y la fila de antes, en claro (ver la
    // migración ElCafSeGuardaCifrado).
    archivo: ArchivoCaf.crear({ contenidoXml: abrirTextoGuardado(fila.archivoXml) }),
    fechaAutorizacion: fila.fechaAutorizacion,
    ultimoFolioAsignado: fila.ultimoFolioAsignado,
    ultimoNivelNotificado: fila.ultimoNivelNotificado as CafProps['ultimoNivelNotificado'],
  };
  return Caf.desdePersistencia(props, UniqueEntityId.desde(fila.id));
}

export function certificadoDigitalAOrm(cert: CertificadoDigital, tenantId: string): CertificadoDigitalOrmEntity {
  const fila = new CertificadoDigitalOrmEntity();
  fila.id = cert.id.toString();
  fila.tenantId = tenantId;
  fila.rutContribuyente = cert.rutContribuyente.valor;
  fila.notValidAfter = cert.notValidAfter;
  fila.serie = cert.serie;
  return fila;
}

export function certificadoDigitalDesdeOrm(fila: CertificadoDigitalOrmEntity): CertificadoDigital {
  const props: CertificadoDigitalProps = {
    rutContribuyente: Rut.crear(fila.rutContribuyente),
    notValidAfter: fila.notValidAfter,
    serie: fila.serie,
    ultimoNivelNotificado: fila.ultimoNivelNotificado as CertificadoDigitalProps['ultimoNivelNotificado'],
  };
  return CertificadoDigital.desdePersistencia(props, UniqueEntityId.desde(fila.id));
}
