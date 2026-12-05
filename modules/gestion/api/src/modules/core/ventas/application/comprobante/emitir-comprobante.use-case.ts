import { EventPublisher } from '@shared/application/event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { ReceptorFiscal } from '../../domain/value-objects/receptor-fiscal.vo';
import {
  ComprobanteNoEncontradoException,
  FiarSinClienteException,
  FiadoApagadoException,
  TopeDeFiadoSuperadoException,
  FiadoNoOtorgadoException,
  MinimoDeVentaNoAlcanzadoException,
  ProductoApagadoEnEsteLocalException,
  RazonSocialIlegibleParaElSiiException,
} from '../../ventas.exceptions';
import { CupoDeFiadoPort } from '../ports/cupo-de-fiado.port';
import { VentaFiadaSinPermiso } from '../../domain/events/venta-fiada-sin-permiso.event';
import { MinimoDeVentaPort } from '../ports/minimo-de-venta.port';
import { ProductoApagadoEnElLocalPort } from '../ports/producto-apagado-en-el-local.port';
import { ConsumidorFinalPort } from '../ports/consumidor-final.port';
import { UMBRAL_BOLETA_NOMINATIVA_CLP_POR_DEFECTO } from '../../domain/entities/comprobante-venta.entity';
import { ConsultaFiscalReceptorPort } from '../ports/consulta-fiscal-receptor.port';
import { Rut } from '@shared/domain/value-objects/rut.vo';

/**
 * Lee de env el umbral CLP desde el cual una boleta exige receptor
 * identificado (Resolución Ex. SII N°44/2025, ver el default en
 * `UMBRAL_BOLETA_NOMINATIVA_CLP_POR_DEFECTO`). Configurable porque 135 UF
 * varía día a día y el valor en pesos que hoy corresponde puede necesitar
 * ajuste manual sin tocar código.
 */
export function umbralBoletaNominativaDesdeEnv(env: NodeJS.ProcessEnv = process.env): number {
  const valor = Number(env.UMBRAL_BOLETA_NOMINATIVA_CLP);
  return Number.isFinite(valor) && valor > 0 ? valor : UMBRAL_BOLETA_NOMINATIVA_CLP_POR_DEFECTO;
}

export interface EmitirComprobanteInput {
  documentoId: string;
  /**
   * Cuándo se hizo la venta, si no fue recién (30-10-2026). Lo pasa SOLO la
   * venta de la caja instalada, que vende sin internet y sube después, con la
   * hora ya corregida por el desfase del reloj de ese computador. Sin esto,
   * ahora: es lo que hace el mostrador de siempre. Si el documento ya estaba
   * emitido no cambia nada: el reintento devuelve el que salió.
   */
  fechaEmision?: Date;
  /**
   * La boleta ya salió impresa con un folio de la caja instalada (01-12-2026).
   * Su folio ya está en manos del cliente: el mínimo de compra, lo apagado en
   * el local y el tope de fiado no la vuelven a juzgar, igual que al documento
   * que ya tiene correlativo. Rechazarla dejaba el folio pegado a un borrador
   * que nunca llegaba al SII, y cada reintento fallaba igual.
   */
  yaImpresa?: boolean;
}

export interface EmitirComprobanteOutput {
  correlativo: number;
}

/**
 * Emite un comprobante comercial. Valida reglas de negocio (tiene líneas,
 * está en borrador, y si es boleta de monto alto exige receptor
 * identificado), obtiene el número correlativo y publica el evento.
 */
export class EmitirComprobanteUseCase {
  constructor(
    private readonly comprobantes: ComprobanteVentaRepository,
    private readonly eventPublisher: EventPublisher,
    private readonly consultaFiscal: ConsultaFiscalReceptorPort,
    private readonly umbralBoletaNominativaClp: number = UMBRAL_BOLETA_NOMINATIVA_CLP_POR_DEFECTO,
    /**
     * Opcional por la misma razón: un negocio que no fía no lo necesita, y sin
     * tope cargado se comporta exactamente como antes.
     */
    private readonly cupoDeFiado?: CupoDeFiadoPort,
    /**
     * Opcional también: sin mínimos cargados se comporta exactamente como
     * antes, que es el caso de todos los rubros menos la bodega.
     */
    private readonly minimoDeVenta?: MinimoDeVentaPort,
    /** Opcional también: sin él no se mira si el producto está apagado en el local. */
    private readonly apagados?: ProductoApagadoEnElLocalPort,
    /** Opcional también: sin él no se mira si la venta a crédito es al Consumidor final. */
    private readonly consumidorFinal?: ConsumidorFinalPort,
  ) {}

  async execute(input: EmitirComprobanteInput): Promise<EmitirComprobanteOutput> {
    const comprobanteId = UniqueEntityId.desde(input.documentoId);
    const comprobante = await this.comprobantes.buscarPorId(comprobanteId);

    if (!comprobante) {
      throw new ComprobanteNoEncontradoException(comprobanteId.toString());
    }

    // AL CONSUMIDOR FINAL NO SE LE FÍA (#4, 29-11-2026), también antes del
    // correlativo. No tiene tope, así que el tope no la frenaba, y su cuenta
    // la esconde Fiado. El documento que ya salió no se vuelve a juzgar.
    if (
      this.consumidorFinal !== undefined &&
      comprobante.correlativo === null &&
      comprobante.formaPago.valor === 'credito' &&
      (await this.consumidorFinal.idDelNegocio()) === comprobante.clienteId.toString()
    ) {
      throw new FiarSinClienteException();
    }

    // EL MÍNIMO DE COMPRA se comprueba ANTES de tomar el correlativo: un
    // documento rechazado no puede consumir un número de la secuencia, porque
    // ese salto después hay que explicárselo al SII.
    const yaImpresa = input.yaImpresa === true;
    if (this.minimoDeVenta !== undefined && !yaImpresa) {
      const minimo = await this.minimoDeVenta.verificar(
        comprobante.lineas.map((l) => ({
          productoId: l.productoId?.toString() ?? null,
          cantidad: l.cantidad,
        })),
      );
      if (!minimo.permitido) {
        throw new MinimoDeVentaNoAlcanzadoException(minimo.mensaje);
      }
    }

    // LO APAGADO EN ESTE LOCAL no se vende (revisión del 24-10), también antes
    // del correlativo. El documento que ya salió no se vuelve a juzgar: el
    // doble Cobrar tiene que devolver el número que ya está impreso.
    if (this.apagados !== undefined && comprobante.correlativo === null && !yaImpresa) {
      const ids = comprobante.lineas.flatMap((l) => (l.productoId === null ? [] : [l.productoId.toString()]));
      const [apagado] = ids.length === 0 ? [] : await this.apagados.apagados(ids);
      if (apagado !== undefined) throw new ProductoApagadoEnEsteLocalException(apagado);
    }

    // FIAR PIDE EL PERMISO DE FIADO DE LA PERSONA (02-12-2026), no solo que el
    // negocio lo tenga: una cajera sin Fiado fiaba por la API. Antes del cupo,
    // para no dejar una reserva. La venta de la caja instalada (la única que
    // trae `fechaEmision`) ya se hizo y no se rechaza: se emite, queda en la
    // bitácora y avisa al administrador (`venta.fiada-sin-permiso`), como R2.4
    // y H4. El documento que ya salió no se vuelve a juzgar.
    const fiadaSinPermiso =
      this.cupoDeFiado?.laPersonaPuedeFiar !== undefined &&
      comprobante.correlativo === null &&
      comprobante.formaPago.valor === 'credito' &&
      !(await this.cupoDeFiado.laPersonaPuedeFiar());
    if (fiadaSinPermiso && input.fechaEmision === undefined) throw new FiadoNoOtorgadoException();

    // EL TOPE DE FIADO, también antes del correlativo.
    //
    // Solo sobre las ventas A CRÉDITO: al contado la plata entra en el momento
    // y la deuda del cliente no cambia. El tope no es una prohibición, es el
    // momento en que alguien mira antes de seguir fiando; para fiarle igual, el
    // dueño le sube el tope, que queda registrado como decisión suya.
    //
    // Y NO se vuelve a verificar un comprobante YA emitido. `verificar` dejó de
    // ser una lectura: ESCRIBE una reserva de cupo, y corre antes de la guarda
    // de idempotencia de `emitirConCorrelativo` (que relee bajo candado y
    // devuelve el número que ya salió). En el doble Cobrar del mostrador sobre
    // una venta fiada, el segundo toque volvía a pasar por acá: dejaba una
    // reserva que ningún cargo iba a consumir —el cupo del cliente estrangulado
    // por ese monto— o, si la deuda quedaba justa, rebotaba con "tope superado"
    // pidiendo el número que ya estaba impreso en el ticket. La reserva lleva
    // además el id del comprobante, que es la garantía de verdad (esta lectura
    // no tiene candado); esto se salta el trabajo inútil.
    const yaEmitido = comprobante.correlativo !== null || yaImpresa;
    if (this.cupoDeFiado !== undefined && !yaEmitido && comprobante.formaPago.valor === 'credito') {
      const cupo = await this.cupoDeFiado.verificar(
        comprobante.clienteId.toString(),
        comprobante.totales().total.pesos,
        comprobanteId.toString(),
      );
      if (!cupo.permitido) {
        // Con Fiado apagado no hay tope que subir: no se fía (#79, 29-11-2026).
        throw cupo.fiadoApagado === true
          ? new FiadoApagadoException(cupo.mensaje)
          : new TopeDeFiadoSuperadoException(cupo.mensaje);
      }
    }

    // Consultar datos fiscales al módulo de clientes
    const datosFiscales = await this.consultaFiscal.consultar(comprobante.clienteId.toString());
    
    let receptor: ReceptorFiscal;
    if (!datosFiscales || !datosFiscales.rut) {
      receptor = ReceptorFiscal.consumidorFinal();
    } else {
      receptor = ReceptorFiscal.crear({
        rut: Rut.crear(datosFiscales.rut),
        razonSocial: datosFiscales.razonSocial,
        giro: datosFiscales.giro,
        direccion: datosFiscales.direccion,
        comuna: datosFiscales.comuna,
        ciudad: datosFiscales.ciudad,
      });
    }

    // LA FACTURA NO SALE SI EL SII NO PUEDE LEER EL NOMBRE DEL CLIENTE (F3.5,
    // 01-12-2026). Una razón social hecha solo de emojis o símbolos queda vacía
    // al pasarla a las letras que acepta el SII, y el timbre se rechaza con el
    // folio gastado. Se frena antes del correlativo. La boleta no lo necesita.
    if (comprobante.tipoDocumento.esFactura() && !yaEmitido && datosFiscales?.razonSocialAnteElSii === '') {
      throw new RazonSocialIlegibleParaElSiiException(datosFiscales.razonSocial);
    }

    // Track P2: el correlativo (RN-08) se lee y el comprobante se persiste dentro
    // de una sola sección crítica bloqueada por tenant+tipoDocumento (el adapter
    // real usa un advisory lock transaccional de Postgres) — dos emisiones
    // concurrentes del mismo tipo de documento nunca pueden leer el mismo máximo.
    //
    // P5: el id viaja para que el adapter RELEA el documento DENTRO del candado.
    // Si ya está emitido (el doble Cobrar del mostrador), devuelve el que quedó
    // con SU correlativo y el callback no corre: el reintento es un no-op que
    // responde el mismo número que salió impreso en el ticket.
    const comprobanteEmitido = await this.comprobantes.emitirConCorrelativo(
      comprobante.tipoDocumento,
      comprobanteId,
      (correlativo) => {
        comprobante.emitir(
          correlativo,
          receptor,
          input.fechaEmision ?? new Date(),
          this.umbralBoletaNominativaClp,
        );
        return comprobante;
      },
    );

    // Publicamos el evento `comprobante.emitido` recién después de persistir: solo se
    // publica lo que quedó guardado (convención del shared kernel, ver @shared/spec.md
    // RN-08 sobre AggregateRoot/pullDomainEvents — no confundir con RN-14 de este módulo,
    // que es sobre el receptor congelado al emitir).
    const emitidaAhora = comprobanteEmitido.pullDomainEvents();
    await this.eventPublisher.publish(emitidaAhora);
    // Solo la primera vez: el reintento que encontró la venta ya emitida no trae eventos.
    if (fiadaSinPermiso && emitidaAhora.length > 0) {
      await this.eventPublisher
        .publish([
          new VentaFiadaSinPermiso(
            comprobanteId.toString(),
            comprobante.clienteId.toString(),
            comprobante.tipoDocumento.codigo,
            comprobanteEmitido.correlativo as number,
            comprobante.totales().total.pesos,
          ),
        ])
        // La venta ya quedó: un aviso que falla no la deshace.
        .catch(() => undefined);
    }

    return { correlativo: comprobanteEmitido.correlativo as number };
  }
}
