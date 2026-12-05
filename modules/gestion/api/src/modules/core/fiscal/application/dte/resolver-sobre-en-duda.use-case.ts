import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { SobreEnvioRepository } from '../../domain/repositories/sobre-envio.repository';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { SobreEnvio } from '../../domain/entities/sobre-envio.entity';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import { EstadoDte } from '../../domain/value-objects/estado-dte.vo';
import { NumeroDeSeguimientoRequeridoException, TransicionSobreInvalidaException } from '../../fiscal.exceptions';
import { esperaTrasRechazoMin, INTENTOS_PARA_AVISAR } from './enviar-sobres-pendientes.use-case';

/**
 * Qué contestó el SII cuando se le preguntó por el sobre en duda. El número de
 * seguimiento hace falta para dar por recibido un sobre 'enviando'; uno en
 * revisión ya tiene el suyo.
 */
export type VeredictoHumanoDelSobre =
  | { llego: true; trackId?: string }
  | { llego: false; motivo?: string };

/** Lo que pasó con los documentos de un sobre en revisión que no llegó (F5.5). */
export interface ResultadoDeLaRevision {
  sobre: SobreEnvio;
  /** Vuelven a la cola con su mismo folio. */
  aLaCola: number;
  /** Llegaron al tope de rechazos del sobre entero y quedaron rechazados. */
  rechazados: number;
}

/**
 * LA SALIDA HUMANA DEL SOBRE EN DUDA.
 *
 * Un sobre que quedó 'enviando' es un proceso que murió entre subir el archivo
 * y anotar la respuesta: puede que el SII lo tenga y puede que no. Ante esa
 * duda el sistema NO reenvía por su cuenta —un folio que viaja dos veces es un
 * problema del comerciante ante el Estado— y deja sus documentos retenidos.
 * Esta es la acción con la que alguien, después de consultarle al SII, dice
 * qué pasó:
 *
 * - LLEGÓ (viene con el número de seguimiento): el sobre pasa a 'enviado' y
 *   sus documentos también, con ese track. Desde ahí el cron de veredictos se
 *   ocupa como con cualquier otro sobre.
 * - NO LLEGÓ: el sobre queda 'fallido' como rastro y sus documentos sueltan la
 *   reserva; vuelven a la cola con su XML ya generado y viajan en un sobre
 *   nuevo, sin gastar otro folio.
 *
 * Es acción humana a propósito: es la única forma honesta de resolver una duda
 * que el sistema, por definición, no puede despejar solo.
 */
export class ResolverSobreEnDudaUseCase {
  constructor(
    private readonly sobres: SobreEnvioRepository,
    private readonly documentos: DocumentoTributarioRepository,
    private readonly publisher: EventPublisher,
    private readonly hoy: () => Date = () => new Date(),
  ) {}

  async execute(sobreId: string, veredicto: VeredictoHumanoDelSobre): Promise<SobreEnvio | null> {
    return (await this.resolver(sobreId, veredicto))?.sobre ?? null;
  }

  /** Igual que `execute`, con lo que pasó con los documentos de un sobre en revisión. */
  async resolver(sobreId: string, veredicto: VeredictoHumanoDelSobre): Promise<ResultadoDeLaRevision | null> {
    const sobre = await this.sobres.buscarPorId(UniqueEntityId.desde(sobreId));
    if (sobre === null) {
      return null;
    }
    if (sobre.estado === 'sin_respuesta') {
      return this.resolverEnRevision(sobre, veredicto);
    }
    // Los documentos que este sobre tenía reservados. Sin esta reserva previa
    // (que se escribe ANTES de subir) no habría forma de saber qué folios
    // estaban adentro, y la constancia sería un sobre huérfano.
    const documentos = await this.documentos.porSobre(sobre.id);

    if (veredicto.llego) {
      if (!veredicto.trackId) {
        throw new NumeroDeSeguimientoRequeridoException();
      }
      // `registrarEnvio` exige 'enviando': un sobre que ya se resolvió no se
      // vuelve a tocar por acá.
      sobre.registrarEnvio(TrackId.crear(veredicto.trackId));
      for (const documento of documentos) {
        documento.marcarEnviado(TrackId.crear(veredicto.trackId), sobre.id);
      }
    } else {
      sobre.marcarFallido(veredicto.motivo ?? 'dado por no recibido tras consultar al SII');
      for (const documento of documentos) {
        documento.soltarDelSobre();
      }
    }

    await this.sobres.guardarConDocumentos(sobre, documentos);
    await this.publisher.publish(documentos.flatMap((d) => d.pullDomainEvents()));
    return { sobre, aLaCola: veredicto.llego ? 0 : documentos.length, rechazados: 0 };
  }

  /**
   * UN ENVÍO EN REVISIÓN TAMBIÉN TIENE SALIDA (F5.5 del ciclo fiscal). Con 106
   * (el firmante no tiene permiso), VOF u otro estado que no deja decidir, el
   * sobre queda 'sin_respuesta' con lo que dijo el SII en su glosa, y sus
   * documentos 'enviado' para siempre: "Volver a consultar" traía lo mismo y
   * este botón exigía un sobre 'enviando'.
   *
   * - LLEGÓ: se vuelve a consultar, como "Volver a consultar".
   * - NO LLEGÓ: el SII no lo procesó, así que sus documentos sin veredicto
   *   vuelven a la cola con su MISMO folio y su XML, igual que cuando el SII
   *   rechaza el sobre entero (F4.7), con la misma espera y el mismo tope: al
   *   cuarto, se rechazan y ese rechazo es el aviso.
   *
   * Solo el sobre en revisión, con glosa. Uno que agotó las consultas sin que
   * el SII dijera nada no se da por no recibido: ahí el SII tiene el envío y
   * no ha contestado, y reenviarlo sería mandar los mismos folios dos veces.
   */
  private async resolverEnRevision(sobre: SobreEnvio, veredicto: VeredictoHumanoDelSobre): Promise<ResultadoDeLaRevision> {
    if (sobre.glosa === null) {
      throw new TransicionSobreInvalidaException(
        sobre.id.toString(),
        sobre.estado,
        'resolverlo a mano sin que el SII haya dicho nada (usa "Volver a consultar")',
      );
    }
    const ahora = this.hoy();
    if (veredicto.llego) {
      sobre.reabrirParaConsulta(ahora);
      await this.sobres.guardar(sobre);
      return { sobre, aLaCola: 0, rechazados: 0 };
    }

    const glosa = sobre.glosa;
    const sinVeredicto = (await this.documentos.porSobre(sobre.id)).filter((d) => d.estado.esEnviado());
    sobre.descartarTrasRevision(veredicto.motivo ?? 'dado por no procesado tras revisarlo con el SII');
    await this.sobres.guardar(sobre);

    const aRechazar = sinVeredicto.filter((doc) => doc.rechazosDelSobreEntero + 1 >= INTENTOS_PARA_AVISAR);
    const aLaCola = sinVeredicto.filter((doc) => !aRechazar.includes(doc));
    for (const doc of aLaCola) {
      doc.volverALaCola();
      doc.registrarIntentoFallido();
      await this.documentos.guardar(doc);
      await this.documentos.postergarEnvio(
        [doc],
        new Date(ahora.getTime() + esperaTrasRechazoMin(doc.rechazosDelSobreEntero) * 60_000),
      );
    }
    for (const doc of aRechazar) {
      doc.resolver(EstadoDte.RECHAZADO, glosa);
      await this.documentos.guardar(doc);
    }
    await this.publisher.publish(aRechazar.flatMap((d: DocumentoTributario) => d.pullDomainEvents()));
    return { sobre, aLaCola: aLaCola.length, rechazados: aRechazar.length };
  }
}
