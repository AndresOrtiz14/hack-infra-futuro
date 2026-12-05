import { Rut } from '@shared/domain/value-objects/rut.vo';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';
import { IdentidadDelNegocioPort } from '../../domain/ports/identidad-del-negocio.port';
import { BovedaDeFirmaPort } from '../../domain/ports/boveda-de-firma.port';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { PedidoAutomaticoDeFoliosRepository } from '../../domain/repositories/pedido-automatico-de-folios.repository';
import {
  CADA_DIAS_POR_DEFECTO,
  CANTIDAD_POR_DEFECTO,
  PedidoAutomaticoDeFolios,
} from '../../domain/entities/pedido-automatico-de-folios.entity';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { leerCertificadoPfx } from '../../infrastructure/sii/certificado-pfx.parser';
import { CertificadoTodaviaNoValeException } from '../../fiscal.exceptions';
import { revisarQueSirveParaReemplazar } from './sirve-para-reemplazar';

/**
 * EL CERTIFICADO SE LEE, NO SE TIPEA.
 *
 * Para emitir al SII hay que tener sí o sí un certificado digital. Hasta ahora
 * el sistema le pedía al comerciante que lo abriera y copiara a mano su número
 * de serie (un hexadecimal de veinte dígitos), su RUT y la fecha de
 * vencimiento. Nadie sabe hacer eso solo, y un dígito mal copiado no se nota
 * hasta que algo falla semanas después.
 *
 * Ahora sube el archivo con su contraseña y los tres datos salen de adentro.
 *
 * DE QUIÉN ES EL CERTIFICADO. En Chile el certificado digital es SIEMPRE de una
 * PERSONA, nunca de una empresa: identifica a quien firma. La empresa después lo
 * autoriza en el SII para que firme a su nombre.
 *
 * Así que el RUT del certificado y el del negocio COINCIDEN cuando el negocio
 * factura con RUT de persona, y son DISTINTOS cuando es una empresa y firma su
 * representante legal. Las dos situaciones son correctas y ninguna se rechaza.
 *
 * Cuando coinciden, el RUT del negocio queda probado por alguien de afuera: la
 * autoridad certificadora lo emitió a ese nombre y para abrirlo hizo falta su
 * contraseña. Cuando no coinciden, no se prueba nada del negocio, y tampoco es
 * un error: solo queda registrado quién va a firmar.
 *
 * EL ARCHIVO SÍ SE GUARDA, Y ESTO CAMBIÓ. Antes se leía en memoria y se tiraba:
 * de todo el `.pfx` quedaban solo el RUT, la serie y la vigencia. Eso funcionaba
 * porque el archivo para firmar vivía aparte, en una variable del servidor.
 *
 * Pero esa variable es UNA SOLA, y con más de un cliente el sistema le habría
 * firmado los documentos de todos con el certificado de uno: cada boleta habría
 * salido ante el SII con el RUT equivocado. SimpleAPI tampoco lo guarda por
 * nosotros (nos lo confirmaron por escrito): en cada documento hay que
 * mandárselo. Así que ahora el archivo y su contraseña quedan cifrados en la
 * bóveda del negocio, y se abren solo en el momento de firmar. La llave del
 * cifrado no está en la base.
 */
export interface RegistrarCertificadoDesdeArchivoInput {
  /** El contenido del `.pfx`. */
  pfx: Buffer;
  /** La contraseña del archivo. Queda cifrada junto a él: sin ella no se firma. */
  password: string;
  /**
   * El comerciante ya vio que este certificado vence antes que el que tiene, y
   * lo quiere igual (por ejemplo, cambió el representante legal).
   */
  reemplazarAunqueVenzaAntes?: boolean;
}

export interface CertificadoLeidoDTO {
  id: string;
  rutTitular: string;
  nombreTitular: string | null;
  serie: string;
  validoHasta: string;
  autoridad: string | null;
  /** Días que le quedan de vigencia. Negativo si ya venció. */
  diasParaVencer: number;
  /** La organización que la autoridad puso en el certificado, si puso alguna. */
  organizacion: string | null;
  /**
   * `true` cuando el certificado está a nombre del MISMO RUT del negocio, o sea
   * cuando el negocio factura con RUT de persona. En una empresa lo normal es
   * que sea `false`: firma el representante legal, con su propio RUT.
   */
  esElRutDelNegocio: boolean;
}

const UN_DIA = 24 * 60 * 60 * 1000;

export class RegistrarCertificadoDesdeArchivoUseCase {
  constructor(
    private readonly certificados: CertificadoRepository,
    /**
     * Opcional: sin él el certificado se registra igual y lo único que no pasa
     * es que confirme la identidad del negocio.
     */
    private readonly identidad?: IdentidadDelNegocioPort,
    /**
     * Opcional para la demo local, donde no hay llave de cifrado configurada y
     * tampoco se emite al SII. Sin bóveda se guardan solo los datos públicos,
     * que es lo que este caso de uso hacía antes.
     */
    private readonly boveda?: BovedaDeFirmaPort,
    /**
     * Opcional para quien lo arma sin él (los tests de antes): sin él, el
     * pedido automático de folios queda como estaba.
     */
    private readonly pedidos?: PedidoAutomaticoDeFoliosRepository,
  ) {}

  async execute(
    input: RegistrarCertificadoDesdeArchivoInput,
    ahora: Date = new Date(),
  ): Promise<CertificadoLeidoDTO> {
    const datos = leerCertificadoPfx(input.pfx, input.password);

    // El RUT del certificado se valida como cualquier otro: si la autoridad
    // escribió algo que no cuadra, es mejor saberlo acá que ante el SII.
    const rut = Rut.crear(datos.rutTitular);

    // EL QUE SE SUBE REEMPLAZA AL QUE HAY (abajo se botan los otros). Así que
    // antes de tocar nada se revisa que sirva (ver `sirve-para-reemplazar`).
    // Que traiga su llave y que la llave sea de su certificado ya lo revisó
    // `leerCertificadoPfx`, con la misma función que después firma.
    const actual = await this.certificados.vigente(ahora);
    // Uno que todavía no empieza a valer tampoco firma: el SII lo rechaza.
    if (datos.validoDesde.getTime() > ahora.getTime()) {
      throw new CertificadoTodaviaNoValeException(datos.validoDesde, actual !== null);
    }
    revisarQueSirveParaReemplazar(datos.validoHasta, actual, input.reemplazarAunqueVenzaAntes, ahora);

    // NO SE RECHAZA NUNCA por el RUT. Que el certificado sea de otra persona es
    // lo NORMAL en una empresa: firma su representante legal. Rechazarlo dejaría
    // afuera al caso más común de todos.
    //
    // Solo sella la identidad cuando coincide, que es el caso del que factura
    // con su propio RUT.
    const resultado = await this.identidad?.confirmarConCertificado(
      datos.rutTitular,
      datos.nombreTitular,
    );

    const certificado = CertificadoDigital.crear({
      rutContribuyente: rut,
      serie: datos.serie,
      notValidAfter: datos.validoHasta,
    });
    await this.certificados.guardar(certificado);
    // DESPUÉS de guardar el certificado, porque la bóveda escribe sobre su
    // misma fila. Si esto falla, el negocio ve el certificado registrado pero
    // sin poder firmar, y el mensaje al emitir le dice que lo vuelva a subir.
    await this.boveda?.guardar(certificado.id.toString(), {
      pfx: input.pfx,
      password: input.password,
    });
    // Y RECIÉN AHORA se botan los anteriores, con el nuevo ya completo.
    //
    // Antes no se botaba ninguno, así que cada subida dejaba una fila más y el
    // negocio terminaba con varias: la última con firma y las viejas también.
    // El orden importa tanto como el hecho: botarlos al empezar dejaría al
    // negocio sin ningún certificado utilizable si la línea de arriba falla, y
    // eso pasa justo el día que está renovando el que está por vencer.
    // Si otra carga del mismo negocio terminó al mismo tiempo y ya botó a
    // este, no borra nada y lanza `CertificadoCargadoAlMismoTiempoException`.
    await this.certificados.descartarLosOtros(certificado.id.toString());
    await this.encenderElPedidoDeBoletas(ahora);

    return {
      id: certificado.id.toString(),
      rutTitular: datos.rutTitular,
      nombreTitular: datos.nombreTitular,
      serie: datos.serie,
      validoHasta: datos.validoHasta.toISOString(),
      autoridad: datos.autoridad,
      organizacion: datos.organizacion,
      diasParaVencer: Math.floor((datos.validoHasta.getTime() - ahora.getTime()) / UN_DIA),
      esElRutDelNegocio: resultado === 'sellado' || resultado === 'ya_estaba',
    };
  }

  /**
   * EL PEDIDO AUTOMÁTICO DE BOLETAS QUEDA ENCENDIDO (29-11-2026). Antes partía
   * apagado, y el dueño que no lo prendía se quedaba un día sin folios y
   * vendiendo sin boleta. Con el certificado cargado ya se le pueden pedir al
   * SII, así que se enciende con lo que propone la pantalla.
   *
   * SOLO SI NADIE LO HABÍA DECIDIDO: la fila del tipo existe solo cuando el
   * dueño guardó su elección. Si la guardó, encendida o apagada, se respeta.
   */
  private async encenderElPedidoDeBoletas(ahora: Date): Promise<void> {
    if (this.pedidos === undefined || (await this.pedidos.buscar(TipoDte.BOLETA.codigo)) !== null) {
      return;
    }
    const pedido = PedidoAutomaticoDeFolios.nuevo(TipoDte.BOLETA.codigo);
    pedido.configurar({ activo: true, cantidad: CANTIDAD_POR_DEFECTO, cadaDias: CADA_DIAS_POR_DEFECTO }, ahora);
    await this.pedidos.guardarConfiguracion(pedido);
  }
}
