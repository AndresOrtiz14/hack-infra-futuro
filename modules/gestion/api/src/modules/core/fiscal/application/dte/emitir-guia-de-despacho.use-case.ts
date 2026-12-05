import { CafRepository } from '../../domain/repositories/caf.repository';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { EmisionDelNegocioPort } from '../../domain/ports/emision-del-negocio.port';
import { ReceptorDeLaGuiaPort } from '../../domain/ports/receptor-de-la-guia.port';
import { ExencionDeLosProductosPort } from '../../domain/ports/exencion-de-los-productos.port';
import { DatosDteOrigen } from '../../domain/datos-dte-origen';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import {
  guiaDeTrasladoInterno,
  guiaDeVenta,
  LineaDeGuia,
  LocalDeLaGuia,
  MAXIMO_DE_LINEAS_EN_LA_GUIA,
  MotivoDeGuiaInterna,
} from '../../domain/guia-de-despacho';
import { EmitirDteParaVentaUseCase } from './emitir-dte-para-venta.use-case';

/** Por qué la guía salió interna, para el registro y para quien la mire. */
export type MotivoInterna = MotivoDeGuiaInterna | 'emision_apagada' | 'sin_folios';

export type ResultadoDeLaGuia =
  | { electronica: true; dteId: string; folio: number }
  | { electronica: false; motivo: MotivoInterna };

export type GuiaPorEmitir =
  | {
      clase: 'venta';
      /** El remito: la guía queda atada a él para buscarla después. */
      origenId: string;
      clienteId: string;
      /** `productoId` para saber si va sin IVA; los eventos de antes no lo traen. */
      lineas: Array<LineaDeGuia & { productoId?: string | null }>;
    }
  | {
      clase: 'traslado';
      /** El traspaso. */
      origenId: string;
      destino: LocalDeLaGuia;
      lineas: Array<{ descripcion: string; cantidad: number }>;
    };

/**
 * EMITE LA GUÍA DE DESPACHO ELECTRÓNICA (DTE 52) DE UN DESPACHO O UN TRASPASO,
 * O LA DEJA INTERNA (24-10-2026).
 *
 * Va al SII solo si se cumplen las tres cosas, en este orden:
 *
 *  1. el negocio tiene encendida la emisión electrónica;
 *  2. tiene folios de guía de despacho (tipo 52) cargados y vigentes;
 *  3. la guía se puede emitir: en la de venta, el cliente tiene RUT y razón
 *     social y todo va con precio (ver `guiaDeVenta`).
 *
 * Si falta algo NO es un error: la guía sigue siendo la interna de siempre, el
 * stock ya bajó y la mercadería sale igual. Lanzar acá haría que el buzón
 * reintentara para siempre algo que no puede salir bien. Lo que falta lo dice
 * la pantalla (`ConsultarGuiaElectronicaUseCase`).
 *
 * El folio, el timbre, la firma, el sobre y el envío son los de la factura:
 * esto termina en `EmitirDteParaVentaUseCase`, que además no emite dos veces
 * para el mismo origen.
 */
export class EmitirGuiaDeDespachoUseCase {
  constructor(
    private readonly emitirDte: EmitirDteParaVentaUseCase,
    private readonly cafs: CafRepository,
    private readonly emisor: DatosEmisorPort,
    private readonly receptores: ReceptorDeLaGuiaPort,
    private readonly emision: EmisionDelNegocioPort,
    /** Opcional: sin él todo va con IVA, como hasta el 24-10-2026. */
    private readonly exencion?: ExencionDeLosProductosPort,
  ) {}

  async execute(guia: GuiaPorEmitir, ahora: Date): Promise<ResultadoDeLaGuia> {
    if (!(await this.emision.estaEncendida())) {
      return { electronica: false, motivo: 'emision_apagada' };
    }
    if ((await this.cafs.cafVigentePara(TipoDte.GUIA_DESPACHO, ahora)) === null) {
      return { electronica: false, motivo: 'sin_folios' };
    }

    let datos: Omit<DatosDteOrigen, 'emisor'>;
    if (guia.clase === 'venta') {
      const armada = guiaDeVenta(await this.receptores.delCliente(guia.clienteId), await this.conSuTasa(guia.lineas), ahora);
      if ('interna' in armada) {
        return { electronica: false, motivo: armada.interna };
      }
      datos = armada;
    } else {
      // El traslado con más de 60 renglones tampoco lo acepta el SII (01-12-2026).
      if (guia.lineas.length > MAXIMO_DE_LINEAS_EN_LA_GUIA) {
        return { electronica: false, motivo: 'demasiadas_lineas' };
      }
      // En el traslado interno el receptor es el propio negocio.
      datos = guiaDeTrasladoInterno(await this.emisor.obtenerEmisor(), guia.destino, guia.lineas, ahora);
    }

    const salida = await this.emitirDte.execute({
      documentoOrigenId: guia.origenId,
      tipoDteCodigo: TipoDte.GUIA_DESPACHO.codigo,
      // El emisor lo pone el caso de uso, con el local desde el que sale.
      datosOrigen: datos as DatosDteOrigen,
      hoy: ahora,
    });
    return { electronica: true, dteId: salida.dteId, folio: salida.folio };
  }

  /**
   * LA TASA DE CADA PRODUCTO, la misma con que se va a facturar: el despacho
   * no la guarda, y sin esto la guía de los huevos salía con IVA.
   */
  private async conSuTasa(lineas: Array<LineaDeGuia & { productoId?: string | null }>): Promise<LineaDeGuia[]> {
    const ids = lineas.map((l) => l.productoId).filter((id): id is string => typeof id === 'string' && id !== '');
    const exentos = this.exencion !== undefined && ids.length > 0 ? await this.exencion.exentos(ids) : new Set<string>();
    return lineas.map((l) => ({
      descripcion: l.descripcion,
      cantidad: l.cantidad,
      precioUnitarioBruto: l.precioUnitarioBruto,
      ...(l.productoId && exentos.has(l.productoId) ? { exenta: true } : {}),
    }));
  }
}
