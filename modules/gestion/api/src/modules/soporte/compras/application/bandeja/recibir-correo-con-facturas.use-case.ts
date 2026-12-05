import { createHash } from 'node:crypto';
import { XmlDeFacturaIlegibleException } from '../../compras.exceptions';
import {
  DocumentoConSuXml,
  separarDocumentos,
} from '../../domain/factura-del-proveedor/documento-del-proveedor';
import { revisarTimbre } from '../../domain/factura-del-proveedor/timbre';
import { BandejaDeFacturasRepository } from '../../domain/repositories/bandeja-de-facturas.repository';
import { EnElNegocioPort } from '../ports/en-el-negocio.port';
import { NegocioDeLaCasillaPort } from '../ports/negocio-de-la-casilla.port';
import { RutDelNegocioPort } from '../ports/rut-del-negocio.port';
import { mismoRut, rutValido } from '../factura-compra/factura-del-proveedor.reglas';

export interface CorreoQueLlego {
  /** La dirección a la que llegó: dice de qué negocio es. */
  para: string;
  remitente: string;
  /** Los XML adjuntos, ya como texto. */
  adjuntos: Array<{ nombre: string; xml: string }>;
}

export interface LoQueSeHizoConElCorreo {
  /** La dirección es de un negocio. Si no, el correo se ignora. */
  deUnNegocio: boolean;
  /** El negocio no tiene su RUT anotado: sin él no se recibe nada. */
  sinRutDelNegocio: boolean;
  nuevos: number;
  /** Ya habían llegado: el proveedor los manda dos veces con normalidad. */
  repetidos: number;
  /** Venían a nombre de otra empresa. */
  ajenos: number;
  /** Adjuntos o documentos que no son facturas: acuses, respuestas, archivos rotos. */
  noSonFacturas: number;
  /** Lo que se dejó afuera por los topes: demasiados documentos, demasiado grandes. */
  sobreElTope: number;
  /**
   * Que el que entregó el correo guarde una copia en el respaldo, porque acá no
   * quedó todo. Así nada se pierde en silencio: Gestio lo ve y lo resuelve.
   */
  guardarCopia: boolean;
}

/** Ningún proveedor manda cien facturas en un correo; un correo armado, sí. */
const DOCUMENTOS_POR_CORREO = 100;
/** Una factura de sesenta renglones pesa unos 60 KB. */
const LARGO_MAXIMO_DEL_DOCUMENTO = 300_000;
/** Lo que un almacén recibe en un día, con mucho margen. */
const DOCUMENTOS_POR_DIA = 300;
const UN_DIA = 24 * 60 * 60 * 1000;

/**
 * LO QUE LLEGA AL CORREO DE FACTURAS DEL NEGOCIO.
 *
 * Los proveedores mandan el XML de cada factura al correo que el negocio
 * registró en el SII. Ese correo es una dirección nuestra, y cada mensaje que
 * llega termina acá: se ve de qué negocio es por la dirección, se leen los XML
 * adjuntos y cada documento queda en la bandeja, a la espera de que alguien lo
 * revise y lo confirme.
 *
 * NO CONFIRMA NADA. Ni sube stock, ni crea proveedores, ni le contesta al
 * emisor: aceptar una factura es una decisión del comerciante. Si nadie hace
 * nada, a los ocho días queda aceptada sola, que es lo que dice la ley.
 *
 * LA DIRECCIÓN ES PÚBLICA, y por eso:
 *
 * - SIN RUT DEL NEGOCIO NO ENTRA NADA. Solo se guarda lo que viene a nombre del
 *   RUT del negocio. Sin RUT anotado no hay cómo saber qué es suyo, y si el
 *   negocio cambia su subdominio y otro lo toma, las facturas del primero no le
 *   llegan al segundo.
 * - SE REVISA EL TIMBRE de cada documento contra la llave del SII, y la bandeja
 *   muestra el resultado. Dos versiones distintas del mismo folio quedan las
 *   dos, así una falsa que llegó primero no tapa a la verdadera.
 * - CADA DOCUMENTO SE GUARDA SOLO, con su propio XML, y con topes: por correo,
 *   por tamaño y por día. Antes un correo de 1 MB con 3.000 documentos dejaba
 *   3 GB escritos.
 *
 * Lo que no se guarda por cualquiera de esas razones se pide copiar al respaldo
 * (`guardarCopia`): nada se pierde en silencio.
 */
export class RecibirCorreoConFacturasUseCase {
  constructor(
    private readonly negocios: NegocioDeLaCasillaPort,
    private readonly bandeja: BandejaDeFacturasRepository,
    private readonly rutDelNegocio: RutDelNegocioPort,
    private readonly enElNegocio: EnElNegocioPort,
  ) {}

  async execute(correo: CorreoQueLlego, ahora: Date = new Date()): Promise<LoQueSeHizoConElCorreo> {
    const resultado: LoQueSeHizoConElCorreo = {
      deUnNegocio: false,
      sinRutDelNegocio: false,
      nuevos: 0,
      repetidos: 0,
      ajenos: 0,
      noSonFacturas: 0,
      sobreElTope: 0,
      guardarCopia: true,
    };

    const negocioId = await this.negocios.porDireccion(correo.para);
    if (negocioId === null) return resultado;
    resultado.deUnNegocio = true;

    return this.enElNegocio.correr(negocioId, async () => {
      const rutPropio = await this.rutDelNegocio.rut();
      if (rutPropio === null) {
        resultado.sinRutDelNegocio = true;
        return resultado;
      }

      let cupoDelDia = DOCUMENTOS_POR_DIA - (await this.bandeja.llegadosDesde(new Date(ahora.getTime() - UN_DIA)));
      let revisados = 0;

      for (const adjunto of correo.adjuntos) {
        const documentos = this.separar(adjunto.xml, resultado);
        for (const { documento, xml } of documentos) {
          revisados += 1;
          if (revisados > DOCUMENTOS_POR_CORREO || xml.length > LARGO_MAXIMO_DEL_DOCUMENTO || cupoDelDia <= 0) {
            resultado.sobreElTope += 1;
            continue;
          }
          if (!mismoRut(documento.receptor.rut, rutPropio)) {
            resultado.ajenos += 1;
            continue;
          }

          const timbre = revisarTimbre(xml, documento);
          const nuevo = await this.bandeja.guardarSiEsNuevo({
            tipoDte: documento.tipoDte,
            folio: documento.folio,
            rutEmisor: rutValido(documento.emisor.rut)?.valor ?? documento.emisor.rut,
            razonSocialEmisor: documento.emisor.razonSocial,
            montoTotal: documento.totales.total,
            fechaEmision: documento.fechaEmision,
            remitente: correo.remitente,
            nombreArchivo: adjunto.nombre,
            xml,
            huella: createHash('sha256').update(xml, 'utf8').digest('hex'),
            timbre: timbre.estado,
            motivoDelTimbre: timbre.motivo,
            recibidoEn: ahora,
          });
          if (nuevo) {
            resultado.nuevos += 1;
            cupoDelDia -= 1;
          } else {
            resultado.repetidos += 1;
          }
        }
      }

      resultado.guardarCopia =
        resultado.nuevos + resultado.repetidos === 0 || resultado.ajenos > 0 || resultado.sobreElTope > 0;
      return resultado;
    });
  }

  /** Los documentos del adjunto; lo que no se puede leer se cuenta y se deja. */
  private separar(xml: string, resultado: LoQueSeHizoConElCorreo): DocumentoConSuXml[] {
    try {
      const { documentos, ilegibles } = separarDocumentos(xml);
      resultado.noSonFacturas += ilegibles;
      return documentos;
    } catch (error) {
      if (!(error instanceof XmlDeFacturaIlegibleException)) throw error;
      resultado.noSonFacturas += 1;
      return [];
    }
  }
}
