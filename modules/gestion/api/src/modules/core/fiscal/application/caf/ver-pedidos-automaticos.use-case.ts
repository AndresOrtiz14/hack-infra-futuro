import {
  foliosDisponiblesPorTipo,
  PedidoAutomaticoDeFolios,
  ResultadoDelIntento,
} from '../../domain/entities/pedido-automatico-de-folios.entity';
import { PedidoAutomaticoDeFoliosRepository } from '../../domain/repositories/pedido-automatico-de-folios.repository';
import { CafRepository } from '../../domain/repositories/caf.repository';
import { ConsumoDeFoliosPort } from '../../domain/ports/consumo-de-folios.port';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';

/** El uso que se muestra al lado de la cantidad: con un mes a la vista se elige mejor cuánto pedir. */
const DIAS_DE_USO_MOSTRADOS = 30;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

export interface PedidoAutomaticoVisto {
  tipoDte: number;
  activo: boolean;
  cantidad: number;
  cadaDias: number;
  disponibles: number;
  usadosUltimos30Dias: number;
  proximaRevision: Date | null;
  detenido: boolean;
  fallosSeguidos: number;
  ultimoIntento: {
    en: Date;
    resultado: ResultadoDelIntento;
    desde: number | null;
    hasta: number | null;
    mensaje: string | null;
  } | null;
}

/**
 * LO QUE VE LA PANTALLA DEL PEDIDO AUTOMÁTICO: una entrada por cada tipo que
 * el negocio configuró o del que tiene algún CAF cargado, con lo que le queda y
 * lo que usó en el mes. Los no configurados salen apagados y con lo que propone
 * la pantalla (100 cada 7 días). Solo lee.
 */
export class VerPedidosAutomaticosUseCase {
  constructor(
    private readonly pedidos: PedidoAutomaticoDeFoliosRepository,
    private readonly cafs: CafRepository,
    private readonly consumo: ConsumoDeFoliosPort,
  ) {}

  async execute(ahora: Date): Promise<{ pedidos: PedidoAutomaticoVisto[] }> {
    const configurados = await this.pedidos.listar();
    const cafs = await this.cafs.listar();
    const disponibles = foliosDisponiblesPorTipo(cafs, ahora);
    const usados = await this.usadosEnElMes(ahora);

    const porTipo = new Map(configurados.map((pedido) => [pedido.tipoDte, pedido]));
    const tipos = new Set([...porTipo.keys(), ...cafs.map((caf) => caf.tipoDte.codigo)]);
    return {
      pedidos: [...tipos]
        .sort((a, b) => a - b)
        .map((tipo) =>
          visto(porTipo.get(tipo) ?? PedidoAutomaticoDeFolios.nuevo(tipo), disponibles.get(tipo) ?? 0, usados.get(tipo) ?? 0),
        ),
    };
  }

  /** La entrada de un solo tipo, exista o no: es lo que devuelve guardar. */
  async deUnTipo(tipoDte: number, ahora: Date): Promise<PedidoAutomaticoVisto> {
    const tipo = TipoDte.desdeCodigo(tipoDte).codigo;
    const pedido = (await this.pedidos.buscar(tipo)) ?? PedidoAutomaticoDeFolios.nuevo(tipo);
    const disponibles = foliosDisponiblesPorTipo(await this.cafs.listar(), ahora);
    const usados = await this.usadosEnElMes(ahora);
    return visto(pedido, disponibles.get(tipo) ?? 0, usados.get(tipo) ?? 0);
  }

  private usadosEnElMes(ahora: Date): Promise<Map<number, number>> {
    return this.consumo.foliosUsadosDesde(new Date(ahora.getTime() - DIAS_DE_USO_MOSTRADOS * MS_POR_DIA));
  }
}

function visto(pedido: PedidoAutomaticoDeFolios, disponibles: number, usadosUltimos30Dias: number): PedidoAutomaticoVisto {
  return {
    tipoDte: pedido.tipoDte,
    activo: pedido.activo,
    cantidad: pedido.cantidad,
    cadaDias: pedido.cadaDias,
    disponibles,
    usadosUltimos30Dias,
    proximaRevision: pedido.proximaRevision,
    detenido: pedido.detenido,
    fallosSeguidos: pedido.fallosSeguidos,
    ultimoIntento: pedido.ultimoIntento,
  };
}
