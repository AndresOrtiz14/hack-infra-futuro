import { CorreoPort } from '@shared/application/correo.port';
import { EventPublisher } from '@shared/application/event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Email } from '@shared/domain/value-objects/email.vo';
import { diaChileno } from '@shared/domain/dia-chileno';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { DteEnviadoAlReceptor } from '../../domain/events/dte-enviado-al-receptor.event';
import { CorreoDelReceptorPort } from '../../domain/ports/correo-del-receptor.port';
import { PaqueteParaElReceptorPort } from '../../domain/ports/paquete-para-el-receptor.port';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import {
  EnvioAlReceptor,
  EnvioAlReceptorRepository,
  EstadoDelEnvioAlReceptor,
} from '../../domain/repositories/envio-al-receptor.repository';
import {
  CorreoDeIntercambioInvalidoException,
  DemasiadosReenviosAlClienteException,
  DocumentoNoEncontradoParaEnviarException,
  DocumentoSinEnvioAlClienteException,
  DocumentoTodaviaNoAceptadoException,
} from '../../fiscal.exceptions';

/** Factura, factura exenta, nota de débito y nota de crédito: los que se le mandan al cliente. */
const TIPOS_QUE_SE_MANDAN = [33, 34, 56, 61];
const RUT_CONSUMIDOR_FINAL = '66666666-6';

export const FALTA_EL_CORREO = 'Falta el correo de intercambio del cliente.';

/**
 * CUÁNTAS VECES SE PUEDE REENVIAR A MANO UN DOCUMENTO EN UN DÍA (F16 del
 * 12-11). Sin tope, el botón mandaba un correo por clic con el nombre del
 * negocio: alcanzaba para llenarle la casilla a un cliente y para que el
 * proveedor de correo marcara la cuenta como spam. Cinco cubre "no me llegó",
 * "me equivoqué de correo" y "mándamelo otra vez" de sobra.
 */
export const REENVIOS_POR_DIA = 5;

/** Lo que ve la venta: si salió, a dónde, y si no, qué hacer. */
export interface EnvioAlClienteDTO {
  /** `false` en la boleta y en lo que va al consumidor final: ahí no hay nada que mostrar. */
  corresponde: boolean;
  /** `null` mientras el SII no acepte el documento o no se haya intentado. */
  estado: EstadoDelEnvioAlReceptor | null;
  correo: string | null;
  enviadoEn: string | null;
  motivo: string | null;
  intentos: number;
  /** El correo al que saldría si se manda ahora (el de intercambio, o si no el de contacto). */
  correoSugerido: string | null;
}

/**
 * MANDARLE AL CLIENTE SU FACTURA.
 *
 * La ley obliga al emisor a mandarle al receptor el XML de cada factura y nota
 * electrónica, a la casilla de intercambio que el receptor declaró ante el
 * SII. Hasta acá el sistema solo LEÍA las facturas que le llegaban al
 * comerciante de sus proveedores; las suyas no salían a ningún lado.
 *
 * Sale sola cuando el SII acepta el documento (`alAceptarse`), una vez por
 * documento: la llave la toma la fila del envío. Y se puede volver a mandar a
 * mano desde la venta (`reenviar`), que es lo que se hace cuando faltaba el
 * correo o el cliente dice que no le llegó.
 *
 * El correo sale a la casilla de intercambio de la ficha del cliente, y si no
 * la tiene, al correo de contacto. Si no hay ninguno, la venta lo dice y ofrece
 * cargarlo.
 */
export class EnviarDteAlReceptorUseCase {
  constructor(
    private readonly documentos: DocumentoTributarioRepository,
    private readonly envios: EnvioAlReceptorRepository,
    private readonly correosDelReceptor: CorreoDelReceptorPort,
    private readonly paquete: PaqueteParaElReceptorPort,
    private readonly correo: CorreoPort,
    private readonly publisher: EventPublisher,
    private readonly ahora: () => Date = () => new Date(),
  ) {}

  /** El automático: al aceptar el SII. No lanza; lo que pase queda anotado en la venta. */
  async alAceptarse(dteId: string): Promise<EnvioAlReceptor | null> {
    const documento = await this.documentos.buscarPorId(UniqueEntityId.desde(dteId));
    if (documento === null || !correspondeMandarlo(documento) || !documento.estado.esAceptado()) {
      return null;
    }
    const tomada = await this.envios.reclamar(
      documento.id.toString(),
      documento.documentoOrigenId.toString(),
      this.ahora(),
    );
    if (!tomada) {
      return null;
    }
    return this.mandar(documento, { manual: false, intentosPrevios: 0 });
  }

  /**
   * El manual, desde la venta. `correo` es el que la persona escribió en ese
   * momento: se usa para este envío y queda en la ficha del cliente como su
   * correo de intercambio, para que la próxima salga sola.
   */
  async reenviar(documentoOrigenId: string, opciones: { correo?: string | null } = {}): Promise<EnvioAlClienteDTO> {
    const documento = await this.documentos.buscarPorOrigen(UniqueEntityId.desde(documentoOrigenId));
    if (documento === null) {
      throw new DocumentoNoEncontradoParaEnviarException();
    }
    if (!correspondeMandarlo(documento)) {
      throw new DocumentoSinEnvioAlClienteException();
    }
    if (!documento.estado.esAceptado()) {
      throw new DocumentoTodaviaNoAceptadoException();
    }

    let correoEscrito: string | undefined;
    if (opciones.correo && opciones.correo.trim() !== '') {
      try {
        correoEscrito = Email.crear(opciones.correo).valor;
      } catch {
        throw new CorreoDeIntercambioInvalidoException(opciones.correo);
      }
    }

    // El tope se cuenta ANTES de guardar el correo nuevo y de mandar: el clic
    // que se pasa no deja rastro. La fila del envío se crea si el envío
    // automático nunca corrió, para tener dónde contar.
    const dteId = documento.id.toString();
    await this.envios.reclamar(dteId, documento.documentoOrigenId.toString(), this.ahora());
    if (!(await this.envios.contarReenvio(dteId, diaChileno(this.ahora()), REENVIOS_POR_DIA))) {
      throw new DemasiadosReenviosAlClienteException(REENVIOS_POR_DIA);
    }
    if (correoEscrito !== undefined) {
      await this.correosDelReceptor.guardarIntercambio(documento.datosOrigen.receptor.rut, correoEscrito);
    }

    const anterior = await this.envios.delDocumento(documento.id.toString());
    await this.mandar(documento, {
      manual: true,
      correo: correoEscrito,
      intentosPrevios: anterior?.intentos ?? 0,
    });
    return this.consultarDocumento(documento);
  }

  /** Cómo va el envío de la venta. `null` si la venta no tiene documento ante el SII. */
  async consultar(documentoOrigenId: string): Promise<EnvioAlClienteDTO | null> {
    const documento = await this.documentos.buscarPorOrigen(UniqueEntityId.desde(documentoOrigenId));
    if (documento === null) {
      return null;
    }
    return this.consultarDocumento(documento);
  }

  private async consultarDocumento(documento: DocumentoTributario): Promise<EnvioAlClienteDTO> {
    if (!correspondeMandarlo(documento)) {
      return { corresponde: false, estado: null, correo: null, enviadoEn: null, motivo: null, intentos: 0, correoSugerido: null };
    }
    const [envio, correos] = await Promise.all([
      this.envios.delDocumento(documento.id.toString()),
      this.correosDelReceptor.buscar(documento.datosOrigen.receptor.rut),
    ]);
    return {
      corresponde: true,
      estado: envio?.estado ?? null,
      correo: envio?.correo ?? null,
      enviadoEn: envio?.enviadoEn ? envio.enviadoEn.toISOString() : null,
      motivo: envio?.motivo ?? null,
      intentos: envio?.intentos ?? 0,
      correoSugerido: correos?.intercambio ?? correos?.contacto ?? null,
    };
  }

  private async mandar(
    documento: DocumentoTributario,
    opciones: { manual: boolean; correo?: string; intentosPrevios: number },
  ): Promise<EnvioAlReceptor> {
    const ahora = this.ahora();
    const base = {
      dteId: documento.id.toString(),
      documentoOrigenId: documento.documentoOrigenId.toString(),
      intentos: opciones.intentosPrevios + 1,
      actualizadoEn: ahora,
    };

    let destino = opciones.correo ?? null;
    if (destino === null) {
      const correos = await this.correosDelReceptor.buscar(documento.datosOrigen.receptor.rut);
      destino = correos?.intercambio ?? correos?.contacto ?? null;
    }
    if (destino === null) {
      const sinCorreo: EnvioAlReceptor = {
        ...base,
        estado: 'sin_correo',
        correo: null,
        motivo: FALTA_EL_CORREO,
        enviadoEn: null,
      };
      await this.envios.anotar(sinCorreo);
      return sinCorreo;
    }

    try {
      const paquete = await this.paquete.armar(documento, ahora);
      const datos = documento.datosOrigen;
      const nombre = `${documento.tipoDte.descripcion().toLowerCase()} N° ${documento.folio?.valor ?? ''}`;
      await this.correo.enviar({
        para: destino,
        asunto: `${datos.emisor.razonSocial}: ${nombre}`,
        texto: textoDelCorreo(documento, nombre),
        html: htmlDelCorreo(documento, nombre),
        adjuntos: [paquete.xml, ...(paquete.pdf ? [paquete.pdf] : [])],
      });
    } catch (error) {
      const fallo: EnvioAlReceptor = {
        ...base,
        estado: 'fallo',
        correo: destino,
        motivo: `No se pudo mandar el correo: ${error instanceof Error ? error.message : 'error desconocido'}.`.slice(0, 300),
        enviadoEn: null,
      };
      await this.envios.anotar(fallo);
      return fallo;
    }

    const enviado: EnvioAlReceptor = { ...base, estado: 'enviado', correo: destino, motivo: null, enviadoEn: ahora };
    await this.envios.anotar(enviado);
    await this.publisher.publish([
      new DteEnviadoAlReceptor(
        documento.id.toString(),
        documento.documentoOrigenId.toString(),
        documento.tipoDte.codigo,
        documento.folio?.valor ?? 0,
        destino,
        opciones.manual,
        ahora,
      ),
    ]);
    return enviado;
  }
}

export function correspondeMandarlo(documento: DocumentoTributario): boolean {
  return (
    TIPOS_QUE_SE_MANDAN.includes(documento.tipoDte.codigo) &&
    documento.datosOrigen.receptor.rut !== RUT_CONSUMIDOR_FINAL
  );
}

function pesos(n: number): string {
  return `$${Math.round(n).toLocaleString('es-CL')}`;
}

function textoDelCorreo(documento: DocumentoTributario, nombre: string): string {
  const datos = documento.datosOrigen;
  return [
    `${datos.emisor.razonSocial} (RUT ${datos.emisor.rut}) te emitió la ${nombre}, por ${pesos(datos.totales.total)}.`,
    '',
    'Adjuntamos el documento electrónico (XML), que es el que vale ante el SII, y su versión en PDF para leerlo.',
    `Si tienes dudas sobre este documento, consúltale directamente a ${datos.emisor.razonSocial}.`,
    '',
    'Este correo lo manda HiGestio por encargo del emisor.',
  ].join('\n');
}

function htmlDelCorreo(documento: DocumentoTributario, nombre: string): string {
  const datos = documento.datosOrigen;
  const escapar = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return [
    `<p>${escapar(datos.emisor.razonSocial)} (RUT ${escapar(datos.emisor.rut)}) te emitió la <strong>${escapar(nombre)}</strong>, por ${pesos(datos.totales.total)}.</p>`,
    '<p>Adjuntamos el documento electrónico (XML), que es el que vale ante el SII, y su versión en PDF para leerlo.</p>',
    `<p>Si tienes dudas sobre este documento, consúltale directamente a ${escapar(datos.emisor.razonSocial)}.</p>`,
    '<p style="color:#666;font-size:12px">Este correo lo manda HiGestio por encargo del emisor.</p>',
  ].join('');
}
