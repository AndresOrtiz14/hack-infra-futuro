import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { NotaCreditoRepository } from '../../domain/repositories/nota-credito.repository';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { ReceptorFiscal } from '../../domain/value-objects/receptor-fiscal.vo';
import { ReferenciaComprobante } from '../../domain/snapshot-fiscal';
import { revisarElIvaDeLaNota } from './iva-de-la-nota';
import { FoliosDeNotaDeCreditoPort } from '../ports/folios-de-nota-de-credito.port';
import { loQueVuelveAlStock } from './lo-que-vuelve-al-stock';
import {
  NotaCreditoNoEncontradaException,
  ComprobanteNoEncontradoException,
  ComprobanteNoEmitidoException,
  NotaCreditoSinFoliosException,
} from '../../ventas.exceptions';





export interface EmitirNotaCreditoInput {
  documentoId: string;
  /**
   * Si lo devuelto vuelve al estante (29-11-2026). `false`: vino roto o
   * vencido, y va a merma. Por defecto `true`, que es lo de siempre.
   */
  vuelveAlEstante?: boolean;
}

export interface EmitirNotaCreditoOutput {
  correlativo: number;
}

/**
 * Emite la nota de crédito. El dominio valida que lo acreditado (esta NC + las
 * previas ya emitidas) no exceda el total del comprobante original.
 */
export class EmitirNotaCreditoUseCase {
  constructor(
    private readonly notas: NotaCreditoRepository,
    private readonly comprobantes: ComprobanteVentaRepository,
    private readonly publisher: EventPublisher,
    /** Opcional para no obligar a los tests de antes: sin él no se miran los folios. */
    private readonly folios?: FoliosDeNotaDeCreditoPort,
  ) {}

  async execute(input: EmitirNotaCreditoInput): Promise<EmitirNotaCreditoOutput> {
    const nota = await this.notas.buscarPorId(UniqueEntityId.desde(input.documentoId));
    if (nota == null) {
      throw new NotaCreditoNoEncontradaException(input.documentoId);
    }
    const comprobante = await this.comprobantes.buscarPorId(nota.comprobanteId);
    if (comprobante == null) {
      throw new ComprobanteNoEncontradoException(nota.comprobanteId.toString());
    }

    // RN-F1: contra un DTE hay que esperar el folio, porque la nota de crédito
    // 61 lo necesita como referencia obligatoria.
    //
    // El comprobante INTERNO queda afuera de esa regla, y no por comodidad: no
    // genera DTE, así que nunca va a estar "congelada" ni va a tener folio.
    // Exigírselo lo dejaba imposible de revertir PARA SIEMPRE — ni anular (solo
    // acepta borrador o rechazada) ni devolver. Un negocio que carga mal una
    // venta tiene que poder darla vuelta en SU stock y SU caja, emita quien
    // emita al SII. La nota de crédito interna repone stock y mueve la plata;
    // el módulo fiscal la ignora igual que al comprobante que referencia
    // (`comprobante-emitido.handler.ts`).
    const esInterno = comprobante.tipoDocumento.esTicket();
    if (!esInterno && (!comprobante.estado.esCongelada() || comprobante.folio === null)) {
      throw new ComprobanteNoEmitidoException(comprobante.id.toString(), comprobante.estado.codigo);
    }
    if (esInterno && !comprobante.estado.esEmitida()) {
      throw new ComprobanteNoEmitidoException(comprobante.id.toString(), comprobante.estado.codigo);
    }

    // SIN FOLIOS DE NOTA DE CRÉDITO NO SE EMITE (auditoría del 12-11): la nota
    // mueve la plata y el stock en el acto y el documento sale después, así
    // que sin folios 61 la plata salía y el SII seguía viendo la venta entera.
    // Solo la que va al SII (el interno no), y solo la que falta emitir: el
    // doble POST de una ya emitida contesta lo mismo de siempre.
    if (!esInterno && nota.estado.esBorrador() && this.folios && !(await this.folios.alcanzanParaEmitir())) {
      throw new NotaCreditoSinFoliosException();
    }

    // La NC reutiliza el receptor ya congelado del comprobante y lo referencia
    // (con folioOriginal).
    // El IVA de cada renglón, contra el de la venta, antes de gastar un número.
    revisarElIvaDeLaNota(nota.lineas, comprobante.lineas);

    const receptor = comprobante.receptor ?? ReceptorFiscal.consumidorFinal();
    const referencia: ReferenciaComprobante = {
      tipoDocumento: comprobante.tipoDocumento.codigo,
      folioOriginal: comprobante.folio,
      fecha: comprobante.fecha,
      codRef: nota.codRef.valor,
    };

    // Track F5: `yaAcreditado` + el correlativo se leen y la NC se persiste
    // dentro de UNA sección crítica bloqueada por `comprobanteId` (el adapter
    // real usa un advisory lock transaccional de Postgres) — así dos
    // emisiones de NC concurrentes contra el MISMO comprobante nunca pueden
    // ambas leer el mismo `yaAcreditado` y juntas exceder el tope (RN-12).
    // Si `nota.emitir(...)` lanza (excede el tope), la transacción entera se
    // revierte: no queda folio "gastado" ni fila a medio guardar.
    //
    // P5: el id de la nota viaja para que el adapter la RELEA dentro del
    // candado — el doble POST de emitir devuelve el mismo correlativo en vez
    // de tomar otro y volver a sumarla contra el tope.
    // LO QUE VUELVE AL STOCK, con tope por renglón: lo vendido menos lo que ya
    // devolvieron las otras notas de esta venta. "Ya devolvió" es lo mismo que
    // cuenta el tope de plata (RN-12c): toda nota que se emitió alguna vez,
    // también la que el SII rechazó o se anuló después, porque su mercadería
    // ya volvió y nada la saca.
    const otras = (await this.notas.listar(nota.comprobanteId)).filter(
      (n) => !n.id.equals(nota.id) && n.yaDevolvio(),
    );
    const alStock = loQueVuelveAlStock(
      nota.lineas,
      comprobante.lineas,
      otras.map((n) => n.lineas),
      input.vuelveAlEstante ?? true,
    );

    const notaEmitida = await this.notas.emitirConTope(nota.comprobanteId, nota.id, (yaAcreditado, correlativo) => {
      nota.emitir(correlativo, comprobante.totales().total, yaAcreditado, receptor, referencia, undefined, alStock);
      return nota;
    });

    await this.publisher.publish(notaEmitida.pullDomainEvents());
    return { correlativo: notaEmitida.correlativo as number };
  }
}
