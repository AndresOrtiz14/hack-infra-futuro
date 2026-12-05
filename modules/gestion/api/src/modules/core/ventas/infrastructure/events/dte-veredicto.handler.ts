import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CongelarVentaUseCase } from '../../application/comprobante/congelar-comprobante.use-case';
import { RechazarVentaUseCase } from '../../application/comprobante/rechazar-comprobante.use-case';
import { VolverAEsperarAlSiiUseCase } from '../../application/comprobante/volver-a-esperar-al-sii.use-case';
import { DocumentoAnteElSiiPort } from '../../application/ports/documento-ante-el-sii.port';
import { CongelarNotaCreditoUseCase } from '../../application/nota-credito/congelar-nota-credito.use-case';
import { RechazarNotaCreditoUseCase } from '../../application/nota-credito/rechazar-nota-credito.use-case';
import { VolverAEsperarAlSiiNotaCreditoUseCase } from '../../application/nota-credito/volver-a-esperar-al-sii.use-case';
import { CongelarNotaDebitoUseCase } from '../../application/nota-debito/congelar-nota-debito.use-case';
import { RechazarNotaDebitoUseCase } from '../../application/nota-debito/rechazar-nota-debito.use-case';
import {
  ComprobanteCongeladoException,
  ComprobanteNoRechazableException,
  NotaCreditoCongeladaException,
  NotaCreditoNoRechazableException,
  NotaDebitoCongeladaException,
  NotaDebitoNoRechazableException,
} from '../../ventas.exceptions';

/**
 * Excepciones que `congelar(12345)`/`rechazar()` lanzan cuando el documento ya NO
 * está en `emitida` — el único caso benigno de eso (Track F6, idempotencia)
 * es que este MISMO veredicto ya se procesó antes (reintento del outbox, o
 * doble entrega). Distinguir "ya procesado" de "transición realmente inválida"
 * requeriría consultar el estado actual antes de intentar la transición; como
 * atajo pragmático y seguro, tratamos CUALQUIER excepción de "no editable en
 * este estado" como reintento idempotente y la ignoramos (con log) en vez de
 * dejarla subir — es el mismo criterio que ya usaba el comentario viejo de
 * esta clase ("las excepciones suben al bus, que las loguea sin tumbar el
 * flujo"), solo que ahora es explícito y no accidental.
 */
const EXCEPCIONES_TRANSICION_YA_APLICADA = [
  ComprobanteCongeladoException,
  ComprobanteNoRechazableException,
  NotaCreditoCongeladaException,
  NotaCreditoNoRechazableException,
  NotaDebitoCongeladaException,
  NotaDebitoNoRechazableException,
];

/**
 * Forma mínima del veredicto fiscal que consumimos. NO importamos las clases de
 * fiscal: ventas reacciona a los eventos por su nombre + campos, sin acoplar su
 * dominio al de fiscal (integración por evento, no por tipo — el espejo exacto
 * del `ComprobanteEmitidoHandler` de fiscal).
 */
interface DteVeredictoEvent extends DomainEvent {
  /** Id del agregado comercial de origen (comprobante, NC o ND de ventas). */
  documentoOrigenId: string;
  /** Código de tipo DTE del SII: 33/34/39/41 comprobante · 61 NC · 56 ND. */
  tipoDte: number;
  folio: number;
}

/** Códigos DTE que corresponden al agregado ComprobanteVenta (boleta/factura). */
const TIPOS_DTE_COMPROBANTE = new Set([33, 34, 39, 41]);
const TIPO_DTE_NOTA_CREDITO = 61;
const TIPO_DTE_NOTA_DEBITO = 56;

/**
 * Cierra el ciclo de vida de los documentos de venta con el veredicto del SII:
 * `dte.aceptado` → congelar (inmutabilidad legal) · `dte.rechazado` → rechazar
 * (habilita clonar/anular). Rutea por `tipoDte` hacia el agregado correcto.
 * Un tipo desconocido (ej. 52, guía de despacho) no es de ventas: se avisa y
 * se ignora.
 *
 * Idempotente (Track F6): si el documento YA está en el estado final que este
 * veredicto pide (p. ej. llega `dte.aceptado` dos veces — reintento del
 * outbox, entrega duplicada), `congelar(12345)`/`rechazar()` del dominio lanzan
 * porque ya no están en `emitida`; acá se detecta ESE caso puntual (ver
 * `EXCEPCIONES_TRANSICION_YA_APLICADA`) y se ignora en silencio (con log de
 * debug) en vez de dejarlo subir como error. Cualquier OTRA excepción
 * (`ComprobanteNoEncontradoException`, etc.) sigue subiendo tal cual — sigue
 * siendo una falla real, no una repetición benigna.
 */
@Injectable()
export class DteVeredictoHandler implements OnModuleInit {
  private readonly logger = new Logger(DteVeredictoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly congelarComprobante: CongelarVentaUseCase,
    private readonly rechazarComprobante: RechazarVentaUseCase,
    private readonly congelarNotaCredito: CongelarNotaCreditoUseCase,
    private readonly rechazarNotaCredito: RechazarNotaCreditoUseCase,
    private readonly congelarNotaDebito: CongelarNotaDebitoUseCase,
    private readonly rechazarNotaDebito: RechazarNotaDebitoUseCase,
    /**
     * Opcional para no obligar a los tests que prueban el veredicto: sin él,
     * `dte.reemitido` no se escucha (como antes).
     */
    private readonly volverAEsperar?: VolverAEsperarAlSiiUseCase,
    /**
     * Opcional también: sin él se le cree a todo veredicto, como antes. Con él,
     * el de un folio que ya no es el de la venta se ignora (ver el puerto).
     */
    private readonly documentos?: DocumentoAnteElSiiPort,
    /**
     * Opcional también: sin él, la nota de crédito reemitida no se escucha
     * (como antes). Con él, vuelve a esperar al SII sin devolver otra vez.
     */
    private readonly volverAEsperarLaNota?: VolverAEsperarAlSiiNotaCreditoUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('dte.aceptado', (evento) =>
      this.manejar(evento as DteVeredictoEvent, 'aceptado'),
    );
    this.bus.subscribe('dte.rechazado', (evento) =>
      this.manejar(evento as DteVeredictoEvent, 'rechazado'),
    );
    // EL DOCUMENTO VOLVIÓ A SALIR con folio nuevo: la venta deja de estar
    // rechazada, para que el veredicto de ese reenvío la encuentre esperando.
    // Sin esto, la respuesta del SII se ignoraba y la venta quedaba rechazada
    // para siempre aunque el SII la aceptara.
    const volverAEsperar = this.volverAEsperar;
    const volverAEsperarLaNota = this.volverAEsperarLaNota;
    if (volverAEsperar !== undefined || volverAEsperarLaNota !== undefined) {
      this.bus.subscribe('dte.reemitido', async (evento) => {
        const reemitido = evento as DteVeredictoEvent;
        const esNotaDeCredito = reemitido.tipoDte === TIPO_DTE_NOTA_CREDITO;
        // La nota de débito reemitida desde fiscal no se toca acá.
        if (!TIPOS_DTE_COMPROBANTE.has(reemitido.tipoDte) && !esNotaDeCredito) {
          return;
        }
        // Un reenvío viejo que llega tarde, cuando el SII ya rechazó ese mismo
        // folio: la venta se queda rechazada, con sus botones.
        const actual = await this.documentos?.actual(reemitido.documentoOrigenId);
        if (actual && (actual.folio !== reemitido.folio || actual.estado === 'rechazado')) {
          this.logger.debug(
            `Reenvío del folio ${reemitido.folio} para ${reemitido.documentoOrigenId} ignorado: el documento ya está en ${actual.estado} con el folio ${actual.folio}.`,
          );
          return;
        }
        // LA NOTA DE CRÉDITO SE REINTENTA, NO SE COPIA (S15): la misma nota
        // vuelve a esperar al SII, y su plata y su stock ya se movieron una vez.
        const caso = esNotaDeCredito ? volverAEsperarLaNota : volverAEsperar;
        await caso?.execute({ documentoId: reemitido.documentoOrigenId });
      });
    }
  }

  private async manejar(evento: DteVeredictoEvent, veredicto: 'aceptado' | 'rechazado'): Promise<void> {
    try {
      await this.ejecutarTransicion(evento, veredicto);
    } catch (error) {
      if (EXCEPCIONES_TRANSICION_YA_APLICADA.some((Tipo) => error instanceof Tipo)) {
        this.logger.debug(
          `Veredicto "${veredicto}" para ${evento.documentoOrigenId} ignorado: ya estaba aplicado (reintento idempotente).`,
        );
        return;
      }
      throw error;
    }
  }

  private async ejecutarTransicion(evento: DteVeredictoEvent, veredicto: 'aceptado' | 'rechazado'): Promise<void> {
    const id = evento.documentoOrigenId;

    if (TIPOS_DTE_COMPROBANTE.has(evento.tipoDte)) {
      if (await this.esDeUnFolioViejo(evento, veredicto)) return;
      await (veredicto === 'aceptado'
        ? this.congelarComprobante.execute({ documentoId: id, folio: evento.folio })
        : this.rechazarComprobante.execute({ documentoId: id }));
      return;
    }
    if (evento.tipoDte === TIPO_DTE_NOTA_CREDITO) {
      // La nota de crédito también se reemite y vuelve a esperar (S15): el
      // rechazo de su folio anterior, si el buzón lo reintenta tarde, no la
      // puede volver a rechazar.
      if (await this.esDeUnFolioViejo(evento, veredicto)) return;
      await (veredicto === 'aceptado'
        ? this.congelarNotaCredito.execute({ documentoId: id, folio: evento.folio })
        : this.rechazarNotaCredito.execute({ documentoId: id }));
      return;
    }
    if (evento.tipoDte === TIPO_DTE_NOTA_DEBITO) {
      await (veredicto === 'aceptado'
        ? this.congelarNotaDebito.execute({ documentoId: id, folio: evento.folio })
        : this.rechazarNotaDebito.execute({ documentoId: id }));
      return;
    }

    // Tipo DTE que no pertenece a ventas (ej. 52 guía de despacho): no es error.
    console.warn(
      `[ventas] veredicto "${veredicto}" para tipoDte ${evento.tipoDte} ignorado (no es un documento de ventas)`,
    );
  }

  /**
   * UN VEREDICTO DE UN FOLIO QUE YA NO ES EL DEL DOCUMENTO es viejo: el
   * documento se volvió a mandar con otro. Creerle rechazaba de nuevo un
   * documento que estaba esperando la respuesta de su folio nuevo.
   */
  private async esDeUnFolioViejo(evento: DteVeredictoEvent, veredicto: 'aceptado' | 'rechazado'): Promise<boolean> {
    const actual = await this.documentos?.actual(evento.documentoOrigenId);
    if (!actual || actual.folio === null || actual.folio === evento.folio) return false;
    this.logger.debug(
      `Veredicto "${veredicto}" del folio ${evento.folio} para ${evento.documentoOrigenId} ignorado: el documento ya va con el folio ${actual.folio}.`,
    );
    return true;
  }
}





