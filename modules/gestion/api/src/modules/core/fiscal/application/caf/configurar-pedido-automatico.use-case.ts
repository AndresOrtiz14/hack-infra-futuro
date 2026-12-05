import { PedidoAutomaticoDeFolios } from '../../domain/entities/pedido-automatico-de-folios.entity';
import { PedidoAutomaticoDeFoliosRepository } from '../../domain/repositories/pedido-automatico-de-folios.repository';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';

export interface ConfigurarPedidoAutomaticoInput {
  tipoDte: number;
  activo: boolean;
  cantidad: number;
  cadaDias: number;
}

/**
 * El dueño elige, por tipo de documento, si el sistema le pide folios al SII
 * solo, cuántos cada vez y cada cuántos días revisar. Guardar pone los fallos
 * en cero, que es lo que destraba un pedido detenido.
 */
export class ConfigurarPedidoAutomaticoUseCase {
  constructor(private readonly pedidos: PedidoAutomaticoDeFoliosRepository) {}

  async execute(input: ConfigurarPedidoAutomaticoInput, ahora: Date): Promise<void> {
    const tipoDte = TipoDte.desdeCodigo(input.tipoDte).codigo;
    const pedido = (await this.pedidos.buscar(tipoDte)) ?? PedidoAutomaticoDeFolios.nuevo(tipoDte);
    pedido.configurar({ activo: input.activo, cantidad: input.cantidad, cadaDias: input.cadaDias }, ahora);
    await this.pedidos.guardarConfiguracion(pedido);
  }
}
