import { Injectable, Logger } from '@nestjs/common';
import {
  EmisorDtePort,
  EstadoConsulta,
  EstadoConsultaSobre,
  DocumentoParaSobre,
  ReferenciaSobre,
} from '../../domain/ports/emisor-dte.port';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { Caf } from '../../domain/entities/caf.entity';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import { CredencialesFirma } from '../../domain/ports/almacen-firma.port';
import { AmbienteDeEmisionPort } from '../../domain/ports/ambiente-de-emision.port';
import { EnvioRechazadoPorElSiiException } from '../../fiscal.exceptions';
import { credencialesParaFirmar } from './propio/credenciales-del-certificado';
import { CredencialesDeFirma, firmarElemento } from './propio/xmldsig.firmador';
import { construirDocumentoFirmado } from './propio/documento-firmado';
import {
  construirSetDte,
  envolverSetDte,
  ESPACIOS_DE_NOMBRES_DEL_SOBRE,
} from './propio/sobre-xml.builder';
import { obtenerToken, servidorDelSii } from './propio/autenticacion-sii';
import { generarRepresentacionImpresa } from './representacion-impresa';
import { enlaceDeConsulta } from '../http/enlace-de-consulta';
import {
  enviarSobreDeBoletas,
  consultarEnvioDeBoletas,
  EstadoDelEnvioDeBoletas,
} from './propio/envio-boleta-sii';
import { obtenerTokenDeFactura, servidorDeFactura } from './propio/autenticacion-factura-sii';
import {
  subirArchivoAlSii,
  consultarEstadoDelEnvio,
  EstadoDelEnvio,
} from './propio/upload-factura-sii';
import {
  consultarEstadoDelDocumento,
  datosDelXmlFirmado,
  ESTADOS_DEL_DOCUMENTO,
  type EstadoDelDocumento,
} from './propio/estado-del-documento-sii';
import {
  ESTADOS_DEL_ENVIO,
  lecturaDelDocumento,
  lecturaDelEnvio,
  significadoDelEstado,
} from './propio/estados-del-sii';

/**
 * EL CANAL PROPIO, ENCHUFADO AL PUERTO.
 *
 * Mismo contrato que el adapter de SimpleAPI, sin intermediario: el documento
 * se timbra y se firma acá (`construirDocumentoFirmado`), el sobre se arma y
 * se firma acá, y viaja directo al SII por el canal que corresponda:
 *
 *   boletas (39/41 y sus NC dentro de EnvioBOLETA) → canal REST de boleta
 *   el resto (EnvioDTE)                            → canal viejo de factura
 *
 * Las piezas de `./propio` ya están verificadas por separado (sobres contra
 * maullin, RCOF contra 615 reportes reales); este adapter solo las llama en el
 * orden correcto y traduce las respuestas del SII al vocabulario del puerto.
 *
 * EL MOMENTO DEL DOCUMENTO ES SU FECHA DE EMISIÓN, no `new Date()`: el XML
 * firmado se persiste una sola vez y un reintento de envío reutiliza ese XML.
 * Si acá entrara el reloj, cada reintento produciría "otro documento con el
 * mismo folio" ante el SII (ver `documento-firmado.ts`).
 *
 * El token del SII se pide en cada operación. Dura horas y se podría cachear,
 * pero un token de más es una llamada barata y un token vencido a mitad de un
 * lote es un lote a medio enviar: la optimización va después de la primera
 * emisión real, no antes.
 */
@Injectable()
export class EmisorPropioDteAdapter implements EmisorDtePort {
  private readonly logger = new Logger(EmisorPropioDteAdapter.name);

  constructor(
    private readonly ambiente: AmbienteDeEmisionPort,
    /** Inyectable para que los specs fijen el reloj del sobre. */
    private readonly ahora: () => Date = () => new Date(),
  ) {}

  async generarDte(dte: DocumentoTributario, caf: Caf, firma: CredencialesFirma): Promise<string> {
    return construirDocumentoFirmado({
      datos: dte.datosOrigen,
      tipoDte: dte.tipoDte,
      folio: dte.folio!.valor,
      cafXml: caf.archivo.contenidoXml,
      credenciales: this.credenciales(firma),
      momento: dte.datosOrigen.fechaEmision,
    });
  }

  async enviarSobre(
    documentos: DocumentoParaSobre[],
    esBoleta: boolean,
    firma: CredencialesFirma,
  ): Promise<{ trackId: TrackId }> {
    if (documentos.length === 0) {
      throw new Error('No se puede enviar un sobre vacío');
    }
    const emisor = documentos[0].dte.datosOrigen.emisor;
    const credenciales = this.credenciales(firma);
    const momento = this.ahora();

    const setDte = construirSetDte({
      rutEmisor: emisor.rut,
      rutEnvia: firma.rutTitular,
      fechaResolucion: emisor.fechaResolucion,
      numeroResolucion: emisor.numeroResolucion,
      documentos: documentos.map((d) => sinDeclaracionXml(d.xmlFirmado)),
      tipoDte: documentos[0].dte.tipoDte.codigo,
      tipos: contarPorTipo(documentos),
      esBoleta,
      id: 'SetDoc',
      momento,
    });
    const firmaDelSobre = firmarElemento(setDte, 'SetDoc', credenciales, ESPACIOS_DE_NOMBRES_DEL_SOBRE);
    const sobre = envolverSetDte(setDte, firmaDelSobre, esBoleta);
    const nombre = nombreDeArchivo(esBoleta, emisor.rut, momento);
    const identidad = { rutEmpresa: emisor.rut, rutFirmante: firma.rutTitular };
    const ambiente = this.ambiente.actual();

    if (esBoleta) {
      const servidor = servidorDelSii(ambiente);
      const token = await obtenerToken(credenciales, servidor);
      const recepcion = await enviarSobreDeBoletas({ nombre, xml: sobre }, identidad, token, servidor);
      if (!recepcion.trackId) {
        // Sin track id no hay a qué volver a preguntarle después: el sobre
        // quedaría emitido y sin veredicto posible. Vale más reintentar.
        throw new EnvioRechazadoPorElSiiException(
          'al mandarlo al SII',
          `no devolvió el número de seguimiento (estado ${recepcion.estado})`,
        );
      }
      return { trackId: TrackId.crear(recepcion.trackId) };
    }

    const servidor = servidorDeFactura(ambiente);
    const token = await obtenerTokenDeFactura(credenciales, servidor);
    const trackId = await subirArchivoAlSii({ nombre, xml: sobre }, identidad, token, servidor);
    return { trackId: TrackId.crear(trackId) };
  }

  async consultarEstadoSobre(sobre: ReferenciaSobre, firma: CredencialesFirma): Promise<EstadoConsultaSobre> {
    const credenciales = this.credenciales(firma);
    const ambiente = this.ambiente.actual();

    try {
      if (sobre.esBoleta) {
        const servidor = servidorDelSii(ambiente);
        const token = await obtenerToken(credenciales, servidor);
        const estado = await consultarEnvioDeBoletas(sobre.rutEmisor, sobre.trackId.valor, token, servidor);
        return mapearEstadoDeBoletas(estado);
      }
      const servidor = servidorDeFactura(ambiente);
      const token = await obtenerTokenDeFactura(credenciales, servidor);
      const estado = await consultarEstadoDelEnvio(sobre.rutEmisor, sobre.trackId.valor, token, servidor);
      return mapearEstadoDeFactura(estado);
    } catch (error) {
      // Igual que el adapter de SimpleAPI: una consulta caída no es un
      // veredicto, es "todavía no se sabe". El cron reconsulta.
      this.logger.error(`Error consultando estado de sobre en el SII: ${error}`);
      return { codigo: 'en_proceso', aceptados: 0, rechazados: 0, reparos: 0, glosa: 'Error al consultar' };
    }
  }

  async consultarEstadoDte(dte: DocumentoTributario, firma: CredencialesFirma): Promise<EstadoConsulta> {
    // Solo se usa para desambiguar sobres con veredicto mixto (caso raro).
    if (!dte.trackId) {
      return { codigo: 'en_proceso', glosa: 'sin número de seguimiento todavía' };
    }
    if (!dte.tipoDte.esBoleta()) {
      // La consulta del envío no dice cuáles documentos entraron: se pregunta
      // por cada uno (QueryEstDte). Antes quedaba "en proceso" para siempre
      // (#43, F4.3 del ciclo fiscal).
      return this.consultarFacturaPorDocumento(dte, firma);
    }
    try {
      const credenciales = this.credenciales(firma);
      const servidor = servidorDelSii(this.ambiente.actual());
      const token = await obtenerToken(credenciales, servidor);
      const estado = await consultarEnvioDeBoletas(
        dte.datosOrigen.emisor.rut,
        dte.trackId.valor,
        token,
        servidor,
      );
      return veredictoDelDocumento(estado, dte.tipoDte.codigo, dte.folio!.valor);
    } catch (error) {
      this.logger.error(`Error consultando estado de DTE en el SII: ${error}`);
      return { codigo: 'en_proceso', glosa: 'Error al consultar' };
    }
  }

  private async consultarFacturaPorDocumento(dte: DocumentoTributario, firma: CredencialesFirma): Promise<EstadoConsulta> {
    const datos = dte.xmlFirmado ? datosDelXmlFirmado(dte.xmlFirmado) : null;
    if (datos === null) {
      return { codigo: 'en_proceso', glosa: 'sin el XML firmado no se puede preguntar por el documento' };
    }
    try {
      const credenciales = this.credenciales(firma);
      const servidor = servidorDeFactura(this.ambiente.actual());
      const token = await obtenerTokenDeFactura(credenciales, servidor);
      const estado = await consultarEstadoDelDocumento(
        {
          ...datos,
          rutEmpresa: dte.datosOrigen.emisor.rut,
          rutConsultante: firma.rutTitular,
          tipoDte: dte.tipoDte.codigo,
          folio: dte.folio!.valor,
        },
        token,
        servidor,
      );
      return veredictoDeLaFactura(estado);
    } catch (error) {
      this.logger.error(`Error consultando estado de la factura en el SII: ${String(error)}`);
      return { codigo: 'en_proceso', glosa: 'Error al consultar' };
    }
  }

  async obtenerPdf(dte: DocumentoTributario, _firma: CredencialesFirma): Promise<Buffer> {
    // El mismo papel de 80 mm del comprobante (con el timbre PDF417 sacado del
    // XML firmado, el nombre del SII y, en la factura, el cliente), armado
    // desde lo que se timbró. No se firma nada acá: el timbre ya viene hecho.
    return generarRepresentacionImpresa(dte, { urlConsulta: enlaceDeConsulta(dte.id.toString()) });
  }

  private credenciales(firma: CredencialesFirma): CredencialesDeFirma {
    return credencialesParaFirmar(firma.pfx, firma.password);
  }
}

/**
 * El `<DTE>` viaja dentro del sobre SIN su declaración `<?xml ...?>`: un XML
 * no admite dos declaraciones y la del sobre es la que manda.
 */
export function sinDeclaracionXml(xml: string): string {
  return xml.replace(/^<\?xml[^?]*\?>\r?\n?/, '');
}

/** Un `<SubTotDTE>` por tipo: el SII contrasta el inventario contra el contenido. */
export function contarPorTipo(documentos: DocumentoParaSobre[]): { tipoDte: number; cantidad: number }[] {
  const conteo = new Map<number, number>();
  for (const d of documentos) {
    conteo.set(d.dte.tipoDte.codigo, (conteo.get(d.dte.tipoDte.codigo) ?? 0) + 1);
  }
  return [...conteo.entries()]
    .sort(([a], [b]) => a - b)
    .map(([tipoDte, cantidad]) => ({ tipoDte, cantidad }));
}

function nombreDeArchivo(esBoleta: boolean, rutEmisor: string, momento: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const marca =
    `${momento.getFullYear()}${p(momento.getMonth() + 1)}${p(momento.getDate())}` +
    `${p(momento.getHours())}${p(momento.getMinutes())}${p(momento.getSeconds())}`;
  return `${esBoleta ? 'EnvioBOLETA' : 'EnvioDTE'}_${rutEmisor.replace(/\./g, '')}_${marca}.xml`;
}

/**
 * Traduce la respuesta del canal de boletas al vocabulario del puerto.
 *
 * EPR significa "procesado", no "aprobado": un envío procesado puede traer
 * boletas rechazadas adentro. Qué le pasó a cada una lo dicen la estadística y
 * el detalle (`detalle_rep_rech`), y de ahí sale `veredictoDe`, para no
 * volver a preguntarle al SII boleta por boleta (F4.10 del 01-12).
 *
 * Los estados que no son EPR se leen con la tabla de `estados-del-sii` (F4.8):
 * RPT (repetido) y VOF no son rechazo, van a revisión.
 */
export function mapearEstadoDeBoletas(estado: EstadoDelEnvioDeBoletas): EstadoConsultaSobre {
  const aceptados = estado.estadistica.reduce((suma, linea) => suma + linea.aceptados, 0);
  const rechazados = estado.estadistica.reduce((suma, linea) => suma + linea.rechazados, 0);
  const reparos = estado.estadistica.reduce((suma, linea) => suma + linea.reparos, 0);
  const lectura = lecturaDelEnvio(estado.estado);
  const explicacion = estado.reparos[0]?.descripcion || (lectura === 'revisar' ? significadoDelEstado(estado.estado) : '');
  const glosa = [estado.estado, explicacion].filter(Boolean).join(': ');
  const base = { aceptados, rechazados, reparos, glosa, estado: estado.estado };

  if (lectura === 'en_proceso' || lectura === 'rechazado' || lectura === 'revisar') {
    // RSC/RCT/RFR/RCH/RCO: el sobre entero no pasó (esquema, carátula, firma).
    return { codigo: lectura, ...base };
  }
  const total = aceptados + rechazados + reparos;
  if (lectura === 'procesado' && rechazados === 0 && reparos === 0 && estado.reparos.length === 0) {
    return { codigo: 'aceptado', ...base };
  }
  if (total > 0 && rechazados === total) {
    return { codigo: 'rechazado', ...base };
  }
  // F4.6: un rechazo que no dice de qué boleta es no deja dar ninguna por
  // aceptada. Se resuelven las que el detalle nombra y el resto va a revisión.
  return {
    codigo: hayRechazosSinBoleta(estado) ? 'revisar' : 'mixto',
    ...base,
    veredictoDe: detalleDeBoletas(estado),
  };
}

/** Lo mismo para el canal viejo de factura (EnvioDTE). */
export function mapearEstadoDeFactura(estado: EstadoDelEnvio): EstadoConsultaSobre {
  const aceptados = estado.aceptados ?? 0;
  const rechazados = estado.rechazados ?? 0;
  const reparos = estado.reparos ?? 0;
  const lectura = lecturaDelEnvio(estado.estado);
  const glosa = ESTADOS_DEL_ENVIO[estado.estado]?.significa ?? estado.glosa ?? significadoDelEstado(estado.estado);
  const base = { aceptados, rechazados, reparos, glosa, estado: estado.estado };

  if (lectura === 'en_proceso' || lectura === 'rechazado' || lectura === 'revisar') {
    return { codigo: lectura, ...base };
  }
  const total = aceptados + rechazados + reparos;
  if (lectura === 'procesado' && rechazados === 0 && reparos === 0) {
    return { codigo: 'aceptado', ...base };
  }
  if (total > 0 && rechazados === total) {
    return { codigo: 'rechazado', ...base };
  }
  // RPR (aceptado con reparos) o EPR con mezcla: no es `aceptado` porque
  // alguien tiene que mirar los reparos, y no es `en_proceso` porque el SII ya
  // contestó. Se resuelve por tipo de documento (F4.2): cada tipo trae su
  // renglón, y un tipo parejo dice qué le pasó a cada documento de ese tipo.
  return { codigo: 'mixto', ...base, veredictoDe: porTipoDeDocumento(estado.porTipo) };
}

/** Lo tiene el SII: entró, aunque después una nota lo haya modificado o anulado. */
const LO_TIENE_EL_SII = ['DOK', 'TMD', 'TMC', 'MMD', 'MMC', 'AND', 'ANC', 'FAN'];

/**
 * El veredicto de UNA factura según QueryEstDte. Solo se pregunta cuando el
 * envío ya terminó (EPR o RPR), así que "no recibido" (FAU) quiere decir que
 * el SII lo rechazó. Lo que no se entiende (EMP, un error, un token vencido)
 * queda en proceso y se vuelve a preguntar.
 */
export function veredictoDeLaFactura(estado: EstadoDelDocumento): EstadoConsulta {
  const glosa =
    ESTADOS_DEL_DOCUMENTO[estado.estado] ??
    [estado.estado, estado.glosa, estado.glosaDeError].filter(Boolean).join(': ');
  if (LO_TIENE_EL_SII.includes(estado.estado)) {
    return { codigo: 'aceptado', glosa, estado: estado.estado };
  }
  if (estado.estado === 'DNK') {
    // Lo tiene, pero con otros datos: entró, y alguien lo tiene que mirar.
    return { codigo: 'aceptado_con_reparos', glosa, estado: estado.estado };
  }
  if (estado.estado === 'FAU' || estado.estado === 'FNA') {
    return { codigo: 'rechazado', glosa, estado: estado.estado };
  }
  return { codigo: 'en_proceso', glosa, estado: estado.estado };
}

/**
 * El veredicto de UN documento, leído del detalle del sobre: el canal de
 * boletas trae los reparos y rechazos con tipo y folio, así que no hace falta
 * otra consulta al SII para bajar al documento. Si el detalle no deja saberlo
 * (F4.6), queda en proceso: nunca aceptado por descarte.
 */
export function veredictoDelDocumento(
  estado: EstadoDelEnvioDeBoletas,
  tipoDte: number,
  folio: number,
): EstadoConsulta {
  const lectura = lecturaDelEnvio(estado.estado);
  if (lectura === 'en_proceso' || lectura === 'revisar') {
    return { codigo: 'en_proceso', glosa: estado.estado };
  }
  if (lectura === 'rechazado') {
    return { codigo: 'rechazado', glosa: estado.estado, estado: estado.estado };
  }
  return (
    detalleDeBoletas(estado)(tipoDte, folio) ?? {
      codigo: 'en_proceso',
      glosa: `${estado.estado}: el SII rechazó boletas sin decir cuáles; hay que revisar el envío en el SII`,
    }
  );
}

/**
 * Hay rechazos que no se pueden atribuir a una boleta: un rechazo en el
 * detalle sin tipo o sin folio (los de esquema o firma vienen así), o la
 * estadística cuenta más rechazos que los que el detalle nombra.
 */
function hayRechazosSinBoleta(estado: EstadoDelEnvioDeBoletas): boolean {
  const rechazadosEnEstadistica = estado.estadistica.reduce((suma, linea) => suma + linea.rechazados, 0);
  const conBoleta = estado.reparos.filter((r) => r.tipo !== null && r.folio !== null);
  const sinBoleta = estado.reparos.filter((r) => r.tipo === null || r.folio === null);
  const rechazadosNombrados = conBoleta.filter((r) => lecturaDelDocumento(r.estado) === 'rechazado').length;
  const sinBoletaQueNoEntro = sinBoleta.some((r) => {
    const lectura = lecturaDelDocumento(r.estado);
    return lectura === 'rechazado' || lectura === 'revisar';
  });
  return sinBoletaQueNoEntro || rechazadosEnEstadistica > rechazadosNombrados;
}

/**
 * Qué le pasó a cada boleta de un envío ya procesado, según la misma
 * respuesta. La nombrada en el detalle, lo que diga su estado; la que no
 * aparece, aceptada, salvo que haya rechazos sin boleta (`null`, a revisión).
 * Si la estadística cuenta reparos que el detalle no nombra, las no nombradas
 * quedan "con reparos" y no aceptadas a secas (F4.10): entraron igual, pero
 * alguien tiene que mirar.
 */
function detalleDeBoletas(estado: EstadoDelEnvioDeBoletas): (tipoDte: number, folio: number) => EstadoConsulta | null {
  const sinAtribuir = hayRechazosSinBoleta(estado);
  const reparosEnEstadistica = estado.estadistica.reduce((suma, linea) => suma + linea.reparos, 0);
  const reparosNombrados = estado.reparos.filter(
    (r) => r.tipo !== null && r.folio !== null && lecturaDelDocumento(r.estado) === 'aceptado_con_reparos',
  ).length;
  const quedanReparosSinNombre = estado.estado === 'RPR' || reparosEnEstadistica > reparosNombrados;

  return (tipoDte, folio) => {
    const propio = estado.reparos.find((r) => r.tipo === tipoDte && r.folio === folio);
    if (propio) {
      const lectura = lecturaDelDocumento(propio.estado);
      return lectura === 'revisar'
        ? null
        : { codigo: lectura, glosa: propio.descripcion || propio.estado, estado: propio.estado };
    }
    if (sinAtribuir) return null;
    return quedanReparosSinNombre
      ? { codigo: 'aceptado_con_reparos', glosa: `${estado.estado}: el SII informó reparos sin decir de qué boleta`, estado: estado.estado }
      : { codigo: 'aceptado', glosa: estado.estado, estado: estado.estado };
  };
}

/**
 * Qué le pasó a cada documento de una factura, según el renglón de su tipo
 * (F4.2). El canal viejo no nombra documentos, así que solo se sabe cuando el
 * tipo es parejo: todos entraron (con o sin reparos) o todos se rechazaron.
 * Un tipo con aceptados y rechazados a la vez, o sin renglón, da `null`: ese
 * documento va a revisión, no a aceptado.
 */
function porTipoDeDocumento(porTipo: EstadoDelEnvio['porTipo']): (tipoDte: number, folio: number) => EstadoConsulta | null {
  return (tipoDte) => {
    const linea = porTipo.find((l) => l.tipo === tipoDte);
    if (!linea || linea.aceptados + linea.rechazados + linea.reparos === 0) return null;
    if (linea.rechazados === 0) {
      return linea.reparos > 0
        ? { codigo: 'aceptado_con_reparos', glosa: `el SII aceptó con reparos los documentos tipo ${tipoDte} del envío` }
        : { codigo: 'aceptado', glosa: `el SII aceptó los documentos tipo ${tipoDte} del envío` };
    }
    if (linea.aceptados === 0 && linea.reparos === 0) {
      return { codigo: 'rechazado', glosa: `el SII rechazó los documentos tipo ${tipoDte} del envío` };
    }
    return null;
  };
}
