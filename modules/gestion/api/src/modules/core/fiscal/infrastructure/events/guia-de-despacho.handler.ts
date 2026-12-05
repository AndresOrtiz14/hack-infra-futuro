import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import {
  EmitirGuiaDeDespachoUseCase,
  GuiaPorEmitir,
} from '../../application/dte/emitir-guia-de-despacho.use-case';

/** Lo que fiscal lee de `remito.emitido` (despacho), campo por campo. */
interface RemitoEmitidoEvent extends DomainEvent {
  clienteId: string;
  numero: number;
  lineas?: Array<{ descripcion: string; cantidad: number; precioUnitarioBruto: number | null; productoId?: string | null }>;
}

/** Lo que fiscal lee de `traspaso.enviado` (inventario). */
interface TraspasoEnviadoEvent extends DomainEvent {
  numero: number;
  /** El local del que sale la mercadería. */
  origenId?: string;
  guia?: {
    destino: { nombre: string | null; direccion: string | null; comuna?: string | null };
    lineas: Array<{ descripcion: string; cantidad: number }>;
  };
}

/**
 * LA GUÍA ELECTRÓNICA DEL DESPACHO Y DEL TRASPASO (24-10-2026).
 *
 * Escucha cuando la mercadería sale (el remito emitido, el traspaso enviado) y
 * le pide a `EmitirGuiaDeDespachoUseCase` la guía de despacho electrónica. Si
 * el negocio no puede emitirla, la guía queda interna, como antes, y eso no es
 * un error. Un error de verdad (el SII, la base) se propaga para que el buzón
 * lo reintente, igual que con la boleta.
 */
@Injectable()
export class GuiaDeDespachoHandler implements OnModuleInit {
  private readonly logger = new Logger(GuiaDeDespachoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly emitir: EmitirGuiaDeDespachoUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('remito.emitido', (evento) => this.manejarRemito(evento as RemitoEmitidoEvent));
    this.bus.subscribe('traspaso.enviado', (evento) => this.manejarTraspaso(evento as TraspasoEnviadoEvent));
  }

  async manejarRemito(evento: RemitoEmitidoEvent): Promise<void> {
    // Los eventos de antes del 24-10-2026 no traen las líneas: esas guías ya salieron internas.
    if (!evento.lineas) return;
    await this.guia(
      { clase: 'venta', origenId: evento.aggregateId, clienteId: evento.clienteId, lineas: evento.lineas },
      `la guía N° ${evento.numero}`,
      evento.occurredOn,
    );
  }

  async manejarTraspaso(evento: TraspasoEnviadoEvent): Promise<void> {
    if (!evento.guia) return;
    const guia = evento.guia;
    const emitir = () => this.guia(
      {
        clase: 'traslado',
        origenId: evento.aggregateId,
        destino: guia.destino,
        lineas: guia.lineas.map((l) => ({ descripcion: l.descripcion, cantidad: l.cantidad })),
      },
      `el traspaso N° ${evento.numero}`,
      evento.occurredOn,
    );
    // LA GUÍA SALE DEL LOCAL DE ORIGEN, no del que tiene abierto quien envía.
    // El emisor (código de sucursal y dirección de origen) se arma con el
    // local activo: un administrador parado en el local que recibe, o en
    // "Todos los locales", sacaba la guía con la dirección del destino o de la
    // casa matriz.
    await (evento.origenId ? SucursalContext.runEn(evento.origenId, emitir) : emitir());
  }

  private async guia(guia: GuiaPorEmitir, cual: string, cuando: Date | string): Promise<void> {
    try {
      // El momento en que salió la mercadería, no el de este reintento.
      const resultado = await this.emitir.execute(guia, new Date(cuando));
      if (resultado.electronica) {
        this.logger.log(`Guía de despacho electrónica N° ${resultado.folio} para ${cual}.`);
      } else {
        this.logger.log(`${cual} sale con guía interna (${resultado.motivo}).`);
      }
    } catch (error) {
      this.logger.error(`Falló la guía electrónica de ${cual}`, error instanceof Error ? error.stack : error);
      throw error;
    }
  }
}
