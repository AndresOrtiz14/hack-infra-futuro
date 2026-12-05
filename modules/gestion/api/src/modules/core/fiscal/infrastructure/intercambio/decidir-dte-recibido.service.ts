import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CasillaDeIntercambioPort } from '../../domain/ports/casilla-de-intercambio.port';
import { DteRecibidoRepository } from '../../domain/repositories/dte-recibido.repository';
import { DecisionComercial, DteRecibido } from '../../domain/entities/dte-recibido.entity';
import { AlmacenFirmaPort } from '../../domain/ports/almacen-firma.port';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import {
  CertificadoDelNegocioNoDisponibleException,
  DteRecibidoNoEncontradoException,
  DteRecibidoNoSePuedeDecidirException,
} from '../../fiscal.exceptions';
import { credencialesParaFirmar } from '../sii/propio/credenciales-del-certificado';
import { leerEnvioDte } from '../sii/propio/envio-dte.lector';
import {
  APROBACION_COMERCIAL,
  construirRespuestaComercial,
  envolverRespuesta,
  ESPACIOS_DE_NOMBRES_DE_LA_RESPUESTA,
  GLOSA_DE_APROBACION_COMERCIAL,
} from '../sii/propio/respuesta-dte-xml.builder';
import { firmarElementoEnvuelto } from '../sii/propio/xmldsig.firmador';

/** Lo que el administrador decidió de una factura que le llegó. */
export type DecisionSobreElRecibido = { decision: 'aceptado' } | { decision: 'reclamado'; motivo: string };

/**
 * ACEPTAR O RECLAMAR UNA FACTURA QUE LLEGÓ (F5.6 del ciclo fiscal, F4 del 12-11).
 *
 * Antes el intercambio firmaba solo un "ACEPTADO" a toda factura que llegaba
 * por correo. Ahora acusa recibo y deja la decisión comercial pendiente; esto
 * es lo que hace el administrador con ella: firma la respuesta comercial
 * (`ResultadoDTE`, con el mismo código del acuse) y se la manda al emisor.
 *
 * EL ORDEN: primero se anota la decisión con un UPDATE condicionado (dos
 * administradores a la vez no mandan dos respuestas distintas), después se
 * firma y se manda, y si mandar falla, la decisión se deshace y queda
 * pendiente otra vez. Lo firmado sale con el certificado del negocio.
 *
 * OJO, LO LEGAL: pasados 8 días corridos sin reclamo la factura se da por
 * aceptada sola (Ley 19.983), y el reclamo que vale ante el SII se hace en su
 * Registro de Compras y Ventas. Esta respuesta es la del intercambio entre
 * contribuyentes, la misma que pide la certificación.
 */
@Injectable()
export class DecidirDteRecibidoService {
  constructor(
    private readonly casilla: CasillaDeIntercambioPort,
    private readonly recibidos: DteRecibidoRepository,
    private readonly almacenFirma: AlmacenFirmaPort,
    private readonly datosEmisor: DatosEmisorPort,
    private readonly certificados: CertificadoRepository,
  ) {}

  async ejecutar(id: string, decision: DecisionSobreElRecibido, ahora: Date = new Date()): Promise<DteRecibido> {
    const recibido = await this.recibidos.buscarPorId(UniqueEntityId.desde(id));
    if (recibido === null) {
      throw new DteRecibidoNoEncontradoException(id);
    }
    if (!recibido.sePuedeDecidir()) {
      throw new DteRecibidoNoSePuedeDecidirException(recibido.decisionComercial);
    }
    if (!(process.env.INTERCAMBIO_RESPONDER_A ?? recibido.correoRemitente)) {
      throw new DteRecibidoNoSePuedeDecidirException('sin-correo');
    }
    const certificado = await this.certificados.vigente(ahora);
    if (!certificado) {
      throw new CertificadoDelNegocioNoDisponibleException();
    }

    const motivo = decision.decision === 'reclamado' ? decision.motivo : null;
    if (!(await this.recibidos.tomarDecision(recibido.id, decision.decision, motivo, ahora))) {
      throw new DteRecibidoNoSePuedeDecidirException('otro');
    }
    try {
      const firma = await this.almacenFirma.obtenerCredenciales(certificado);
      const credenciales = credencialesParaFirmar(firma.pfx, firma.password);
      const emisor = await this.datosEmisor.obtenerEmisor();
      await this.casilla.responder(this.respuesta(recibido, decision.decision, motivo, emisor.rut, credenciales, ahora));
    } catch (error) {
      await this.recibidos.deshacerDecision(recibido.id);
      throw error;
    }
    return (await this.recibidos.buscarPorId(recibido.id)) ?? recibido;
  }

  private respuesta(
    recibido: DteRecibido,
    decision: DecisionComercial,
    motivo: string | null,
    rutPropio: string,
    credenciales: { llavePrivadaPem: string; certificadoPem: string },
    ahora: Date,
  ) {
    // El documento tal como vino en el archivo: de ahí salen la fecha y los
    // RUT exactos que la respuesta tiene que repetir.
    const envio = leerEnvioDte(recibido.xml);
    const documento = envio.documentos.find((d) => d.tipoDte === recibido.tipoDte && d.folio === recibido.folio);
    if (!documento) {
      throw new DteRecibidoNoSePuedeDecidirException('ilegible');
    }
    const codigoEnvio = recibido.codigoEnvio ?? Math.floor(recibido.recibidoEn.getTime() / 1000);
    const estado = decision === 'aceptado' ? APROBACION_COMERCIAL.ACEPTADO : APROBACION_COMERCIAL.RECHAZADO;
    const glosa =
      decision === 'aceptado'
        ? GLOSA_DE_APROBACION_COMERCIAL[estado]
        : `${GLOSA_DE_APROBACION_COMERCIAL[estado]}: ${motivo ?? ''}`.slice(0, 256);
    const idRespuesta = `RESP_${codigoEnvio}_${recibido.tipoDte}_${recibido.folio}`;
    const resultado = construirRespuestaComercial({
      caratula: {
        rutResponde: rutPropio,
        rutRecibe: recibido.rutEmisor,
        idRespuesta: Math.floor(ahora.getTime() / 1000),
        contacto: { correo: process.env.INTERCAMBIO_CORREO },
      },
      id: idRespuesta,
      momento: ahora,
      documentos: [{ ...documento, codigoEnvio, estado, glosa }],
    });
    return {
      para: process.env.INTERCAMBIO_RESPONDER_A ?? recibido.correoRemitente ?? '',
      asunto: `Respuesta comercial a ${recibido.nombreArchivo}`,
      cuerpo: [
        `Respuesta comercial al documento tipo ${recibido.tipoDte}, folio ${recibido.folio}: ${glosa}.`,
        '',
        'Este correo lo genera HiGestio por decisión del receptor del documento. El archivo',
        'adjunto es la respuesta en el formato que define el SII.',
      ].join('\n'),
      adjuntos: [
        {
          nombre: `respuesta-${codigoEnvio}-${recibido.folio}.xml`,
          contenido: envolverRespuesta(
            resultado,
            firmarElementoEnvuelto(resultado, idRespuesta, credenciales, ESPACIOS_DE_NOMBRES_DE_LA_RESPUESTA),
          ),
        },
      ],
    };
  }
}
