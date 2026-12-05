import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ComprobanteVenta } from '../../domain/entities/comprobante-venta.entity';
import { TipoDocumentoVenta } from '../../domain/value-objects/tipo-documento-venta.vo';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { LineaVentaInput, lineaVentaDesde } from '../linea-venta.input';
import { PromocionDeProductoPort, RebajaDeLinea } from '../ports/promocion-de-producto.port';
import { LineaVenta } from '../../domain/entities/linea-venta.entity';
import { TotalesComprobante } from '../../domain/value-objects/totales-comprobante.vo';
import { TasaIvaDeProductoPort } from '../ports/tasa-iva-de-producto.port';
import { conLaTasaDelCatalogo } from './tasa-del-catalogo';
import { CostoAlVenderPort } from '../ports/costo-al-vender.port';
import { RevisarTopeDeDescuento, SinCostoSinAutorizarException } from '../mostrador/tope-de-descuento';
import { GuiaDeOrigenPort } from '../ports/guia-de-origen.port';
import { revisarLaVentaDeLaGuia } from './venta-de-una-guia';

import { FormaPago } from '../../domain/value-objects/forma-pago.vo';

export interface CrearComprobanteBorradorInput {
  /** 'boleta' o 'factura'. */
  tipoDocumento: string;
  clienteId: string;
  fecha: Date;
  formaPago?: string;
  lineas?: LineaVentaInput[];
  /**
   * Identifica UN intento de cobro del punto de venta. Dos llamadas con la
   * misma clave son el mismo cobro: la segunda devuelve la venta de la primera
   * en vez de crear otra.
   */
  claveIdempotencia?: string;
  /**
   * La guía de despacho que esta venta factura. Si viene, inventario NO
   * descuenta stock al emitirla: ya salió al despacharse.
   */
  remitoOrigenId?: string;
  /**
   * La autorización del administrador para un descuento a mano sobre el tope
   * (la devuelve `POST /mostrador/autorizar-descuento`). Sin ella, un renglón
   * sobre el tope no deja crear la venta.
   */
  autorizacionDescuentoId?: string | null;
  /**
   * Si el precio de cada renglón se compara con el del catálogo para el tope
   * del descuento (24-10-2026): un precio bajo el de lista es una rebaja. Lo
   * pide la ruta HTTP; el encargo, el pedido y la guía cobran precios ya
   * pactados y no lo piden.
   */
  compararConLaLista?: boolean;
  /**
   * El momento con que se juzga qué promociones corren (12-11-2026). Lo pasa
   * SOLO la venta de la caja instalada, con la hora de la venta ya corregida
   * por el servidor y acotada a los días que acepta: vendió sin internet con
   * una promo que venció antes de subir, y juzgarla con la hora de la subida
   * cambiaba el total y la rechazaba para siempre (auditoría del front, C4).
   * Por HTTP no se expone; sin esto, la hora del servidor.
   */
  promocionesVigentesEl?: Date;
  /**
   * Si la sesión es de un administrador (29-11-2026): la venta sin costo la
   * abre él sin más, y quien no lo es trae su autorización en
   * `autorizacionDescuentoId`. Sin esto, cuenta como que no lo es.
   */
  esAdmin?: boolean;
}

export interface CrearComprobanteBorradorOutput {
  id: string;
  /**
   * `true` cuando la venta ya existía y esto fue un reintento. El punto de
   * venta no cambia lo que hace, pero deja de ser un dato invisible: sin esto
   * no había forma de distinguir "creé una venta" de "recuperé la que ya
   * estaba" ni en los logs ni en las pruebas.
   */
  yaExistia?: boolean;
}

/** Abre un comprobante comercial en borrador (editable) antes de emitirlo. */
export class CrearComprobanteBorradorUseCase {
  constructor(
    private readonly comprobantes: ComprobanteVentaRepository,
    /** Opcional: sin promociones cargadas, la venta funciona igual que siempre. */
    private readonly promociones?: PromocionDeProductoPort,
    /** Opcional: sin él la venta sale igual, solo que su margen se calcula con el costo de hoy. */
    private readonly costos?: CostoAlVenderPort,
    /** Opcional: sin él no se revisa el tope del descuento a mano (pruebas, procesos internos). */
    private readonly tope?: RevisarTopeDeDescuento,
    /** Opcional: sin él la tasa de cada renglón queda como llega (ver `conLaTasaDelCatalogo`). */
    private readonly tasas?: TasaIvaDeProductoPort,
    /** Opcional: sin él la venta de una guía no se revisa contra la guía (pruebas, procesos internos). */
    private readonly guias?: GuiaDeOrigenPort,
  ) {}

  /**
   * CONGELA EL COSTO DEL MOMENTO EN CADA RENGLÓN.
   *
   * El margen de los reportes se calculaba contra el costo que el producto
   * tiene el día que se MIRA el reporte, así que una venta de marzo se medía
   * contra un costo de agosto: si el proveedor subió en el medio, marzo
   * aparecía perdiendo plata que en marzo se ganó.
   *
   * Va al ARMAR el documento y no al emitirlo porque emitir es dominio puro y
   * síncrono, sin puertos. Y el costo lo resuelve el servidor: si lo mandara la
   * pantalla, cualquiera podría escribirle el margen que quisiera al reporte
   * del dueño.
   *
   * Si algo falla, las líneas salen sin costo y la venta se emite igual: el
   * margen de ese documento queda como estaba antes y se corrige mirando, pero
   * la venta nunca se cae por un dato de reporte.
   */
  private async conCostoDelMomento(lineas: LineaVentaInput[]): Promise<LineaVentaInput[]> {
    if (this.costos === undefined) return lineas;
    const ids = lineas
      .map((l) => l.productoId)
      .filter((id): id is string => typeof id === 'string' && id !== '');
    if (ids.length === 0) return lineas;

    try {
      const costos = await this.costos.costosDe(ids);
      return lineas.map((linea) =>
        linea.productoId ? { ...linea, costoUnitario: costos.get(linea.productoId) ?? null } : linea,
      );
    } catch {
      return lineas;
    }
  }

  async execute(input: CrearComprobanteBorradorInput): Promise<CrearComprobanteBorradorOutput> {
    // EL REINTENTO SE BUSCA POR SU CLAVE ANTES DE JUZGARLO (28-11-2026). La
    // venta que ya entró no se vuelve a revisar: con una autorización de
    // descuento de hace más de media hora, el tope rechazaba el reintento con
    // 409 y la caja mostraba "No subió" una venta que sí estaba hecha.
    if (input.claveIdempotencia !== undefined && input.claveIdempotencia !== '') {
      const yaEstaba = await this.comprobantes.buscarPorClave(input.claveIdempotencia);
      if (yaEstaba !== null) return { id: yaEstaba.id.toString(), yaExistia: true };
    }
    // LA VENTA DE UNA GUÍA, CONTRA LA GUÍA (#56 y #57, revisión del 28-11-2026):
    // no descuenta stock y cobra los precios de la guía, así que tiene que ser
    // de verdad su factura, y la única. Después de buscar el reintento: el
    // reintento de la misma venta no es una segunda venta.
    if (this.guias !== undefined && input.remitoOrigenId) {
      await revisarLaVentaDeLaGuia(this.guias, {
        remitoOrigenId: input.remitoOrigenId,
        clienteId: input.clienteId,
        lineas: input.lineas,
      });
    }
    const comprobante = await this.armar(input);
    // EL TOPE DEL DESCUENTO A MANO, sobre los renglones COMO LLEGARON: la rebaja
    // de una promoción la pone el sistema y no pide clave. Va antes de guardar:
    // una venta sobre el tope sin autorización no llega a existir.
    const conClave = input.claveIdempotencia !== undefined && input.claveIdempotencia !== '';
    // El intento de cobro que la gasta: el reintento con la misma clave pasa.
    const usadaPor = conClave ? `cobro:${input.claveIdempotencia}` : `venta:${comprobante.id.toString()}`;
    await this.tope?.revisar((input.lineas ?? []).map(lineaVentaDesde), {
      id: input.autorizacionDescuentoId,
      usadaPor,
    }, undefined, input.compararConLaLista === true ? { clienteId: input.clienteId } : undefined);
    // LA VENTA SIN COSTO REGALA LA MERCADERÍA (#4, 29-11-2026): la abre un
    // administrador, o quien traiga su autorización por la venta entera. Sin
    // con qué revisarla, no se abre.
    if (comprobante.formaPago.valor === 'sin_costo' && input.esAdmin !== true) {
      if (this.tope === undefined) throw new SinCostoSinAutorizarException(false);
      await this.tope.revisarSinCosto({ id: input.autorizacionDescuentoId, usadaPor });
    }
    if (input.claveIdempotencia !== undefined && input.claveIdempotencia !== '') {
      // Con clave, el repositorio decide: o guarda esta, o devuelve la que ya
      // existía para ese intento de cobro.
      const guardado = await this.comprobantes.guardarNuevoConClave(
        comprobante,
        input.claveIdempotencia,
      );
      return { id: guardado.id.toString(), yaExistia: !guardado.id.equals(comprobante.id) };
    }
    await this.comprobantes.guardar(comprobante);
    return { id: comprobante.id.toString() };
  }

  /**
   * LO QUE VA A SALIR LA VENTA, SIN GUARDARLA (28-11-2026). Arma el mismo
   * documento que `execute`, con la tasa del catálogo y las promociones, y
   * dice su total. Lo usa el retiro del encargo para decir cuánto cobrar ANTES
   * de cobrarlo: con una promo, el saldo de lista no es el de la boleta.
   */
  async totalSinGuardar(input: CrearComprobanteBorradorInput): Promise<number> {
    return (await this.armar(input)).totales().total.pesos;
  }

  private async armar(input: CrearComprobanteBorradorInput): Promise<ComprobanteVenta> {
    // La tasa de la ficha antes que todo: la promo y el documento salen con ella.
    const conSuTasa = await conLaTasaDelCatalogo(input.lineas ?? [], this.tasas);
    const lineas = await this.conCostoDelMomento(await this.conPromociones(conSuTasa, input.promocionesVigentesEl));
    return ComprobanteVenta.crear({
      tipoDocumento: TipoDocumentoVenta.desdeCodigo(input.tipoDocumento),
      clienteId: UniqueEntityId.desde(input.clienteId),
      fecha: input.fecha,
      formaPago: input.formaPago ? FormaPago.desdeString(input.formaPago) : undefined,
      lineas: lineas.map(lineaVentaDesde),
      remitoOrigenId: input.remitoOrigenId ? UniqueEntityId.desde(input.remitoOrigenId) : null,
    });
  }

  /**
   * LA PROMO SE APLICA SOLA.
   *
   * "Llevando 3, $1.000" y el combo de la botillería son con lo que el comercio
   * de barrio le compite al supermercado, y antes dependían de que el cajero se
   * acordara y tipeara el descuento a mano. Fallaba de las dos maneras: se
   * olvidaba y el cliente pagaba de más, o se equivocaba de monto y el negocio
   * regalaba plata sin verlo en ningún lado.
   *
   * SE MANDA EL CARRITO ENTERO y no cada línea por su cuenta: un combo cruza
   * productos distintos y no hay forma de armarlo mirando de a uno.
   *
   * NO pisa un descuento escrito a mano: si el cajero puso una rebaja, es una
   * decisión de una persona sobre esa venta y el sistema no la discute.
   *
   * El nombre de la promo entra en la descripción para que salga en el ticket:
   * el cliente tiene que poder leer por qué le cobraron menos, y el comerciante
   * tiene que poder ver después qué promo se llevó la plata.
   */
  private async conPromociones(lineas: LineaVentaInput[], vigentesEl?: Date): Promise<LineaVentaInput[]> {
    return conLasRebajas(lineas, await this.rebajasDe(lineas, vigentesEl));
  }

  private async rebajasDe(
    lineas: LineaVentaInput[],
    vigentesEl?: Date,
    opciones?: { todas: true },
  ): Promise<RebajaDeLinea[]> {
    if (this.promociones === undefined || lineas.length === 0) return [];
    const paraPromocionar = lineas.map((l) => ({
      productoId: l.productoId ?? null,
      cantidad: l.cantidad,
      precioUnitarioBruto: precioRealPorUnidad(l),
      // El redondeo del precio (`redondeo`, dentro del descuento) no es
      // rebaja a mano y no le quita la promo al renglón.
      tieneRebajaManual: (l.descuento ?? 0) - (l.redondeo ?? 0) > 0,
    }));
    return opciones === undefined
      ? this.promociones.rebajasPara(paraPromocionar, vigentesEl)
      : this.promociones.rebajasPara(paraPromocionar, vigentesEl, opciones);
  }

  /**
   * LOS RENGLONES CON EL TOTAL QUE LA CAJA YA COBRÓ (28-11-2026).
   *
   * La caja instalada vende con su copia de las promociones. Si la promo
   * venció a medianoche o el dueño la apagó antes de que la venta subiera, el
   * servidor ya no la aplica, el total no cuadra con lo cobrado y la venta
   * quedaba rechazada para siempre, con la boleta en manos del cliente.
   *
   * Arma los renglones sin las promos de ahora y reparte la rebaja que hizo
   * la caja (el total sin promos menos lo cobrado) entre los renglones donde
   * alguna promo del negocio rebaja, a prorrata de lo que rebajaría y sin
   * pasarse de eso. Devuelve `null` si lo cobrado no se explica con las promos
   * que el negocio tiene cargadas: más que el precio entero, o una rebaja más
   * grande que la que darían. Eso ya no es una promo vieja y se sigue
   * rechazando.
   */
  async lineasConElTotalCobrado(lineas: LineaVentaInput[], totalCobrado: number): Promise<LineaVenta[] | null> {
    const conSuTasa = await conLaTasaDelCatalogo(lineas, this.tasas);
    const sinPromos = TotalesComprobante.desdeItems(conSuTasa.map(lineaVentaDesde)).total.pesos;
    const rebaja = sinPromos - totalCobrado;
    if (rebaja < 0) return null;
    const posibles = rebaja === 0 ? [] : await this.rebajasDe(conSuTasa, undefined, { todas: true });
    const repartidas = repartirLaRebaja(rebaja, posibles);
    if (repartidas === null) return null;
    const conRebaja = await this.conCostoDelMomento(conLasRebajas(conSuTasa, repartidas));
    return conRebaja.map(lineaVentaDesde);
  }
}

/**
 * Pone cada rebaja en su renglón: el descuento de la promo (más el redondeo
 * del precio, que sigue siendo suyo) y el nombre de la promo en la
 * descripción, para que el cliente lea en el ticket por qué pagó menos.
 */
function conLasRebajas(lineas: LineaVentaInput[], rebajas: RebajaDeLinea[]): LineaVentaInput[] {
  if (rebajas.length === 0) return lineas;
  return lineas.map((linea, indice) => {
    const suyas = rebajas.filter((r) => r.indice === indice);
    if (suyas.length === 0) return linea;
    const descuento = suyas.reduce((suma, r) => suma + r.descuento, 0);
    const nombres = [...new Set(suyas.map((r) => r.nombre))].join(', ');
    return {
      ...linea,
      // La promo y, encima, el redondeo del precio, que sigue siendo suyo.
      descuento: descuento + (linea.redondeo ?? 0),
      descripcion: `${linea.descripcion} (${nombres})`,
    };
  });
}

/**
 * Reparte `rebaja` pesos entre los renglones que rebajarían algo, a prorrata
 * de cuánto y sin que ninguno pase de lo suyo. Los pesos que sobran del
 * redondeo van uno por renglón, en orden. `null` si no alcanza.
 */
export function repartirLaRebaja(rebaja: number, posibles: RebajaDeLinea[]): RebajaDeLinea[] | null {
  if (rebaja === 0) return [];
  const topes = posibles.map((r) => Math.max(0, Math.floor(r.descuento)));
  const suma = topes.reduce((a, b) => a + b, 0);
  if (!Number.isInteger(rebaja) || rebaja < 0 || rebaja > suma) return null;
  const partes = topes.map((tope) => Math.floor((rebaja * tope) / suma));
  let sobran = rebaja - partes.reduce((a, b) => a + b, 0);
  for (let i = 0; sobran > 0 && i < partes.length; i++) {
    if (partes[i] < topes[i]) {
      partes[i] += 1;
      sobran -= 1;
    }
  }
  if (sobran > 0) return null;
  return posibles.map((r, i) => ({ ...r, descuento: partes[i] })).filter((r) => r.descuento > 0);
}

/**
 * Lo que vale de verdad cada unidad del renglón, para la promo: el six-pack de
 * $5.990 son 6 a $999 con $4 de redondeo, o sea $998,33 la lata. Con el $999
 * la promo "6 por $5.000" rebajaba $994 sobre $5.994 y, con el redondeo
 * encima, el cliente pagaba $4.996 y no los $5.000 del cartel.
 */
function precioRealPorUnidad(linea: LineaVentaInput): number | null {
  const bruto = linea.precioUnitarioBruto ?? null;
  const redondeo = linea.redondeo ?? 0;
  if (bruto === null || redondeo <= 0 || !(linea.cantidad > 0)) return bruto;
  return (Math.round(bruto * linea.cantidad) - redondeo) / linea.cantidad;
}
