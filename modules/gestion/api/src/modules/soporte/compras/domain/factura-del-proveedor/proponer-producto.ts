import { normalizarTextoDeFactura } from '../texto-de-factura';
import { CodigoDelRenglon } from './documento-del-proveedor';

/**
 * QUÉ PRODUCTO TUYO ES CADA RENGLÓN DE LA FACTURA.
 *
 * El proveedor escribe "BEB CC ZERO 1.5L DESC" y en tu catálogo dice
 * "Coca-Cola Zero 1,5 L". Emparejarlos a mano en cada factura es el trabajo que
 * hace abandonar el sistema. Acá se propone, en este orden, de lo seguro a lo
 * dudoso:
 *
 * 1. EL CÓDIGO DE BARRAS. Si el proveedor manda el EAN y tu producto lo tiene,
 *    es ese y no hay nada que pensar. Si manda el código de la CAJA (DUN14, 14
 *    dígitos), se saca de ahí el de la unidad y se propone que viene en cajas.
 *    SOLO SI ES UN CÓDIGO DE BARRAS DE VERDAD: dígitos con el largo y el dígito
 *    verificador de un EAN. El código interno del proveedor ("4512") no lo es,
 *    y tomarlo por uno proponía el pan amasado para una cerveza, marcado como
 *    seguro, y volvía a proponerlo aunque se corrigiera.
 *    El código de barras de una PRESENTACIÓN (la caja de 24 con su propio EAN)
 *    propone el producto y esa presentación: la conversión usa esa caja.
 * 2. LO QUE YA APRENDIÓ DE ESE PROVEEDOR, primero por su código interno y
 *    después por cómo escribe el nombre. Lo aprendió la vez que alguien lo
 *    emparejó a mano, y por eso también recuerda si venía en cajas y en cuál.
 * 3. EL SKU: el código interno del proveedor que es igual al SKU de uno de tus
 *    productos. Va después de la memoria porque es una coincidencia de texto
 *    entre dos sistemas distintos, y lo aprendido de ESE proveedor pesa más.
 *    Por lo mismo SOLO es seguro si el nombre también se parece: el "4512" del
 *    proveedor de cerveza puede ser el SKU de tu pan amasado (revisión del
 *    24-10, la misma falla que ya se corrigió para los códigos internos). Si el
 *    nombre no se parece, gana el nombre más parecido del catálogo, y si no hay
 *    ninguno el SKU se propone igual pero para revisar (`sku_a_revisar`).
 * 4. EL NOMBRE MÁS PARECIDO del catálogo. Es una ayuda, no una certeza: se
 *    marca distinto para que la persona lo mire antes de confirmar, y solo se
 *    propone si gana con claridad, porque una propuesta equivocada que parece
 *    segura es peor que ninguna.
 *
 * Todo es aritmética sobre texto: no hay modelo ni servicio de afuera.
 */

export interface ProductoParaEmparejar {
  id: string;
  nombre: string;
  /** El código principal y los alternativos. */
  codigos: string[];
  /** Cuántas unidades trae el bulto, si el producto lo declara. */
  unidadesPorBulto: number | null;
  /** El código propio del negocio, en mayúsculas. */
  sku?: string | null;
  /** Sus presentaciones (la caja, el six-pack), con sus códigos de barras. */
  presentaciones?: Array<{ id: string; codigos: string[] }>;
}

export interface LoQueSeRecuerda {
  textoNormalizado: string;
  productoId: string;
  /** null: se aprendió antes de que se recordara la forma de venir. */
  enBultos: boolean | null;
  /** En qué presentación venía (la caja de 24). Null o ausente: la de siempre. */
  presentacionId?: string | null;
}

export type ComoSePropuso = 'codigo_de_barras' | 'memoria' | 'sku' | 'sku_a_revisar' | 'parecido';

export interface Propuesta {
  productoId: string;
  por: ComoSePropuso;
  enBultos: boolean;
  /**
   * En qué presentación del producto viene (la caja de 24 con su código). Solo
   * viene cuando se sabe: ausente es la de compra de siempre, o unidades.
   */
  presentacionId?: string;
}

/** La presentación en la propuesta solo cuando hay una. */
const enLaPresentacion = (presentacionId: string | null): { presentacionId?: string } =>
  presentacionId === null ? {} : { presentacionId };

export interface RenglonParaEmparejar {
  nombre: string;
  codigos: CodigoDelRenglon[];
  unidad: string | null;
}

/**
 * Cómo se guarda en la memoria el código interno del proveedor. Va en la misma
 * memoria que los nombres porque es lo mismo: otra forma en que ese proveedor
 * llama a tu producto. El prefijo evita que choque con un nombre de verdad.
 */
export function claveDeCodigoDelProveedor(codigo: string): string {
  return normalizarTextoDeFactura(`CODIGO ${codigo}`);
}

export class EmparejadorDeProductos {
  private readonly porCodigo = new Map<string, ProductoParaEmparejar>();
  private readonly porCodigoDePresentacion = new Map<string, { producto: ProductoParaEmparejar; presentacionId: string }>();
  private readonly porSku = new Map<string, ProductoParaEmparejar>();
  private readonly porId = new Map<string, ProductoParaEmparejar>();
  private readonly firmas: Array<{ producto: ProductoParaEmparejar; firma: Firma }>;
  private readonly firmaPorId = new Map<string, Firma>();

  constructor(
    catalogo: ProductoParaEmparejar[],
    private readonly memoria: Map<string, LoQueSeRecuerda>,
  ) {
    for (const producto of catalogo) {
      this.porId.set(producto.id, producto);
      for (const codigo of producto.codigos) {
        const gtin = comoGtin(codigo);
        if (gtin !== null && !this.porCodigo.has(gtin)) this.porCodigo.set(gtin, producto);
      }
      for (const presentacion of producto.presentaciones ?? []) {
        for (const codigo of presentacion.codigos) {
          const gtin = comoGtin(codigo);
          if (gtin !== null && !this.porCodigoDePresentacion.has(gtin)) {
            this.porCodigoDePresentacion.set(gtin, { producto, presentacionId: presentacion.id });
          }
        }
      }
      const sku = (producto.sku ?? '').trim().toUpperCase();
      if (sku !== '' && !this.porSku.has(sku)) this.porSku.set(sku, producto);
    }
    this.firmas = catalogo.map((producto) => ({ producto, firma: firmar(producto.nombre) }));
    for (const { producto, firma } of this.firmas) this.firmaPorId.set(producto.id, firma);
  }

  /**
   * `codigosAmbiguos`: los códigos que en esta misma factura aparecen en más de
   * un renglón. El proveedor que pone "0" o el mismo código a todo no está
   * diciendo qué producto es, y la memoria por código propondría el último que
   * se aprendió para todos.
   */
  proponer(renglon: RenglonParaEmparejar, codigosAmbiguos: ReadonlySet<string> = new Set()): Propuesta | null {
    const seguro = this.porCodigoDeBarras(renglon) ?? this.porMemoria(renglon, codigosAmbiguos);
    if (seguro !== null) return seguro;
    const porSku = this.porSkuDelProducto(renglon, codigosAmbiguos);
    if (porSku !== null && porSku.por === 'sku') return porSku;
    // El SKU que coincide con un nombre que no se parece es una casualidad
    // posible: el nombre parecido le gana, y si no hay, queda para revisar.
    return this.porParecido(renglon) ?? porSku;
  }

  private porCodigoDeBarras(renglon: RenglonParaEmparejar): Propuesta | null {
    for (const { valor } of renglon.codigos) {
      const gtin = comoGtin(valor);
      if (gtin === null) continue;
      const producto = this.porCodigo.get(gtin);
      if (producto) {
        return {
          productoId: producto.id,
          por: 'codigo_de_barras',
          enBultos: this.sugiereBulto(renglon),
        };
      }
      // El código de la caja que el comerciante cargó como presentación: es
      // ese producto, en esa caja, sin adivinar cuántas trae.
      const presentacion = this.porCodigoDePresentacion.get(gtin);
      if (presentacion) {
        return {
          productoId: presentacion.producto.id,
          por: 'codigo_de_barras',
          enBultos: true,
          presentacionId: presentacion.presentacionId,
        };
      }
      const unidad = unidadDeLaCaja(gtin);
      const deLaCaja = unidad === null ? undefined : this.porCodigo.get(unidad);
      if (deLaCaja) return { productoId: deLaCaja.id, por: 'codigo_de_barras', enBultos: true };
    }
    return null;
  }

  /** El código del proveedor que es el SKU de un producto tuyo. */
  private porSkuDelProducto(renglon: RenglonParaEmparejar, codigosAmbiguos: ReadonlySet<string>): Propuesta | null {
    for (const { valor } of renglon.codigos) {
      if (!esCodigoUtil(valor) || codigosAmbiguos.has(valor.trim())) continue;
      const producto = this.porSku.get(valor.trim().toUpperCase());
      if (producto) {
        const firmaDelProducto = this.firmaPorId.get(producto.id);
        const seParece =
          firmaDelProducto !== undefined && parecido(firmar(renglon.nombre), firmaDelProducto) >= PARECIDO_PARA_CREERLE_AL_SKU;
        return { productoId: producto.id, por: seParece ? 'sku' : 'sku_a_revisar', enBultos: this.sugiereBulto(renglon) };
      }
    }
    return null;
  }

  private porMemoria(renglon: RenglonParaEmparejar, codigosAmbiguos: ReadonlySet<string>): Propuesta | null {
    const claves = [
      ...renglon.codigos
        .filter((c) => esCodigoUtil(c.valor) && !codigosAmbiguos.has(c.valor.trim()))
        .map((c) => claveDeCodigoDelProveedor(c.valor)),
      normalizarTextoDeFactura(renglon.nombre),
    ];
    for (const clave of claves) {
      const recuerdo = this.memoria.get(clave);
      // El producto pudo haberse borrado del catálogo desde que se aprendió.
      if (recuerdo === undefined || !this.porId.has(recuerdo.productoId)) continue;
      // La caja que se recordaba pudo haberse sacado del producto desde entonces.
      const presentacionId =
        recuerdo.presentacionId &&
        (this.porId.get(recuerdo.productoId)?.presentaciones ?? []).some((p) => p.id === recuerdo.presentacionId)
          ? recuerdo.presentacionId
          : null;
      return {
        productoId: recuerdo.productoId,
        por: 'memoria',
        enBultos: presentacionId !== null || (recuerdo.enBultos ?? this.sugiereBulto(renglon)),
        ...enLaPresentacion(presentacionId),
      };
    }
    return null;
  }

  private porParecido(renglon: RenglonParaEmparejar): Propuesta | null {
    const firma = firmar(renglon.nombre);
    if (firma.tokens.size === 0) return null;

    let mejor: { producto: ProductoParaEmparejar; puntaje: number } | null = null;
    let segundo = 0;
    for (const candidato of this.firmas) {
      const puntaje = parecido(firma, candidato.firma);
      if (mejor === null || puntaje > mejor.puntaje) {
        segundo = mejor?.puntaje ?? 0;
        mejor = { producto: candidato.producto, puntaje };
      } else if (puntaje > segundo) {
        segundo = puntaje;
      }
    }

    if (mejor === null || mejor.puntaje < UMBRAL || mejor.puntaje - segundo < VENTAJA) return null;
    return { productoId: mejor.producto.id, por: 'parecido', enBultos: this.sugiereBulto(renglon) };
  }

  /** La unidad del renglón dice caja, saco o pack: viene en bultos. */
  private sugiereBulto(renglon: RenglonParaEmparejar): boolean {
    return renglon.unidad !== null && UNIDADES_DE_BULTO.test(renglon.unidad.trim());
  }
}

/**
 * Cuánto tiene que parecerse el nombre para proponerlo, y por cuánto tiene que
 * ganarle al segundo. Calibrado para que "COCA COLA ZERO 1.5L" proponga la
 * Coca-Cola Zero de 1,5 L y no la de 3 L, y para que "QUESO" a secas no
 * proponga ninguno de los cinco quesos.
 */
const UMBRAL = 0.45;
const VENTAJA = 0.05;
/**
 * Cuánto tiene que parecerse el nombre para que el SKU sea seguro. Más bajo
 * que `UMBRAL` a propósito: el código ya coincidió, y lo que se busca es
 * descartar la casualidad ("CERV ESCUDO LT 470" con tu "Pan amasado"), no que
 * el proveedor escriba el nombre igual que tú.
 */
const PARECIDO_PARA_CREERLE_AL_SKU = 0.3;

const UNIDADES_DE_BULTO =
  /^(CJ|CJA|CJS|CAJ|CAJA|CAJAS|BULTO|BULTOS|BTO|SACO|SACOS|SCO|PACK|PAQ|PQT|DISPLAY|DSP|FARDO|FDO|BANDEJA|BDJ|BOLSON)\b/i;

/**
 * EL CÓDIGO COMO CÓDIGO DE BARRAS, O NULL SI NO LO ES.
 *
 * Es código de barras si tiene el largo de uno (8, 12, 13 o 14 dígitos) y su
 * dígito verificador cuadra. Se lleva a 14 dígitos con ceros adelante, que es
 * como el estándar hace iguales el EAN13 "780…" y el "0780…" que mandan
 * algunos sistemas. Lo demás (el "4512" interno, el "CER-350") no es.
 */
export function comoGtin(codigo: string): string | null {
  const limpio = codigo.trim();
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(limpio)) return null;
  if (/^0+$/.test(limpio)) return null;
  const cuerpo = limpio.slice(0, -1);
  if (digitoVerificadorEan(cuerpo) !== limpio.slice(-1)) return null;
  return limpio.padStart(14, '0');
}

/**
 * Lo que sirve como código interno para recordar: al menos dos caracteres y no
 * puros ceros ni rayas. "0", "-" o "S/C" lo ponen algunos proveedores a todo.
 */
export function esCodigoUtil(codigo: string): boolean {
  const limpio = codigo.trim().toUpperCase();
  if (limpio.length < 2) return false;
  if (/^[0\-./ ]+$/.test(limpio)) return false;
  return !['S/C', 'SC', 'SIN', 'N/A', 'NA', 'SN', 'S/N'].includes(limpio);
}

/** Los códigos que aparecen en más de un renglón de la misma factura. */
export function codigosRepetidos(renglones: Array<{ codigos: CodigoDelRenglon[] }>): Set<string> {
  const vistos = new Set<string>();
  const repetidos = new Set<string>();
  for (const renglon of renglones) {
    for (const valor of new Set(renglon.codigos.map((c) => c.valor.trim()))) {
      if (vistos.has(valor)) repetidos.add(valor);
      vistos.add(valor);
    }
  }
  return repetidos;
}

/**
 * El código de la caja (DUN14 o GTIN-14) es el de la unidad con un dígito
 * adelante que dice el empaque, y el verificador recalculado. Sacando ese
 * dígito y recalculando se vuelve al EAN13 de la unidad.
 */
function unidadDeLaCaja(gtin: string): string | null {
  if (gtin[0] === '0') return null;
  const doce = gtin.slice(1, 13);
  return ('0' + doce + digitoVerificadorEan(doce)).padStart(14, '0');
}

function digitoVerificadorEan(digitos: string): string {
  let suma = 0;
  for (let i = 0; i < digitos.length; i++) {
    const d = Number(digitos[digitos.length - 1 - i]);
    suma += i % 2 === 0 ? d * 3 : d;
  }
  return String((10 - (suma % 10)) % 10);
}

// ---------- El parecido entre dos nombres ----------

interface Firma {
  tokens: Set<string>;
  trigramas: Set<string>;
}

const SINONIMOS: Record<string, string> = {
  LT: 'L', LTS: 'L', LTR: 'L', LITRO: 'L', LITROS: 'L',
  CC: 'ML', MLS: 'ML',
  GR: 'G', GRS: 'G', GRM: 'G', GRAMO: 'G', GRAMOS: 'G',
  KGS: 'KG', KILO: 'KG', KILOS: 'KG',
  UN: 'U', UND: 'U', UNI: 'U', UNID: 'U', UNIDAD: 'U', UNIDADES: 'U',
};

/** Palabras que no distinguen un producto de otro. */
const RELLENO = new Set(['X', 'DE', 'DEL', 'LA', 'EL', 'CON', 'Y', 'EN', 'P', 'C']);

function firmar(texto: string): Firma {
  const plano = texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    // "1,5" y "1.5" son el mismo número; "1.5L" es número y unidad.
    .replace(/(\d)[.,](\d)/g, '$1P$2')
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/(\d)([A-Z])/g, '$1 $2')
    .replace(/([A-Z])(\d)/g, '$1 $2')
    .replace(/(\d) P (\d)/g, '$1P$2');

  const tokens = new Set(
    plano
      .split(' ')
      .filter((t) => t !== '' && !RELLENO.has(t))
      .map((t) => SINONIMOS[t] ?? t),
  );

  const trigramas = new Set<string>();
  for (const token of tokens) {
    const relleno = ` ${token} `;
    for (let i = 0; i + 3 <= relleno.length; i++) trigramas.add(relleno.slice(i, i + 3));
  }
  return { tokens, trigramas };
}

/**
 * Mitad palabras enteras, mitad pedazos de tres letras. Las palabras dan peso a
 * lo que coincide completo ("ZERO", "1P5"); los pedazos rescatan las
 * abreviaturas ("BEB" dentro de "BEBIDA").
 */
function parecido(a: Firma, b: Firma): number {
  return 0.5 * dice(a.tokens, b.tokens) + 0.5 * dice(a.trigramas, b.trigramas);
}

function dice(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let comunes = 0;
  for (const x of a) if (b.has(x)) comunes += 1;
  return (2 * comunes) / (a.size + b.size);
}
