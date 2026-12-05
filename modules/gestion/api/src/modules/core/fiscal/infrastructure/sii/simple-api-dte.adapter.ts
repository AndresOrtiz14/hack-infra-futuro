import { Injectable, Logger } from '@nestjs/common';
import {
  EmisorDtePort,
  EstadoConsulta,
  EstadoConsultaSobre,
  DocumentoParaSobre,
  ReferenciaSobre,
} from '../../domain/ports/emisor-dte.port';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import { CredencialesFirma } from '../../domain/ports/almacen-firma.port';
import { Caf } from '../../domain/entities/caf.entity';
import { SimpleApiConfig } from './simple-api.config';
import { mapearPayloadGenerarDte } from './simple-api-payload.mapper';
import { EnvioRechazadoPorElSiiException } from '../../fiscal.exceptions';
import { motivoDelSii } from './motivo-del-sii';
import { diaChileno } from '../../../../../shared/domain/dia-chileno';

/**
 * Adapter real de `EmisorDtePort` contra SimpleAPI (Track G2: opera por
 * SOBRE). El flujo completo de un lote es:
 *
 *   N × `dte/generar` (una por documento, ineludible en SimpleAPI)
 *   1 × `envio/generar` (el sobre con los N XML)
 *   1 × `envio/enviar`  (al SII; devuelve el TrackId del sobre)
 *   ~1 × `consulta/envio` por sobre (veredicto de los N de una vez)
 *
 * frente a ~4 llamadas POR DOCUMENTO del flujo uno-a-uno anterior.
 */
@Injectable()
export class SimpleApiDteAdapter implements EmisorDtePort {
  private readonly logger = new Logger(SimpleApiDteAdapter.name);

  constructor(private readonly config: SimpleApiConfig) {}

  async generarDte(dte: DocumentoTributario, caf: Caf, firma: CredencialesFirma): Promise<string> {
    const payloadGenerar = mapearPayloadGenerarDte(dte.datosOrigen, dte.tipoDte, dte.folio!, firma);

    const formGenerar = new FormData();
    formGenerar.append('input', JSON.stringify(payloadGenerar));
    formGenerar.append('files', new Blob([firma.pfx]), 'certificado.pfx');
    formGenerar.append('files2', new Blob([caf.archivo.contenidoXml]), 'caf.xml');

    const resGenerar = await fetch(`${this.config.apiUrl}/dte/generar`, {
      method: 'POST',
      headers: { 'Authorization': this.config.apiKey },
      body: formGenerar,
      signal: AbortSignal.timeout(30_000),
    });

    if (!resGenerar.ok) {
      const errorText = await resGenerar.text();
      this.logger.error(`Error dte/generar (${resGenerar.status}): ${errorText}`);
      throw new EnvioRechazadoPorElSiiException('al timbrar el documento', motivoDelSii(errorText));
    }

    // El endpoint devuelve directamente el string XML firmado
    return resGenerar.text();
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

    // 1. Generar Sobre (EnvioBOLETA/EnvioDTE) con TODOS los XML del lote.
    //    Convención multipart de SimpleAPI: `files` = certificado, y cada DTE
    //    en un campo sucesivo (`files2`, `files3`, …) — mismo esquema que el
    //    caso de un archivo. Confirmar contra documentacion.simpleapi.cl en
    //    el ambiente de certificación antes de producción.
    const payloadSobre = {
      Certificado: {
        Rut: firma.rutTitular,
        Password: firma.password,
      },
      Caratula: {
        RutEmisor: emisor.rut,
        RutReceptor: '60803000-K', // SII
        FechaResolucion: emisor.fechaResolucion,
        NumeroResolucion: emisor.numeroResolucion,
      },
    };

    const formSobre = new FormData();
    formSobre.append('input', JSON.stringify(payloadSobre));
    formSobre.append('files', new Blob([firma.pfx]), 'certificado.pfx');
    documentos.forEach((documento, indice) => {
      formSobre.append(`files${indice + 2}`, new Blob([documento.xmlFirmado]), `dte-${indice + 1}.xml`);
    });

    const resSobre = await fetch(`${this.config.apiUrl}/envio/generar`, {
      method: 'POST',
      headers: { 'Authorization': this.config.apiKey },
      body: formSobre,
      signal: AbortSignal.timeout(60_000),
    });

    if (!resSobre.ok) {
      const errorText = await resSobre.text();
      this.logger.error(`Error envio/generar (${resSobre.status}): ${errorText}`);
      throw new EnvioRechazadoPorElSiiException('al armar el sobre', motivoDelSii(errorText));
    }

    const xmlSobre = await resSobre.text();

    // 2. Enviar Sobre al SII
    const payloadEnviar = {
      Certificado: {
        Rut: firma.rutTitular,
        Password: firma.password,
      },
      Ambiente: this.config.ambiente,
      Tipo: esBoleta ? 2 : 1,
    };

    const formEnviar = new FormData();
    formEnviar.append('input', JSON.stringify(payloadEnviar));
    formEnviar.append('files', new Blob([firma.pfx]), 'certificado.pfx');
    formEnviar.append('files2', new Blob([xmlSobre]), 'sobre.xml');

    const resEnviar = await fetch(`${this.config.apiUrl}/envio/enviar`, {
      method: 'POST',
      headers: { 'Authorization': this.config.apiKey },
      body: formEnviar,
      signal: AbortSignal.timeout(60_000),
    });

    if (!resEnviar.ok) {
      const errorText = await resEnviar.text();
      this.logger.error(`Error envio/enviar (${resEnviar.status}): ${errorText}`);
      throw new EnvioRechazadoPorElSiiException('al mandarlo al SII', motivoDelSii(errorText));
    }

    const dataEnviar = await resEnviar.json() as any;

    if (dataEnviar.ok === false) {
      throw new EnvioRechazadoPorElSiiException('al mandarlo al SII', motivoDelSii(JSON.stringify(dataEnviar)));
    }

    // Sin track id no hay a qué volver a preguntarle después, así que el sobre
    // quedaría emitido y sin forma de saber su veredicto. Vale más reintentar.
    if (!dataEnviar.trackId) {
      throw new EnvioRechazadoPorElSiiException(
        'al mandarlo al SII',
        'no devolvió el número de seguimiento del envío',
      );
    }

    return { trackId: TrackId.crear(dataEnviar.trackId.toString()) };
  }

  async consultarEstadoSobre(sobre: ReferenciaSobre, firma: CredencialesFirma): Promise<EstadoConsultaSobre> {
    const payload = {
      Certificado: {
        Rut: firma.rutTitular,
        Password: firma.password,
      },
      RutEmpresa: sobre.rutEmisor,
      TrackId: sobre.trackId.valor,
      Ambiente: this.config.ambiente,
      ServidorBoletaREST: sobre.esBoleta,
    };

    const formConsulta = new FormData();
    formConsulta.append('input', JSON.stringify(payload));
    formConsulta.append('files', new Blob([firma.pfx]), 'certificado.pfx');

    const enProceso = (glosa: string): EstadoConsultaSobre => ({
      codigo: 'en_proceso',
      aceptados: 0,
      rechazados: 0,
      reparos: 0,
      glosa,
    });

    try {
      const resConsulta = await fetch(`${this.config.apiUrl}/consulta/envio`, {
        method: 'POST',
        headers: { 'Authorization': this.config.apiKey },
        body: formConsulta,
        signal: AbortSignal.timeout(30_000),
      });

      if (!resConsulta.ok) {
        const errorText = await resConsulta.text();
        this.logger.error(`Error consulta/envio (${resConsulta.status}): ${errorText}`);
        return enProceso(`Error HTTP ${resConsulta.status}: ${errorText}`);
      }

      const data = await resConsulta.json() as any;

      const aceptados = data?.estados?.[0]?.cantidadAceptados || 0;
      const rechazados = data?.estados?.[0]?.cantidadRechazados || 0;
      const reparos = data?.estados?.[0]?.cantidadReparos || 0;
      const estado = data?.estado || '';
      const total = aceptados + rechazados + reparos;

      let codigo: EstadoConsultaSobre['codigo'] = 'en_proceso';
      if (total > 0) {
        if (rechazados === total) {
          codigo = 'rechazado';
        } else if (rechazados === 0 && reparos === 0 && (estado === 'EPR' || estado === 'SOK')) {
          codigo = 'aceptado';
        } else if (rechazados > 0 || reparos > 0) {
          codigo = 'mixto';
        }
        // aceptados totales pero con estado intermedio → en_proceso (se reconsulta)
      }

      return {
        codigo,
        aceptados,
        rechazados,
        reparos,
        glosa: data?.glosa || estado,
        estado,
      };
    } catch (error) {
      this.logger.error(`Error consultando estado de sobre en SimpleAPI: ${error}`);
      return enProceso('Error al consultar');
    }
  }

  async consultarEstadoDte(dte: DocumentoTributario, firma: CredencialesFirma): Promise<EstadoConsulta> {
    // Consulta de estado de UN documento (la que el SII expone como "consulta
    // de estado de DTE" / "consulta de boleta"). Solo se usa para desambiguar
    // sobres con veredicto mixto. Confirmar nombre de endpoint y campos contra
    // documentacion.simpleapi.cl en certificación antes de producción.
    const payload = {
      Certificado: {
        Rut: firma.rutTitular,
        Password: firma.password,
      },
      RutEmpresa: dte.datosOrigen.emisor.rut,
      RutReceptor: dte.datosOrigen.receptor.rut,
      TipoDte: dte.tipoDte.codigo,
      Folio: dte.folio!.valor,
      FechaEmision: diaChileno(dte.datosOrigen.fechaEmision),
      MontoTotal: Math.round(dte.datosOrigen.totales.total),
      Ambiente: this.config.ambiente,
      ServidorBoletaREST: dte.tipoDte.esBoleta(),
    };

    const formConsulta = new FormData();
    formConsulta.append('input', JSON.stringify(payload));
    formConsulta.append('files', new Blob([firma.pfx]), 'certificado.pfx');

    try {
      const resConsulta = await fetch(`${this.config.apiUrl}/consulta/dte`, {
        method: 'POST',
        headers: { 'Authorization': this.config.apiKey },
        body: formConsulta,
        signal: AbortSignal.timeout(30_000),
      });

      if (!resConsulta.ok) {
        const errorText = await resConsulta.text();
        this.logger.error(`Error consulta/dte (${resConsulta.status}): ${errorText}`);
        return { codigo: 'en_proceso', glosa: `Error HTTP ${resConsulta.status}: ${errorText}` };
      }

      const data = await resConsulta.json() as any;
      const estado: string = data?.estado || '';

      // Códigos estándar del SII para consulta de documento: DOK = recibido y
      // datos coinciden; RLV = reparo leve; DNK/FAU/FNA/EMP/RCH = el
      // documento NO está válido en el SII.
      let codigo: EstadoConsulta['codigo'] = 'en_proceso';
      if (estado === 'DOK' || estado === 'EPR' || estado === 'SOK') {
        codigo = 'aceptado';
      } else if (estado === 'RLV') {
        codigo = 'aceptado_con_reparos';
      } else if (['RCH', 'DNK', 'FAU', 'FNA', 'EMP'].includes(estado)) {
        codigo = 'rechazado';
      }

      return { codigo, glosa: data?.glosa || estado, estado };
    } catch (error) {
      this.logger.error(`Error consultando estado de DTE en SimpleAPI: ${error}`);
      return { codigo: 'en_proceso', glosa: 'Error al consultar' };
    }
  }

  async obtenerPdf(dte: DocumentoTributario, firma: CredencialesFirma): Promise<Buffer> {
    if (!dte.xmlFirmado) {
      throw new Error('No se puede generar PDF sin el XML firmado');
    }

    const payload = {
      NumeroResolucion: dte.datosOrigen.emisor.numeroResolucion,
      FechaResolucion: dte.datosOrigen.emisor.fechaResolucion,
    };

    const form = new FormData();
    form.append('input', JSON.stringify(payload));
    form.append('fileEnvio', new Blob([dte.xmlFirmado]), 'dte.xml');

    const res = await fetch(`${this.config.apiUrl}/impresion/pdf/carta/v2`, {
      method: 'POST',
      headers: { 'Authorization': this.config.apiKey },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });

    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`Error en impresion/pdf: ${res.status} - ${errorText}`);
    }

    const arrayBuffer = await res.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }
}
