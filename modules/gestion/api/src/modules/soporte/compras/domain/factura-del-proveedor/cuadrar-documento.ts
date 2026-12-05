import {
  CodigoDelRenglon,
  DocumentoDelProveedor,
  RenglonDelDocumento,
} from './documento-del-proveedor';
import { CodigoIla, esCodigoIla, tasaIla } from '@shared/domain/impuesto-a-las-bebidas';
import type { IlaPorCodigo } from '../impuesto-a-las-bebidas-de-la-compra';
import { AvisoDeLaFactura, aviso } from './aviso-de-la-factura';

/**
 * DE LA FACTURA DEL PROVEEDOR A LOS RENGLONES DE UNA COMPRA.
 *
 * El XML dice lo que el proveedor cobró; la compra necesita saber cuánto costó
 * cada producto. Entre una cosa y la otra hay cuatro trampas que, si se leen
 * mal, dejan el costo del producto equivocado sin que nadie lo note:
 *
 * 1. EL DESCUENTO GENERAL. "5% por pronto pago" baja el neto de la factura,
 *    pero no está en ningún renglón. Hay que repartirlo, o el costo queda un 5%
 *    más alto que lo que se pagó.
 *
 * 2. LOS PRECIOS CON IVA. Algunos sistemas emiten con `MntBruto=1` y los
 *    renglones vienen con IVA incluido. Leídos como netos, el costo sube un 19%.
 *
 * 3. LOS IMPUESTOS A LAS BEBIDAS. El de los licores, vinos, cervezas y bebidas
 *    no se recupera como el IVA: para el que vende al público es costo. Si no se
 *    suma, la botillería cree que gana más de lo que gana.
 *
 * 4. LO QUE NO ES MERCADERÍA. La garantía de los envases y los renglones no
 *    facturables vienen en la factura pero no son compra.
 *
 * LA REGLA QUE ORDENA TODO: MANDA EL DOCUMENTO. El neto, el exento, el IVA y el
 * total son los que el proveedor declaró al SII, y los renglones se CUADRAN a
 * esos números repartiendo la diferencia en proporción. Así el descuento
 * general, los precios con IVA y el redondeo se resuelven con la misma cuenta,
 * y la suma de los renglones siempre da lo que dice la factura. Si la
 * diferencia es más grande de lo que esas tres cosas explican, se cuadra igual
 * pero se avisa: algo en el papel no calza y alguien debería mirarlo.
 */

export interface RenglonCuadrado {
  numero: number;
  nombre: string;
  descripcion: string | null;
  codigos: CodigoDelRenglon[];
  cantidad: number;
  unidad: string | null;
  /** '19' afecto, '0' exento. */
  tasaIva: '19' | '0';
  /** El neto del renglón ya cuadrado con la factura, en pesos. */
  montoNeto: number;
  /** Neto por unidad, redondeado al peso. */
  precioUnitario: number;
  /** La parte de los impuestos adicionales que es costo, en pesos, del renglón entero. */
  impuestoAdicional: number;
  /**
   * El impuesto a las bebidas que el propio renglón dice llevar (`CodImpAdic`),
   * o `null`. Es lo que se le propone guardar en la ficha del producto. No se
   * deduce: si la factura cobra el impuesto sin decir en qué renglón, acá queda
   * `null` aunque el renglón reciba su parte del monto.
   */
  codigoIla: CodigoIla | null;
}

export interface DocumentoCuadrado {
  /** Solo los renglones que pueden ser mercadería. */
  renglones: RenglonCuadrado[];
  totales: {
    /** Neto más exento, igual que en una compra cargada a mano. */
    neto: number;
    iva: number;
    /** Todo lo que la factura cobra aparte del neto y el IVA. */
    otrosImpuestos: number;
    total: number;
  };
  /** El impuesto a las bebidas que declara la factura, por código y con su tasa. */
  ilaPorCodigo: IlaPorCodigo[];
  /** Los avisos con su código y su gravedad (ver `aviso-de-la-factura.ts`). */
  avisos: AvisoDeLaFactura[];
  /** Los mismos avisos, solo el texto: lo que leen las pantallas de antes del código. */
  advertencias: string[];
}

/**
 * Los impuestos adicionales que para un comercio que vende al público son
 * costo: no los recupera como crédito, así que forman parte de lo que le costó
 * la mercadería.
 */
export const IMPUESTOS_QUE_SON_COSTO: Readonly<Record<CodigoIla, string>> = {
  '24': 'el impuesto a los licores',
  '25': 'el impuesto a los vinos',
  '26': 'el impuesto a las cervezas',
  '27': 'el impuesto a las bebidas',
  '271': 'el impuesto a las bebidas azucaradas',
};

/**
 * El IVA anticipado (carne, harina) y el de margen se recuperan como crédito,
 * igual que el IVA. Las retenciones las paga el comprador por cuenta del
 * vendedor. Ninguno es costo de la mercadería.
 */
const IMPUESTOS_QUE_NO_SON_COSTO = new Set([
  '14', '15', '17', '18', '19', '30', '31', '32', '33', '34', '36', '37', '38', '39', '41',
  '46', '47', '48', '49', '50', '53',
]);

const FACTURA_EXENTA = 34;
const IVA = 0.19;

/** Los renglones que el formato marca como que no son venta. */
const NO_ES_MERCADERIA = new Set([2, 3, 4, 5, 6]);
const GARANTIA_DE_ENVASES = 3;

export function cuadrarDocumento(documento: DocumentoDelProveedor): DocumentoCuadrado {
  const advertencias: AvisoDeLaFactura[] = [];
  const todoExento = documento.tipoDte === FACTURA_EXENTA;

  const mercaderia = documento.renglones.filter(
    (r) => r.indicadorExencion === null || !NO_ES_MERCADERIA.has(r.indicadorExencion),
  );
  avisarLoQueNoEsMercaderia(documento, advertencias);

  const esExento = (r: RenglonDelDocumento) => todoExento || r.indicadorExencion === 1;
  const afectos = mercaderia.filter((r) => !esExento(r));
  const exentos = mercaderia.filter(esExento);

  // Los renglones con IVA incluido se pasan a neto antes de cuadrar. Es una
  // aproximación que el cuadre corrige: lo que manda es el neto de la factura.
  const brutoANeto = (monto: number) => (documento.montosBrutos ? monto / (1 + IVA) : monto);

  const netosAfectos = cuadrarGrupo(
    afectos.map((r) => brutoANeto(r.monto)),
    documento.totales.neto,
    ajusteGlobal(documento, 'afecto', afectos.map((r) => brutoANeto(r.monto)), todoExento),
    'afecto',
    advertencias,
  );
  const netosExentos = cuadrarGrupo(
    exentos.map((r) => r.monto),
    documento.totales.exento,
    ajusteGlobal(documento, 'exento', exentos.map((r) => r.monto), todoExento),
    'exento',
    advertencias,
  );

  const netos = new Map<RenglonDelDocumento, number>();
  afectos.forEach((r, i) => netos.set(r, netosAfectos[i]));
  exentos.forEach((r, i) => netos.set(r, netosExentos[i]));

  const impuestoDe = repartirImpuestosQueSonCosto(documento, afectos, netos, advertencias);

  const renglones = mercaderia.map((r): RenglonCuadrado => {
    const cantidad = r.cantidad !== null && r.cantidad > 0 ? r.cantidad : 1;
    const montoNeto = netos.get(r) ?? 0;
    return {
      numero: r.numero,
      nombre: r.nombre === '' ? (r.descripcion ?? `Renglón ${r.numero}`) : r.nombre,
      descripcion: r.descripcion,
      codigos: r.codigos,
      cantidad,
      unidad: r.unidad,
      tasaIva: esExento(r) ? '0' : '19',
      montoNeto,
      precioUnitario: Math.round(montoNeto / cantidad),
      impuestoAdicional: impuestoDe.get(r) ?? 0,
      codigoIla: esCodigoIla(r.codigoImpuestoAdicional) ? r.codigoImpuestoAdicional : null,
    };
  });

  avisarPreciosQueNoCaben(renglones, advertencias);

  const neto =
    (documento.totales.neto ?? sumar(netosAfectos)) +
    (documento.totales.exento ?? sumar(netosExentos));
  const iva = documento.totales.iva ?? 0;
  const total = documento.totales.total;
  if (total - neto - iva < 0) {
    advertencias.push(
      aviso(
        'RETENCION_O_CREDITO',
        `La factura descuenta $${miles(neto + iva - total)} (una retención o un crédito): el total a pagar es menor que el neto más el IVA.`,
      ),
    );
  }

  return {
    renglones,
    totales: { neto, iva, otrosImpuestos: total - neto - iva, total },
    ilaPorCodigo: ilaDelDocumento(documento),
    avisos: advertencias,
    advertencias: advertencias.map((a) => a.texto),
  };
}

/**
 * Reparte `total` en proporción a `pesos`, en pesos enteros y sin perder ni un
 * peso: lo que sobra del redondeo va a los que tenían la fracción más grande.
 * Si todos pesan cero, reparte parejo.
 */
export function repartir(total: number, pesos: number[]): number[] {
  if (pesos.length === 0) return [];
  const pesosUsados = pesos.every((p) => p <= 0) ? pesos.map(() => 1) : pesos.map((p) => Math.max(p, 0));
  const suma = sumar(pesosUsados);
  const signo = total < 0 ? -1 : 1;
  const absoluto = Math.abs(total);

  const exactos = pesosUsados.map((p) => (absoluto * p) / suma);
  const enteros = exactos.map((x) => Math.floor(x));
  let sobra = absoluto - sumar(enteros);
  const porFraccion = exactos
    .map((x, i) => ({ i, fraccion: x - Math.floor(x) }))
    .sort((a, b) => b.fraccion - a.fraccion || a.i - b.i);
  for (const { i } of porFraccion) {
    if (sobra <= 0) break;
    enteros[i] += 1;
    sobra -= 1;
  }
  return enteros.map((n) => n * signo);
}

function cuadrarGrupo(
  crudos: number[],
  declarado: number | null,
  ajuste: number,
  grupo: 'afecto' | 'exento',
  advertencias: AvisoDeLaFactura[],
): number[] {
  const sumaCruda = sumar(crudos);
  const esperado = sumaCruda + ajuste;
  const objetivo = declarado ?? Math.round(esperado);

  if (crudos.length === 0) {
    if (objetivo !== 0) {
      advertencias.push(
        aviso(
          'MONTO_SIN_RENGLONES',
          `La factura declara $${miles(objetivo)} ${grupo === 'afecto' ? 'netos' : 'exentos'} que no están en ningún renglón.`,
        ),
      );
    }
    return [];
  }

  // La tolerancia es el redondeo: medio peso por renglón, y un par de pesos
  // del descuento general. Lo que pasa de ahí no lo explica la aritmética.
  const diferencia = objetivo - esperado;
  if (Math.abs(diferencia) > Math.max(2, crudos.length)) {
    advertencias.push(
      aviso(
        'MONTOS_NO_CALZAN',
        `Los renglones ${grupo === 'afecto' ? 'afectos' : 'exentos'} suman $${miles(Math.round(sumaCruda))} y la factura dice $${miles(objetivo)}. Se cuadraron a la factura; revisa el papel si te parece raro.`,
      ),
    );
  }

  return repartir(objetivo, crudos);
}

/**
 * Lo que suman los descuentos y recargos generales que tocan a ese grupo. En la
 * factura exenta todo es exento, diga lo que diga el descuento.
 */
function ajusteGlobal(
  documento: DocumentoDelProveedor,
  grupo: 'afecto' | 'exento',
  crudos: number[],
  todoExento: boolean,
): number {
  const base = sumar(crudos);
  let ajuste = 0;
  for (const dr of documento.descuentosGlobales) {
    const tocaA =
      dr.indicadorExencion === 2 ? null : dr.indicadorExencion === 1 || todoExento ? 'exento' : 'afecto';
    if (tocaA !== grupo) continue;
    let monto = dr.tipoValor === '%' ? (base * dr.valor) / 100 : dr.valor;
    if (dr.tipoValor !== '%' && grupo === 'afecto' && documento.montosBrutos) monto /= 1 + IVA;
    ajuste += dr.movimiento === 'R' ? monto : -monto;
  }
  return ajuste;
}

/**
 * El impuesto a las bebidas viene en la factura como un total por tipo, y los
 * renglones solo dicen qué tipo llevan. Se reparte el total entre los renglones
 * de ese tipo en proporción a su neto, que es como se calculó.
 */
function repartirImpuestosQueSonCosto(
  documento: DocumentoDelProveedor,
  afectos: RenglonDelDocumento[],
  netos: Map<RenglonDelDocumento, number>,
  advertencias: AvisoDeLaFactura[],
): Map<RenglonDelDocumento, number> {
  const resultado = new Map<RenglonDelDocumento, number>();

  for (const impuesto of documento.totales.impuestos) {
    if (impuesto.monto === 0) continue;
    const nombre = esCodigoIla(impuesto.tipo) ? IMPUESTOS_QUE_SON_COSTO[impuesto.tipo] : undefined;

    if (nombre === undefined) {
      if (!IMPUESTOS_QUE_NO_SON_COSTO.has(impuesto.tipo)) {
        advertencias.push(
          aviso(
            'IMPUESTO_DESCONOCIDO',
            `La factura trae un impuesto de código ${impuesto.tipo} por $${miles(impuesto.monto)} que no sabemos si es costo. Se cobra en el total, pero no se sumó al costo de los productos.`,
          ),
        );
      }
      continue;
    }

    let llevan = afectos.filter((r) => r.codigoImpuestoAdicional === impuesto.tipo);
    if (llevan.length === 0) {
      llevan = afectos;
      if (llevan.length === 0) continue;
      advertencias.push(
        aviso(
          'IMPUESTO_REPARTIDO',
          `La factura cobra ${nombre} ($${miles(impuesto.monto)}) sin decir en qué renglones. Se repartió entre todos.`,
        ),
      );
    }

    const partes = repartir(
      impuesto.monto,
      llevan.map((r) => netos.get(r) ?? 0),
    );
    llevan.forEach((r, i) => resultado.set(r, (resultado.get(r) ?? 0) + partes[i]));
  }

  return resultado;
}

/**
 * El impuesto a las bebidas tal como lo declara la factura: un `ImptoReten` por
 * código. La tasa es la que dice el papel; si no la trae, la de la tabla. Si
 * el mismo código viene dos veces (pasa con algunos emisores), se suma.
 */
function ilaDelDocumento(documento: DocumentoDelProveedor): IlaPorCodigo[] {
  const porCodigo = new Map<CodigoIla, IlaPorCodigo>();
  for (const impuesto of documento.totales.impuestos) {
    if (!esCodigoIla(impuesto.tipo) || impuesto.monto === 0) continue;
    const antes = porCodigo.get(impuesto.tipo);
    porCodigo.set(impuesto.tipo, {
      codigo: impuesto.tipo,
      tasa: antes?.tasa ?? impuesto.tasa ?? tasaIla(impuesto.tipo),
      monto: (antes?.monto ?? 0) + impuesto.monto,
    });
  }
  return [...porCodigo.values()];
}

function avisarLoQueNoEsMercaderia(documento: DocumentoDelProveedor, advertencias: AvisoDeLaFactura[]): void {
  const renglones = documento.renglones;
  const envases = renglones.filter((r) => r.indicadorExencion === GARANTIA_DE_ENVASES);
  if (envases.length > 0) {
    const monto = sumar(envases.map((r) => r.monto));
    // Casi siempre va como "no facturable", fuera del total; si no, va adentro.
    const aparte = (documento.totales.noFacturable ?? 0) >= monto;
    advertencias.push(
      aviso(
        'GARANTIA_DE_ENVASES',
        aparte
          ? `La garantía de los envases ($${miles(monto)}) no es mercadería ni parte del total de la factura: se le paga aparte al proveedor.`
          : `La garantía de los envases ($${miles(monto)}) no es mercadería: no se suma al costo de los productos.`,
      ),
    );
  }
  const otros = renglones.filter(
    (r) => r.indicadorExencion !== null && NO_ES_MERCADERIA.has(r.indicadorExencion) && r.indicadorExencion !== GARANTIA_DE_ENVASES,
  );
  if (otros.length > 0) {
    advertencias.push(
      aviso(
        'NO_FACTURABLE',
        (otros.length === 1
          ? `"${otros[0].nombre}" viene marcado como no facturable y no entra a la compra.`
          : `${otros.length} renglones vienen marcados como no facturables y no entran a la compra.`) +
          ' Si es mercadería de regalo que sí llegó, ingrésala aparte en Stock.',
      ),
    );
  }
}

/**
 * EL PRECIO QUE NO CABE EN PESOS ENTEROS. El sistema guarda el costo en pesos
 * enteros, así que el tornillo de $1,4 queda en $1 y la bolsa de $0,45 en $0.
 * El total de la factura sale bien; lo que queda corto es el costo del
 * producto, y eso hay que decirlo.
 */
function avisarPreciosQueNoCaben(renglones: RenglonCuadrado[], advertencias: AvisoDeLaFactura[]): void {
  for (const r of renglones) {
    const diferencia = Math.abs(r.precioUnitario * r.cantidad - r.montoNeto);
    if (diferencia > Math.max(10, r.montoNeto * 0.02)) {
      const exacto = (r.montoNeto / r.cantidad).toLocaleString('es-CL', { maximumFractionDigits: 2 });
      advertencias.push(
        aviso(
          'PRECIO_CON_DECIMALES',
          `"${r.nombre}" cuesta $${exacto} por unidad y el costo se guarda en pesos enteros ($${miles(r.precioUnitario)}). Si lo compras por caja, márcalo "En cajas" para que el costo salga exacto.`,
        ),
      );
    }
  }
}

function sumar(numeros: number[]): number {
  return numeros.reduce((a, b) => a + b, 0);
}

function miles(n: number): string {
  return Math.round(n).toLocaleString('es-CL');
}
