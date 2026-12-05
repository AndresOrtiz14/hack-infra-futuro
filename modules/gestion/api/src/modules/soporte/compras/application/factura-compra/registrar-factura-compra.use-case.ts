import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { EventPublisher } from '@shared/application/event-publisher';
import { LineaCompra } from '../../domain/entities/linea-compra.entity';
import { FacturaCompra } from '../../domain/entities/factura-compra.entity';
import { EmparejamientoRepository } from '../../domain/repositories/emparejamiento.repository';
import { normalizarTextoDeFactura } from '../../domain/texto-de-factura';
import { FacturaCompraRepository } from '../../domain/repositories/factura-compra.repository';
import { TipoDocumentoCompra } from '../../domain/value-objects/tipo-documento-compra.vo';
import { TotalesCompra } from '../../domain/value-objects/totales-compra.vo';
import {
  ClaveDeCompraUsadaException,
  FacturaCompraRepetidaException,
  FacturaDeLaNotaNoValidaException,
  PresentacionDeLaCompraNoExisteException,
} from '../../compras.exceptions';
import { PresentacionesParaComprasPort } from '../ports/presentaciones-para-compras.port';
import type { CodigoIla } from '@shared/domain/impuesto-a-las-bebidas';
import type { CorreccionIla, IlaPorCodigo } from '../../domain/impuesto-a-las-bebidas-de-la-compra';

export interface ArticuloCompraInput {
  productoId: string;
  descripcion: string;
  cantidad: number;
  /** Precio unitario neto en CLP entero. */
  precioUnitario: number;
  /** Código de IVA chileno: '19' o '0'. */
  tasaIva: string;
  /** Lo que se tiró al abrir el cajón. Se paga igual y sale como merma. */
  descartado?: number;
  /** `true` si `cantidad` viene en bultos ("2 sacos") y no en la unidad de venta. */
  enBultos?: boolean;
  /** En qué presentación del producto viene (la caja de 24). Implica `enBultos`. */
  presentacionId?: string | null;
  /** El impuesto adicional que es costo, en pesos, del renglón entero. Solo lo trae el XML. */
  impuestoAdicional?: number;
  /**
   * El impuesto a las bebidas que paga el producto ('24', '25'...). A mano lo
   * manda la pantalla con el código de la ficha, y el monto lo calcula el
   * servidor; desde el XML es el `CodImpAdic` del renglón.
   */
  codigoIla?: CodigoIla | null;
}

export interface RegistrarFacturaCompraInput {
  /**
   * El id de ESTE intento, derivado de la clave que manda la pantalla
   * (`idDelIntento('compra', clave)`). Dos llamadas con el mismo id son la
   * misma compra: la segunda no registra nada y devuelve la primera. Sin él,
   * se sortea uno como siempre.
   */
  id?: string;
  proveedorId: string;
  fecha: Date;
  /** Obligatorio solo cuando es factura: la feria no siempre trae número. */
  numeroDocumento?: string | null;
  items: ArticuloCompraInput[];
  /** 'factura' (por defecto) | 'boleta' | 'sin_documento'. */
  tipoDocumento?: string;
  /**
   * Los totales que declara el XML del proveedor. Solo los manda la carga
   * desde el XML; la pantalla de carga a mano no, y ahí se derivan.
   */
  totalesDelDocumento?: { neto: number; iva: number; otrosImpuestos: number; total: number };
  /** El impuesto a las bebidas por código que declara el XML. Solo con `totalesDelDocumento`. */
  ilaPorCodigo?: IlaPorCodigo[];
  /**
   * A mano: el total de un código corregido para que calce con el papel del
   * proveedor, que redondea a su manera.
   */
  correccionesIla?: CorreccionIla[];
  /** Hasta cuándo hay para pagarla (del XML, o anotada a mano). */
  fechaVencimiento?: Date | null;
  /** Solo la nota de crédito: la factura que corrige (su deuda se rebaja). */
  facturaReferenciaId?: string | null;
  /** Solo la nota de crédito: la mercadería volvió al proveedor y sale del stock. */
  devuelveMercaderia?: boolean;
}

export interface RegistrarFacturaCompraOutput {
  id: string;
  neto: number;
  iva: number;
  /** El impuesto a las bebidas, aparte del neto y el IVA. */
  otrosImpuestos: number;
  total: number;
  /** Si esta compra va al registro de compras del SII. */
  daCreditoFiscal: boolean;
  /**
   * Solo la nota de crédito: cuánto le rebajó a la deuda de la factura que
   * corrige. Menos que el total = la factura ya estaba pagada (o se debía
   * menos): el resto lo tiene que devolver o descontar el proveedor.
   */
  rebajadoDeLaFactura?: number;
}

export class RegistrarFacturaCompraUseCase {
  constructor(
    private readonly facturas: FacturaCompraRepository,
    private readonly publisher: EventPublisher,
    /**
     * Opcional: sin él la factura se registra igual, solo que el sistema no
     * aprende cómo llama ese proveedor a cada producto.
     */
    private readonly emparejamientos?: EmparejamientoRepository,
    /** Opcional: sin él no se revisa que la presentación de cada línea exista. */
    private readonly presentaciones?: PresentacionesParaComprasPort,
  ) {}

  async execute(input: RegistrarFacturaCompraInput): Promise<RegistrarFacturaCompraOutput> {
    await this.asegurarQueLasPresentacionesExisten(input.items);
    const items = input.items.map((item) =>
      LineaCompra.crear({
        productoId: UniqueEntityId.desde(item.productoId),
        descripcion: item.descripcion,
        cantidad: item.cantidad,
        precioUnitario: Money.desdePesos(item.precioUnitario),
        tasaIva: TasaIva.desdeCodigo(item.tasaIva),
        descartado: item.descartado,
        enBultos: item.enBultos,
        presentacionId: item.presentacionId ?? null,
        impuestoAdicional:
          item.impuestoAdicional === undefined ? undefined : Money.desdePesos(item.impuestoAdicional),
        codigoIla: item.codigoIla ?? null,
      }),
    );
    const factura = FacturaCompra.crear({
      id: input.id ? UniqueEntityId.desde(input.id) : undefined,
      proveedorId: UniqueEntityId.desde(input.proveedorId),
      fecha: input.fecha,
      numeroDocumento: input.numeroDocumento,
      tipoDocumento:
        input.tipoDocumento === undefined
          ? undefined
          : TipoDocumentoCompra.desdeCodigo(input.tipoDocumento),
      items,
      totalesDelDocumento:
        input.totalesDelDocumento === undefined
          ? null
          : TotalesCompra.delDocumento(input.totalesDelDocumento),
      ilaPorCodigo: input.ilaPorCodigo,
      correccionesIla: input.correccionesIla,
      fechaVencimiento: input.fechaVencimiento ?? null,
      facturaReferenciaId: input.facturaReferenciaId ? UniqueEntityId.desde(input.facturaReferenciaId) : null,
      devuelveMercaderia: input.devuelveMercaderia,
    });
    // ¿ESTE INTENTO YA SE CARGÓ? (revisión del 28-11-2026). La compra sin
    // número no tiene nada que la distinga de su reintento: con la señal
    // cortada, apretar de nuevo dejaba la mercadería dos veces en el stock,
    // el costo promediado dos veces y la deuda doble. Con la clave del intento
    // el id es el mismo, y el reintento encuentra la que ya está. Se pregunta
    // antes que todo: la nota que ya rebajó su factura no la rebaja de nuevo.
    if (input.id) {
      const previa = await this.facturas.buscarPorId(factura.id);
      if (previa !== null) return this.respuestaDelPrevio(previa, factura);
    }
    const corregida = await this.facturaQueCorrige(factura);
    await this.asegurarQueNoEstaCargada(factura);
    // LA NOTA DE CRÉDITO REBAJA LA DEUDA de la factura que corrige, en la MISMA
    // transacción que guarda la nota y con la factura tomada (re-auditoría del
    // 19-10). Antes se guardaba aparte la copia leída al principio: un abono
    // que entrara en el medio se perdía, y si fallaba, la nota quedaba sin
    // rebajar nada.
    let rebajadoDeLaFactura: number | undefined;
    if (corregida !== null) {
      const hecho = await this.facturas.guardarNotaYRebajar(factura, corregida.id, (aRebajar) => {
        // Se vuelve a mirar con la fila tomada: la pudieron anular recién.
        if (aRebajar.estado.esAnulada()) throw new FacturaDeLaNotaNoValidaException('anulada');
        return aRebajar.rebajarConNotaDeCredito(factura.id.toString(), factura.totales.total, factura.fecha).pesos;
      });
      if (hecho === null) throw new FacturaDeLaNotaNoValidaException('no-existe');
      rebajadoDeLaFactura = hecho.resultado;
      await this.publisher.publish([...factura.pullDomainEvents(), ...hecho.factura.pullDomainEvents()]);
    } else {
      await this.facturas.guardar(factura);
      await this.publisher.publish(factura.pullDomainEvents());
    }

    await this.aprenderComoFacturaEsteProveedor(factura);
    
    const totales = factura.totales;
    return {
      id: factura.id.toString(),
      neto: totales.neto.pesos,
      iva: totales.iva.pesos,
      otrosImpuestos: totales.otrosImpuestos.pesos,
      total: totales.total.pesos,
      daCreditoFiscal: factura.daCreditoFiscal(),
      ...(rebajadoDeLaFactura !== undefined ? { rebajadoDeLaFactura } : {}),
    };
  }

  /**
   * La respuesta del reintento: la compra que ya estaba. Tiene que SER la misma
   * (mismo proveedor, mismo papel y mismo total); si no, la pantalla se quedó
   * con una clave vieja. Y una anulada no se devuelve como si estuviera cargada.
   */
  private respuestaDelPrevio(previa: FacturaCompra, pedida: FacturaCompra): RegistrarFacturaCompraOutput {
    if (previa.estado.esAnulada()) throw new ClaveDeCompraUsadaException('anulada');
    const esLaMisma =
      previa.proveedorId.equals(pedida.proveedorId) &&
      previa.tipoDocumento.codigo === pedida.tipoDocumento.codigo &&
      previa.totales.total.pesos === pedida.totales.total.pesos;
    if (!esLaMisma) throw new ClaveDeCompraUsadaException('otra-compra');
    const totales = previa.totales;
    return {
      id: previa.id.toString(),
      neto: totales.neto.pesos,
      iva: totales.iva.pesos,
      otrosImpuestos: totales.otrosImpuestos.pesos,
      total: totales.total.pesos,
      daCreditoFiscal: previa.daCreditoFiscal(),
    };
  }

  /**
   * LA PRESENTACIÓN DE CADA LÍNEA TIENE QUE SER DE SU PRODUCTO (revisión del
   * 24-10). Diez "cajas de 24" con el id de una caja que ya no está entraban
   * como diez latas, y el costo de la lata quedaba 24 veces el verdadero. Se
   * rechaza antes de guardar nada, con lo que hay que hacer. El producto que no
   * existe no se juzga acá: eso lo dice la ficha de stock al recibir.
   */
  private async asegurarQueLasPresentacionesExisten(items: ArticuloCompraInput[]): Promise<void> {
    if (this.presentaciones === undefined) return;
    const conPresentacion = items.filter((i) => (i.presentacionId ?? null) !== null);
    if (conPresentacion.length === 0) return;
    const deCadaProducto = await this.presentaciones.presentacionesDe(conPresentacion.map((i) => i.productoId));
    for (const item of conPresentacion) {
      const producto = deCadaProducto.get(item.productoId);
      if (producto === undefined) continue;
      if (!producto.presentaciones.includes(item.presentacionId as string)) {
        throw new PresentacionDeLaCompraNoExisteException(producto.nombre);
      }
    }
  }

  /** La factura que corrige la nota de crédito, comprobada. `null` si no es nota o no trae factura. */
  private async facturaQueCorrige(nota: FacturaCompra): Promise<FacturaCompra | null> {
    if (!nota.esNotaDeCredito() || nota.facturaReferenciaId === null) return null;
    const factura = await this.facturas.buscarPorId(nota.facturaReferenciaId);
    if (factura === null) throw new FacturaDeLaNotaNoValidaException('no-existe');
    if (!factura.proveedorId.equals(nota.proveedorId)) throw new FacturaDeLaNotaNoValidaException('otro-proveedor');
    if (factura.esNotaDeCredito()) throw new FacturaDeLaNotaNoValidaException('es-nota');
    if (factura.estado.esAnulada()) throw new FacturaDeLaNotaNoValidaException('anulada');
    return factura;
  }

  /**
   * RN-02: ESA FACTURA YA ESTÁ CARGADA.
   *
   * Se pregunta antes de guardar para contestar con el número y qué hacer, en
   * vez del error del sistema que salía cuando el índice único de la base
   * rechazaba la segunda carga. El índice sigue ahí para cuando dos personas
   * cargan el mismo papel a la vez, y el filtro HTTP también lo cuenta.
   *
   * Sin número no hay nada que comparar: dos compras sin papel al mismo puesto
   * de la feria el mismo día son dos compras. Y el tipo de papel cuenta: la
   * boleta 100 y la factura 100 del mismo proveedor son dos papeles.
   */
  private async asegurarQueNoEstaCargada(factura: FacturaCompra): Promise<void> {
    if (factura.numeroDocumento === null) return;
    const yaCargada = await this.facturas.existeVigenteConNumero(
      factura.proveedorId,
      factura.tipoDocumento.codigo,
      factura.numeroDocumento,
    );
    if (yaCargada) {
      throw new FacturaCompraRepetidaException(
        factura.numeroDocumento,
        factura.tipoDocumento.codigo,
      );
    }
  }

  /**
   * CÓMO LLAMA ESTE PROVEEDOR A CADA PRODUCTO TUYO.
   *
   * El proveedor factura "QUESO GAUDA LAMINADO X 1KG" y en el catálogo el
   * producto se llama "Queso". Emparejarlos se rehacía en CADA factura: veinte
   * renglones, veinte búsquedas en un catálogo de ochocientos productos, todas
   * las semanas. Ahí es donde se abandona el sistema y se vuelve al cuaderno.
   *
   * SE APRENDE DE LO QUE LA PERSONA YA HIZO, sin pedirle nada extra: acaba de
   * emparejar esos renglones a mano para cargar la factura, y eso es
   * exactamente lo que hay que recordar.
   *
   * NO FALLA HACIA AFUERA. La factura ya está registrada y la deuda con el
   * proveedor es real: perderla por no poder anotar una ayuda de tipeo sería
   * cambiar algo importante por algo cómodo.
   */
  private async aprenderComoFacturaEsteProveedor(factura: FacturaCompra): Promise<void> {
    if (this.emparejamientos === undefined) return;
    for (const linea of factura.items) {
      const texto = normalizarTextoDeFactura(linea.descripcion);
      // Un renglón sin texto propio no enseña nada, y el genérico que pone la
      // pantalla cuando la persona no escribió nada enseñaría MAL: lo
      // emparejaría con el último producto que se haya cargado como
      // "Mercadería".
      if (texto === '' || texto === 'MERCADERÍA' || texto === 'MERCADERIA') continue;
      try {
        await this.emparejamientos.recordar(
          factura.proveedorId,
          texto,
          linea.productoId,
          linea.enBultos,
          linea.presentacionId,
        );
      } catch {
        // Aprender es opcional; cargar la factura no.
      }
    }
  }
}
