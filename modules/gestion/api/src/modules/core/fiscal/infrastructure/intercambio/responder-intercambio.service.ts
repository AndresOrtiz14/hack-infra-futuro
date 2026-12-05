import { Injectable, Logger } from '@nestjs/common';
import { CasillaDeIntercambioPort, CorreoConDocumentos } from '../../domain/ports/casilla-de-intercambio.port';
import { DteRecibidoRepository } from '../../domain/repositories/dte-recibido.repository';
import { DteRecibido } from '../../domain/entities/dte-recibido.entity';
import { AlmacenFirmaPort } from '../../domain/ports/almacen-firma.port';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { CertificadoDelNegocioNoDisponibleException } from '../../fiscal.exceptions';
import { credencialesParaFirmar } from '../sii/propio/credenciales-del-certificado';
import { EnvioIlegibleError, leerEnvioDte } from '../sii/propio/envio-dte.lector';
import { dictaminarEnvio } from '../sii/propio/dictamen-del-intercambio';
import {
  construirAcuseDelEnvio,
  envolverRespuesta,
  ESPACIOS_DE_NOMBRES_DE_LA_RESPUESTA,
  RECEPCION_DEL_ENVIO,
} from '../sii/propio/respuesta-dte-xml.builder';
import { firmarElementoEnvuelto } from '../sii/propio/xmldsig.firmador';

export interface ResumenDelIntercambio {
  correosLeidos: number;
  documentosNuevos: number;
  documentosRepetidos: number;
  enviosRechazados: number;
  /**
   * Correos dirigidos a otro RUT (F5.6). La casilla es una para toda la
   * plataforma: esos no se contestan ni se marcan, son de otro negocio.
   */
  correosDeOtroRut: number;
  problemas: string[];
}

/**
 * CONTESTAR LO QUE LLEGÓ A LA CASILLA DE INTERCAMBIO.
 *
 * Un emisor le manda al comerciante una factura por correo y queda esperando
 * dos respuestas: que el archivo llegó entero, y que está de acuerdo con lo que
 * dice. La segunda tiene plazo legal, así que no contestar también es una
 * respuesta, solo que la peor.
 *
 * SOLO SE ACUSA RECIBO; ACEPTAR O RECLAMAR LO DECIDE UN ADMINISTRADOR (F5.6 del
 * ciclo fiscal, F4 del 12-11). Antes se firmaba un "ACEPTADO" a toda factura
 * que llegaba bien. Aceptar o reclamar el contenido es una decisión comercial
 * del comerciante (la mercadería no llegó, el precio no es el pactado) y no algo
 * que el sistema pueda deducir solo: queda pendiente hasta que la tome alguien
 * (`DecidirDteRecibidoService`). Lo que sí decide solo es lo técnico: si el
 * archivo vino a nombre de otro, si ya había llegado, si no se puede leer.
 *
 * SOLO LO SUYO (F5.6). La casilla es una para toda la plataforma: un negocio
 * contesta solo los envíos dirigidos a su RUT. El correo de otro RUT no se
 * contesta ni se marca atendido, para que lo atienda su dueño.
 *
 * LO QUE NO COMPRUEBA, Y HAY QUE SABERLO: no valida contra el esquema del SII
 * ni verifica la firma del emisor. El validador de esquema necesita `xmllint` y
 * vive en los scripts; verificar una firma ajena necesita una canonicalización
 * completa, y la de este repo está acotada a lo que generamos nosotros. Lo que
 * sí se comprueba es que el envío se pueda LEER, que es lo que separa un
 * archivo roto de uno bueno.
 *
 * EL ORDEN IMPORTA: primero se guarda, después se contesta, y al final se marca
 * el correo. Si el proceso muere en el medio, el correo se vuelve a procesar y
 * el documento ya guardado se detecta como repetido. Contestar dos veces es
 * ruido; perder un documento es un problema del comerciante con su proveedor.
 */
@Injectable()
export class ResponderIntercambioService {
  private readonly logger = new Logger(ResponderIntercambioService.name);

  constructor(
    private readonly casilla: CasillaDeIntercambioPort,
    private readonly recibidos: DteRecibidoRepository,
    private readonly almacenFirma: AlmacenFirmaPort,
    private readonly datosEmisor: DatosEmisorPort,
    private readonly certificados: CertificadoRepository,
  ) {}

  async ejecutar(ahora: Date = new Date()): Promise<ResumenDelIntercambio> {
    const resumen: ResumenDelIntercambio = {
      correosLeidos: 0,
      documentosNuevos: 0,
      documentosRepetidos: 0,
      enviosRechazados: 0,
      correosDeOtroRut: 0,
      problemas: [],
    };

    const correos = await this.casilla.documentosSinLeer();
    if (correos.length === 0) return resumen;

    const certificado = await this.certificados.vigente(ahora);
    if (!certificado) {
      // Sin certificado no se puede firmar una respuesta, y una respuesta sin
      // firma no vale. Mejor no tocar la casilla: los correos quedan sin leer y
      // se contestan cuando el negocio suba un certificado.
      throw new CertificadoDelNegocioNoDisponibleException();
    }
    const firma = await this.almacenFirma.obtenerCredenciales(certificado);
    const credenciales = credencialesParaFirmar(firma.pfx, firma.password);
    const emisor = await this.datosEmisor.obtenerEmisor();

    for (const correo of correos) {
      try {
        const todoEsNuestro = await this.atender(correo, emisor.rut, credenciales, ahora, resumen);
        if (!todoEsNuestro) {
          // Trae un envío para otro RUT: se deja sin marcar para que lo
          // atienda ese negocio. Lo nuestro, si traía, ya se contestó.
          resumen.correosDeOtroRut += 1;
          continue;
        }
        await this.casilla.marcarAtendido(correo.id);
        resumen.correosLeidos += 1;
      } catch (error) {
        // Un correo que falla no puede frenar a los demás: el de más abajo
        // puede ser el que tiene plazo.
        const motivo = error instanceof Error ? error.message : String(error);
        this.logger.error(`No se pudo atender el correo de ${correo.remitente}: ${motivo}`);
        resumen.problemas.push(`${correo.remitente}: ${motivo}`);
      }
    }

    return resumen;
  }

  /** Contesta los envíos del correo dirigidos a este negocio; `false` si traía alguno para otro RUT. */
  private async atender(
    correo: CorreoConDocumentos,
    rutPropio: string,
    credenciales: { llavePrivadaPem: string; certificadoPem: string },
    ahora: Date,
    resumen: ResumenDelIntercambio,
  ): Promise<boolean> {
    let todoEsNuestro = true;
    for (const adjunto of correo.adjuntos) {
      const envio = this.leer(adjunto.contenido);
      if (envio === null) {
        resumen.problemas.push(`${adjunto.nombre}: no se pudo leer como envío de DTE`);
        continue;
      }
      if (!dirigidoA(envio, rutPropio)) {
        todoEsNuestro = false;
        continue;
      }

      const yaEstaban = await this.recibidos.yaRecibidos(
        envio.documentos.map((d) => ({ tipoDte: d.tipoDte, folio: d.folio, rutEmisor: d.rutEmisor })),
      );

      const dictamen = dictaminarEnvio(envio, {
        rutPropio,
        esquemaValido: true,
        firmaValida: true,
        yaRecibido: false,
        documentosYaRecibidos: yaEstaban,
      });

      // El código del envío es nuestro y es el hilo entre las dos respuestas:
      // el acuse lo inventa y la aceptación lo repite.
      const codigoEnvio = Math.floor(ahora.getTime() / 1000);
      const marca = `${codigoEnvio}`;

      if (dictamen.estadoDelEnvio === RECEPCION_DEL_ENVIO.CONFORME) {
        for (const documento of dictamen.documentos) {
          const esNuevo = await this.recibidos.guardarSiEsNuevo(
            DteRecibido.crear({
              tipoDte: documento.tipoDte,
              folio: documento.folio,
              rutEmisor: documento.rutEmisor,
              razonSocialEmisor: null,
              rutReceptor: documento.rutReceptor,
              montoTotal: documento.montoTotal,
              fechaEmision: enFecha(documento.fechaEmision),
              envioId: envio.setDteId,
              nombreArchivo: adjunto.nombre,
              xml: adjunto.contenido,
              estadoRecepcion: documento.estado,
              recibidoEn: ahora,
              correoRemitente: correo.remitente,
              codigoEnvio,
            }),
          );
          if (esNuevo) resumen.documentosNuevos += 1;
          else resumen.documentosRepetidos += 1;
        }
      } else {
        resumen.enviosRechazados += 1;
      }

      const caratula = {
        rutResponde: rutPropio,
        rutRecibe: envio.rutEmisor ?? envio.documentos[0]?.rutEmisor ?? rutPropio,
        idRespuesta: codigoEnvio,
        contacto: { correo: process.env.INTERCAMBIO_CORREO },
      };

      const adjuntos = [];

      const idAcuse = `ACUSE_${marca}`;
      const acuse = construirAcuseDelEnvio({
        caratula,
        id: idAcuse,
        momento: ahora,
        envios: [
          {
            nombreArchivo: adjunto.nombre,
            fechaRecepcion: ahora,
            codigoEnvio,
            envioDteId: envio.setDteId,
            digest: envio.digest,
            rutEmisor: caratula.rutRecibe,
            rutReceptor: rutPropio,
            estado: dictamen.estadoDelEnvio,
            documentos: dictamen.documentos,
          },
        ],
      });
      adjuntos.push({
        nombre: `acuse-${marca}.xml`,
        contenido: envolverRespuesta(
          acuse,
          firmarElementoEnvuelto(acuse, idAcuse, credenciales, ESPACIOS_DE_NOMBRES_DE_LA_RESPUESTA),
        ),
      });

      // La aceptación o el reclamo comercial NO van acá: los decide un
      // administrador (F5.6). Aquí solo se acusa recibo del envío.

      await this.casilla.responder({
        // Se le contesta a quien lo mandó. En certificación el SII pide que las
        // respuestas vayan a su propia casilla, y para eso está el sobrescrito.
        para: process.env.INTERCAMBIO_RESPONDER_A ?? correo.remitente,
        asunto: `Respuesta a ${adjunto.nombre}`,
        cuerpo: [
          `Acuse de recibo del envío ${envio.setDteId}.`,
          '',
          'Este correo lo genera HiGestio automáticamente al recibir documentos',
          'tributarios electrónicos. Los archivos adjuntos son la respuesta en el',
          'formato que define el SII.',
        ].join('\n'),
        adjuntos,
      });
    }
    return todoEsNuestro;
  }

  /** El envío que no se puede leer no se contesta: no hay de qué acusar recibo. */
  private leer(xml: string): ReturnType<typeof leerEnvioDte> | null {
    try {
      return leerEnvioDte(xml);
    } catch (error) {
      if (error instanceof EnvioIlegibleError) return null;
      throw error;
    }
  }
}

/**
 * ¿El envío viene a nombre de este negocio? Lo dice la carátula y, si no trae
 * receptor, el primer documento: lo mismo que mira el dictamen. Sin receptor
 * por ningún lado no se puede saber de quién es, y no se toma como propio.
 */
function dirigidoA(envio: { rutReceptor?: string; documentos: { rutReceptor: string }[] }, rutPropio: string): boolean {
  const receptor = envio.rutReceptor ?? envio.documentos[0]?.rutReceptor;
  if (!receptor) return false;
  const limpio = (r: string) => r.replace(/\./g, '').trim().toUpperCase();
  return limpio(receptor) === limpio(rutPropio);
}

function enFecha(fecha: Date): string {
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  const dia = String(fecha.getDate()).padStart(2, '0');
  return `${fecha.getFullYear()}-${mes}-${dia}`;
}
