import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { FacturaCompraRepository } from '../../domain/repositories/factura-compra.repository';
import {
  CompraAnuladaNoRecibeMercaderiaException,
  FacturaCompraNoEncontradaException,
  LineaDeCompraNoEncontradaException,
  NotaDeCreditoNoTieneRecepcionException,
} from '../../compras.exceptions';
import { RecepcionDeMercaderiaPort } from '../ports/recepcion-de-mercaderia.port';

export interface LineaRecibida {
  /** Su posición en la factura, para poder nombrarla en la pantalla. */
  indice: number;
  productoId: string;
  descripcion: string;
  /** Lo que dice el papel del proveedor. */
  cantidadFacturada: number;
  /** `true` si esa cantidad está en bultos y no en la unidad de venta. */
  enBultos: boolean;
  entro: boolean;
  /** Cuánto entró al stock. `null` si no entró. */
  cantidadIngresada: number | null;
  /** Por qué no entró, en el idioma del negocio. `null` si entró. */
  motivo: string | null;
}

export interface RecepcionDeFactura {
  facturaId: string;
  lineas: LineaRecibida[];
  /** El cuadre: es lo que hace la palabra "fidedigna". */
  resumen: { lineas: number; entraron: number; pendientes: number };
}

/**
 * QUÉ DE ESTA FACTURA ENTRÓ DE VERDAD AL INVENTARIO.
 *
 * Cargar la factura y que la mercadería entre son dos cosas distintas, y la
 * segunda pasaba en silencio. Si el producto de un renglón no tenía ficha de
 * stock, el ingreso lo anotaba como advertencia en el log del servidor —que
 * nadie lee— y seguía. La factura quedaba con su total y su deuda; la
 * mercadería no estaba en ninguna parte.
 *
 * Este caso de uso responde la pregunta con la que llegó el pedido: de las
 * catorce líneas de esta factura, cuáles entraron, cuánto entró de cada una, y
 * cuáles no y por qué.
 *
 * LA RESPUESTA SALE DEL KARDEX. No hay un registro paralelo de "recepciones"
 * que pueda desviarse de la realidad: se pregunta dónde la mercadería está o no
 * está. Por eso también funciona para las facturas cargadas antes de que esto
 * existiera.
 */
export class VerRecepcionUseCase {
  constructor(
    private readonly facturas: FacturaCompraRepository,
    private readonly recepcion: RecepcionDeMercaderiaPort,
  ) {}

  async execute(facturaId: string): Promise<RecepcionDeFactura> {
    const factura = await this.facturas.buscarPorId(UniqueEntityId.desde(facturaId));
    if (factura === null) {
      throw new FacturaCompraNoEncontradaException(facturaId);
    }
    // La nota no mete mercadería: preguntarle qué entró la daba toda por
    // pendiente y ofrecía reintentarla (auditoría del 12-11-2026).
    if (factura.esNotaDeCredito()) {
      throw new NotaDeCreditoNoTieneRecepcionException();
    }

    const items = factura.items;
    const entraron = await this.recepcion.loQueEntro(facturaId, items.length);
    const conFicha = await this.recepcion.losQueLlevanExistencias(
      items.map((i) => i.productoId.toString()),
    );

    const lineas = items.map((item, indice) => {
      const productoId = item.productoId.toString();
      const ingresada = entraron.get(indice);
      const entro = ingresada !== undefined;
      return {
        indice,
        productoId,
        descripcion: item.descripcion,
        cantidadFacturada: item.cantidad,
        enBultos: item.enBultos,
        entro,
        cantidadIngresada: entro ? (ingresada) : null,
        motivo: entro ? null : porQueNoEntro(conFicha.has(productoId)),
      };
    });

    const cuantasEntraron = lineas.filter((l) => l.entro).length;
    return {
      facturaId,
      lineas,
      resumen: {
        lineas: lineas.length,
        entraron: cuantasEntraron,
        pendientes: lineas.length - cuantasEntraron,
      },
    };
  }
}

/**
 * El porqué, en el idioma del comerciante y no en el del sistema.
 *
 * Son los dos casos reales. El primero no es un error: es la salsa que a veces
 * se prepara y a veces se compra hecha, y el sistema tiene que decirlo con esas
 * palabras en vez de descartar la línea callado.
 */
function porQueNoEntro(llevaExistencias: boolean): string {
  return llevaExistencias
    ? 'No alcanzó a entrar al stock. Vuelve a intentarlo desde acá; si sigue sin entrar, avisa.'
    : 'Este producto no lleva existencias propias porque lo arma la cocina: lo que baja son sus insumos, por la receta. Si lo estás comprando hecho, sácale esa marca en su ficha y la mercadería entra.';
}


/**
 * VOLVER A INTENTAR UN RENGLÓN QUE NO ENTRÓ.
 *
 * El motivo por el que una línea no entra casi siempre se arregla en otra
 * pantalla: al producto le sacan la marca "lo arma la cocina" y su ficha se
 * abre sola. Pero el evento de la compra ya pasó y no vuelve, así que sin esto
 * habría que anular la factura y rehacerla entera para meter un renglón.
 *
 * Devuelve el acuse actualizado, no un "ok": lo que la persona quiere ver
 * después de tocar el botón es el cuadre, no una confirmación.
 */
export class ReintentarRecepcionUseCase {
  constructor(
    private readonly facturas: FacturaCompraRepository,
    private readonly recepcion: RecepcionDeMercaderiaPort,
    private readonly ver: VerRecepcionUseCase,
  ) {}

  async execute(facturaId: string, indice: number): Promise<RecepcionDeFactura> {
    const factura = await this.facturas.buscarPorId(UniqueEntityId.desde(facturaId));
    if (factura === null) {
      throw new FacturaCompraNoEncontradaException(facturaId);
    }
    // Anulada, su mercadería ya salió del stock (ver
    // `on-compra-anulada.handler` en inventario): meterla de nuevo acá la
    // dejaría fantasma otra vez.
    if (factura.estado.esAnulada()) {
      throw new CompraAnuladaNoRecibeMercaderiaException();
    }
    // La nota de crédito SACA lo devuelto: reintentarla como compra metía al
    // stock lo que se había devuelto y movía el costo con una compra que no
    // existió (auditoría del 12-11-2026).
    if (factura.esNotaDeCredito()) {
      throw new NotaDeCreditoNoTieneRecepcionException();
    }
    const linea = factura.items[indice];
    if (linea === undefined) {
      throw new LineaDeCompraNoEncontradaException(indice);
    }

    await this.recepcion.intentarIngresar({
      facturaId,
      indice,
      productoId: linea.productoId.toString(),
      cantidad: linea.cantidad,
      enBultos: linea.enBultos,
      presentacionId: linea.presentacionId,
      descartado: linea.descartado,
      // El mismo costo que llevó el evento original: con el impuesto a las
      // bebidas, que no se recupera.
      precioUnitarioNeto: linea.costoUnitario(),
    });

    // Se relee del kardex en vez de suponer que entró: es la misma razón por la
    // que el acuse no guarda nada. Si volvió a fallar, el cuadre lo dice.
    return this.ver.execute(facturaId);
  }
}
