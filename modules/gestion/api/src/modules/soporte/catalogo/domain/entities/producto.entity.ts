import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { CodigoIla, esCodigoIla } from '@shared/domain/impuesto-a-las-bebidas';
import { CodigoProducto } from '../value-objects/codigo-producto.vo';
import {
  armarPresentacion,
  precioDePresentacion,
  type DatosDePresentacion,
  type OrigenDePresentacion,
  type Presentacion,
} from '../presentaciones';
import { ProductoCreado } from '../events/producto-creado.event';
import { PrecioActualizado } from '../events/precio-actualizado.event';
import { PrecioDePresentacionActualizado } from '../events/precio-de-presentacion-actualizado.event';
import { ComoSeReponeCambiado } from '../events/como-se-repone-cambiado.event';
import { StockMinimoCambiado } from '../events/stock-minimo-cambiado.event';
import type { ProductoJuntado } from '../events/producto-juntado.event';
import { CostoActualizado, type OrigenDelCosto } from '../events/costo-actualizado.event';
import { NombreProductoVacioException } from '../../catalogo.exceptions';
import { PrecioInvalidoException } from '../../catalogo.exceptions';
import { CostoInvalidoException } from '../../catalogo.exceptions';
import { StockMinimoInvalidoException } from '../../catalogo.exceptions';
import { StockInicialInvalidoException } from '../../catalogo.exceptions';
import { EscalonDePrecioInvalidoException } from '../../catalogo.exceptions';
import { ProductoYaActivoException } from '../../catalogo.exceptions';
import { ProductoYaInactivoException } from '../../catalogo.exceptions';
import { CodigoIlaInvalidoException } from '../../catalogo.exceptions';
import { PresentacionInvalidaException, SkuInvalidoException } from '../../catalogo.exceptions';

export interface ProductoProps {
  nombre: string;
  /** Opcional: hay productos sin código (RN-02); si existe, único por tenant (RN-03). */
  codigo: CodigoProducto | null;
  /**
   * LOS OTROS CÓDIGOS DE BARRA DE LA MISMA MERCADERÍA.
   *
   * La misma bebida convive en góndola con dos envases distintos, y cada uno
   * trae su código: el de la botella vieja y el de la nueva, el de la promo del
   * proveedor, el importado y el nacional. Con un solo código, la pistola no
   * encontraba el segundo y el cajero daba de alta el producto otra vez: dos
   * fichas para la misma mercadería, el stock partido en dos y ninguna de las
   * dos diciendo la verdad.
   *
   * Son códigos EQUIVALENTES, no variantes: el mismo precio, el mismo stock, el
   * mismo producto. Una presentación distinta que se vende a otro precio es
   * otro producto, no otro código de este.
   */
  codigosAlternativos: CodigoProducto[];
  /**
   * LA MARCA, para saber cuál se mueve y cuál está parada.
   *
   * La botillería vive de tener las veinte marcas, y el aviso de stock mínimo
   * no le sirve para eso: avisa cuando ya no queda, no cuando una marca lleva
   * un mes ocupando góndola sin venderse. Es texto libre porque el comerciante
   * la escribe como la conoce, y una lista cerrada la tendría desactualizada
   * desde el primer proveedor nuevo.
   */
  marca: string | null;
  /**
   * LA CATEGORÍA: "Cervezas", "Whisky", "Confites", "Cigarros".
   *
   * Es lo que le da forma a la góndola y al informe: cuánto vendí de cerveza
   * este mes, qué parte del catálogo es alcohol, qué mostrar en el POS cuando
   * el cajero toca "Vinos". Texto libre, como la marca, y por la misma razón:
   * cada negocio nombra sus pasillos como los conoce, y una lista cerrada
   * obligaría a meter "Vaper" en "Otros" el primer día.
   */
  categoria: string | null;
  /** Texto libre definido por el usuario: KG, Botella, Bulto, Porción… */
  unidad: string;
  /** Precio base del catálogo; los overrides por cliente viven en PrecioCliente. */
  precio: Money;
  /** Opcional: null = sin definir (RN-05). */
  costo: Money | null;
  tasaIvaDefault: TasaIva;
  /** Umbral de alerta que consume inventario; admite decimales (kg) (RN-07). */
  stockMinimo: number;
  activo: boolean;
  /**
   * LAS PRESENTACIONES: la lata, el six-pack, la caja; el saco de 25 kg; la
   * palta de a una cuando se vende por kilo (ver `presentaciones.ts`).
   *
   * Reemplazan a los tres mecanismos de un solo tamaño que había (el bulto de
   * compra, el pack de venta y la segunda unidad). Los campos viejos se siguen
   * leyendo y escribiendo, pero salen de acá: `presentacion` y
   * `unidadesPorBulto`, `unidadesPorPack` y `precioPack`, y los tres de la
   * unidad alternativa.
   *
   * El stock se lleva SIEMPRE en la unidad base: guardar sacos obligaría a
   * convertir en cada venta y a decidir qué hacer con medio saco.
   */
  presentaciones: Presentacion[];
  /**
   * EL SKU: el código propio del negocio, aparte del código de barras.
   *
   * La distribuidora y la bodega se ordenan por su código interno ("CR-470"),
   * que es el que está en su lista de precios y en el Excel del sistema viejo, y
   * el código de barras no sirve para eso (hay productos sin código y productos
   * con tres). Opcional, único por negocio, guardado en mayúsculas.
   */
  sku: string | null;
  /**
   * `true` si es una bebida alcohólica.
   *
   * Existe para la restricción horaria: en Chile la Ley de Alcoholes fija una
   * franja y venderlo fuera de ella arriesga la patente. Es un dato del
   * PRODUCTO y no del rubro porque una botillería también vende bebidas y snacks
   * que se pueden vender a cualquier hora.
   */
  esAlcohol: boolean;
  /**
   * `true` para lo que la cocina ARMA y no se guarda en góndola: un lomo a lo
   * pobre, una pizza. No lleva stock propio; lo que baja son sus insumos, por
   * la receta, cuando el plato sale de la cocina.
   */
  sePrepara: boolean;
  /**
   * EN QUÉ PRODUCTO QUEDÓ ESTA FICHA, si se juntó como presentación de otro
   * (el six-pack cargado aparte que pasó a ser el six-pack de la lata), y
   * cuánto de esa base trae una. Lo lee el inventario para que lo que todavía
   * apunte a esta ficha (la nota de crédito de una boleta de antes, el traspaso
   * en camino) mueva la base y no una ficha desactivada (revisión del 24-10).
   * Ausente o `null` = no se juntó.
   */
  juntadoEn?: { productoId: string; equivalencia: number } | null;
  /**
   * Lo que se cobra por el envase cuando el cliente NO trae uno vacío.
   *
   * No es parte del precio de la bebida: es una garantía que se devuelve al
   * traer el casco. Por eso va como línea aparte del documento y no sumada al
   * precio — el cliente tiene que ver cuánto es envase y cuánto es producto,
   * porque eso es lo que le van a devolver.
   *
   * `null` = este producto no tiene envase retornable.
   */
  depositoEnvase: Money | null;
  /**
   * EL ESCALÓN MAYORISTA: 1 a 9 un precio, 10 a 49 otro, 50 o más otro.
   *
   * Así cotiza la bodega, y no se puede armar con lo que ya había: el precio por
   * cliente es un acuerdo con una persona, y la promo "llevando 3" es UN umbral
   * con un descuento, no una lista de precios. Sin esto, el que atiende hacía la
   * cuenta a mano y escribía el precio en la línea, que es exactamente donde se
   * pierde el margen.
   *
   * Ordenados por `desde` de menor a mayor. Vacío = este producto se vende a un
   * solo precio.
   */
  escalonesDePrecio: EscalonDePrecio[];
  /**
   * LO MÍNIMO QUE SE PUEDE LLEVAR DE ESTE PRODUCTO.
   *
   * La bodega no vende menos de una caja: vender una unidad suelta al precio
   * mayorista es regalar el margen, y hasta acá nada lo impedía. `null` = se
   * vende de a uno, que es el caso normal.
   */
  minimoDeVenta: number | null;
  /**
   * DÓNDE ESTÁ GUARDADO: el pasillo, el rack, la estantería.
   *
   * En un depósito con miles de productos, el que arma el pedido tiene que
   * poder encontrarlo. Es texto libre porque cada bodega nombra su depósito
   * como quiere, y una lista cerrada estaría desactualizada al primer cambio.
   */
  ubicacion: string | null;
  /**
   * QUÉ IMPUESTO A LAS BEBIDAS PAGA, con el código del SII ('24' licores, '25'
   * vinos, '26' cervezas, '27' bebidas, '271' bebidas con mucha azúcar), o
   * `null` si no paga.
   *
   * La botillería lo paga en la factura del proveedor y no lo recupera: es
   * costo. Con esto la compra anotada a mano lo suma igual que la que entra
   * desde el XML, y el margen sale con el costo verdadero. Se guarda el código y
   * no la tasa: la tasa la fija la ley, y si cambia se corrige una tabla en vez
   * de dos mil productos (ver `impuesto-a-las-bebidas.ts`).
   */
  codigoIla: CodigoIla | null;
}

/** Un renglón de la lista mayorista: desde esta cantidad, este precio. */
export interface EscalonDePrecio {
  /** A partir de cuántas unidades aplica. Siempre 2 o más. */
  desde: number;
  precio: Money;
}

/** Los campos corregibles de un producto ya cargado. Ausente = no se toca. */
export interface CambiosProducto {
  nombre?: string;
  /** `null` le saca el código (RN-02). */
  codigo?: CodigoProducto | null;
  /** `null` le saca la marca. */
  marca?: string | null;
  /** `null` o vacío le saca la categoría. */
  categoria?: string | null;
  unidad?: string;
  precio?: Money;
  /** `null` lo deja sin definir (RN-05). */
  costo?: Money | null;
  tasaIvaDefault?: TasaIva;
  stockMinimo?: number;
  esAlcohol?: boolean;
  sePrepara?: boolean;
  /** `null` lo saca: vuelve a venderse de a uno. */
  minimoDeVenta?: number | null;
  /** `null` o vacío lo deja sin ubicación. */
  ubicacion?: string | null;
  /** `null` lo deja sin impuesto a las bebidas. */
  codigoIla?: CodigoIla | null;
  /** `null` o vacío le saca el SKU. La unicidad la mira el caso de uso. */
  sku?: string | null;
}

/** Cómo se compra el producto. `null` en cualquiera de los dos lo saca. */
export interface Fraccionamiento {
  presentacion: string | null;
  unidadesPorBulto: number | null;
}

export interface CrearProductoProps {
  nombre: string;
  /** La marca, para la rotación. Texto libre. */
  marca?: string | null;
  /** La categoría ("Cervezas", "Confites"). Texto libre. */
  categoria?: string | null;
  /** `true` si es bebida alcohólica (para la restricción horaria). */
  esAlcohol?: boolean;
  sePrepara?: boolean;
  precio: Money;
  tasaIvaDefault: TasaIva;
  codigo?: CodigoProducto | null;
  unidad?: string;
  costo?: Money | null;
  stockMinimo?: number;
  /** El impuesto a las bebidas que paga, o nada. */
  codigoIla?: CodigoIla | null;
  /** El código propio del negocio. La unicidad la mira el caso de uso. */
  sku?: string | null;
  /**
   * Lo que hay en el local donde se crea (la carga inicial desde Excel). No se
   * guarda en el producto: viaja en `producto.creado` para que inventario abra
   * la ficha de ese local con esa cantidad. Sin valor, la ficha nace en 0.
   */
  stockInicial?: number;
}

/**
 * Producto del catálogo GLOBAL del tenant: nace con UN precio para todos, sin
 * herencia por cliente. Los precios por cliente son overrides opcionales, en el
 * agregado `PrecioCliente`.
 *
 * Es al revés de como estaba en el sistema anterior, donde cada cliente podía
 * heredar su propia versión del producto: eso obligaba a resolver la herencia
 * en cada consulta y hacía que "cambiar el precio" no significara nada preciso.
 */
export class Producto extends AggregateRoot<ProductoProps> {
  private constructor(props: ProductoProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(props: CrearProductoProps): Producto {
    const nombre = Producto.validarNombre(props.nombre);
    Producto.validarPrecio(props.precio);
    const costo = props.costo ?? null;
    Producto.validarCosto(costo);
    const stockMinimo = props.stockMinimo ?? 0;
    Producto.validarStockMinimo(stockMinimo);
    if (props.stockInicial !== undefined && (!Number.isFinite(props.stockInicial) || props.stockInicial < 0)) {
      throw new StockInicialInvalidoException(props.stockInicial);
    }

    const producto = new Producto({
      nombre,
      codigo: props.codigo ?? null,
      codigosAlternativos: [],
      marca: props.marca?.trim() || null,
      categoria: props.categoria?.trim() || null,
      unidad: (props.unidad ?? '').trim(),
      precio: props.precio,
      costo,
      tasaIvaDefault: props.tasaIvaDefault,
      stockMinimo,
      activo: true,
      presentaciones: [],
      sku: Producto.validarSku(props.sku ?? null),
      esAlcohol: props.esAlcohol ?? false,
      sePrepara: props.sePrepara ?? false,
      depositoEnvase: null,
      escalonesDePrecio: [],
      minimoDeVenta: null,
      ubicacion: null,
      codigoIla: Producto.validarCodigoIla(props.codigoIla ?? null),
    });
    producto.record(
      new ProductoCreado(
        producto.id.toString(),
        producto.nombre,
        producto.codigo?.valor ?? null,
        producto.precio,
        producto.sePrepara,
        props.stockInicial ?? null,
      ),
    );
    return producto;
  }

  static desdePersistencia(props: ProductoProps, id: UniqueEntityId): Producto {
    return new Producto(props, id);
  }

  get nombre(): string {
    return this.props.nombre;
  }

  get codigo(): CodigoProducto | null {
    return this.props.codigo;
  }

  /** La marca, o `null` si no se cargó. */
  get marca(): string | null {
    return this.props.marca;
  }

  /** La categoría, o `null` si no se cargó. */
  get categoria(): string | null {
    return this.props.categoria;
  }

  /** Los otros códigos con los que la pistola encuentra este mismo producto. */
  get codigosAlternativos(): readonly CodigoProducto[] {
    return this.props.codigosAlternativos;
  }

  /** Todos los códigos que apuntan a este producto, el principal primero. */
  get todosLosCodigos(): CodigoProducto[] {
    return [
      ...(this.props.codigo !== null ? [this.props.codigo] : []),
      ...this.props.codigosAlternativos,
    ];
  }

  /**
   * Suma otro código de barras a este producto.
   *
   * Repetir el que ya tiene no es un error que valga la pena mostrarle al
   * cajero: quiso que ese código encuentre este producto, y ya lo encuentra.
   */
  agregarCodigo(codigo: CodigoProducto): void {
    if (this.props.codigo?.equals(codigo) === true) return;
    this.noEsDeUnaPresentacion(codigo);
    if (this.props.codigosAlternativos.some((c) => c.equals(codigo))) return;
    // Sin código principal, el primero que entra ocupa ese lugar: es el que se
    // muestra en los listados y el que viaja al documento.
    if (this.props.codigo === null) {
      this.props.codigo = codigo;
      return;
    }
    this.props.codigosAlternativos.push(codigo);
  }

  /**
   * Saca un código de este producto.
   *
   * Sacar el PRINCIPAL asciende al primer alternativo: dejarlo sin código
   * principal cuando todavía tiene otros sería esconderle a los listados un
   * código que la pistola igual encuentra.
   */
  quitarCodigo(codigo: CodigoProducto): void {
    if (this.props.codigo?.equals(codigo) === true) {
      this.props.codigo = this.props.codigosAlternativos.shift() ?? null;
      return;
    }
    this.props.codigosAlternativos = this.props.codigosAlternativos.filter(
      (c) => !c.equals(codigo),
    );
  }

  get unidad(): string {
    return this.props.unidad;
  }

  get depositoEnvase(): Money | null {
    return this.props.depositoEnvase;
  }

  /** `true` si este producto se vende con envase retornable. */
  tieneEnvaseRetornable(): boolean {
    return this.props.depositoEnvase !== null;
  }

  /** Define (o saca) el depósito del envase. */
  definirDepositoEnvase(deposito: Money | null): void {
    if (deposito !== null) {
      Producto.validarPrecio(deposito);
    }
    this.props.depositoEnvase = deposito;
  }

  // ---------- Las presentaciones ----------

  /** La lata, el six-pack y la caja: todas las formas de este producto, en el orden en que se cargaron. */
  get presentaciones(): readonly Presentacion[] {
    return this.props.presentaciones;
  }

  /** La presentación con ese id, o `undefined`. */
  presentacionConId(id: string): Presentacion | undefined {
    return this.props.presentaciones.find((p) => p.id === id);
  }

  /** La presentación que tiene ese código de barras (con su gemelo de 12 o 13 dígitos), o `undefined`. */
  presentacionPorCodigo(codigo: CodigoProducto): Presentacion | undefined {
    const formas = codigo.formas;
    return this.props.presentaciones.find((p) => p.codigos.some((c) => formas.includes(c.valor)));
  }

  /** Los códigos de todas sus presentaciones. */
  get codigosDePresentaciones(): CodigoProducto[] {
    return this.props.presentaciones.flatMap((p) => p.codigos);
  }

  /**
   * Reemplaza la lista entera, que es como la manda la ficha.
   *
   * Lo que viene con el id de una que ya estaba la corrige (y conserva de qué
   * campo viejo vino); lo que viene sin id es nueva; la que no viene, se saca.
   * Se valida TODO antes de tocar nada: una presentación mal escrita deja la
   * lista como estaba.
   *
   * Un código de barras no puede ser a la vez del producto y de una de sus
   * presentaciones, ni de dos presentaciones: la pistola no sabría si cobrar la
   * lata o la caja. Que no lo tenga OTRO producto lo mira el caso de uso, que es
   * quien ve a los demás.
   */
  definirPresentaciones(lista: DatosDePresentacion[]): void {
    const actuales = new Map(this.props.presentaciones.map((p) => [p.id, p]));
    const nuevas = lista.map((datos) =>
      armarPresentacion(datos, datos.id ? actuales.get(datos.id) : undefined),
    );
    this.validarPresentaciones(nuevas);
    const antes = this.preciosDePresentaciones();
    this.props.presentaciones = nuevas;
    this.anotarPreciosDePresentaciones(antes);
  }

  /** Suma UNA presentación a las que ya tiene. Devuelve la que quedó guardada. */
  agregarPresentacion(datos: DatosDePresentacion): Presentacion {
    const nueva = armarPresentacion({ ...datos, id: null }, undefined);
    const lista = [...this.props.presentaciones, nueva];
    this.validarPresentaciones(lista);
    const antes = this.preciosDePresentaciones();
    this.props.presentaciones = lista;
    this.anotarPreciosDePresentaciones(antes);
    return nueva;
  }

  /** Lo que se cobra hoy por una de cada presentación, por id. */
  private preciosDePresentaciones(): Map<string, number> {
    return new Map(this.props.presentaciones.map((p) => [p.id, this.precioDePresentacion(p)]));
  }

  /**
   * EL PRECIO DE UNA PRESENTACIÓN, A LA BITÁCORA (revisión del 24-10): como el
   * del producto. Uno por cada presentación cuyo precio de venta cambió, y por
   * cada una nueva. La que se sacó no cambia de precio: se deja de vender.
   */
  private anotarPreciosDePresentaciones(antes: Map<string, number>): void {
    for (const presentacion of this.props.presentaciones) {
      const ahora = this.precioDePresentacion(presentacion);
      const anterior = antes.get(presentacion.id);
      if (anterior === ahora) continue;
      this.record(
        new PrecioDePresentacionActualizado(
          this.id.toString(),
          presentacion.id,
          presentacion.nombre,
          anterior === undefined ? null : Money.desdePesos(anterior),
          Money.desdePesos(ahora),
        ),
      );
    }
  }

  private validarPresentaciones(lista: Presentacion[]): void {
    const nombres = new Set<string>();
    const codigos = new Map<string, string>();
    const propios = this.todosLosCodigos.flatMap((c) => c.formas);
    for (const p of lista) {
      const clave = p.nombre.toLowerCase();
      if (nombres.has(clave)) {
        throw new PresentacionInvalidaException(`hay dos que se llaman "${p.nombre}": ponle otro nombre a una`);
      }
      nombres.add(clave);
      for (const codigo of p.codigos) {
        if (codigo.formas.some((f) => propios.includes(f))) {
          throw new PresentacionInvalidaException(
            `el código ${codigo.valor} ya es de "${this.props.nombre}" suelto; la caja o el pack tiene que traer su propio código`,
          );
        }
        const otra = codigo.formas.map((f) => codigos.get(f)).find((n) => n !== undefined);
        if (otra !== undefined) {
          throw new PresentacionInvalidaException(`"${otra}" y "${p.nombre}" tienen el mismo código ${codigo.valor}`);
        }
        for (const f of codigo.formas) codigos.set(f, p.nombre);
      }
    }
  }

  /**
   * Cuánto se cobra por UNA de esa presentación: la suya, o la cuenta de la
   * unidad base por lo que trae.
   */
  precioDePresentacion(presentacion: Presentacion): number {
    return precioDePresentacion(presentacion, this.props.precio);
  }

  /** La presentación que escribe cada ruta vieja, si existe. */
  private presentacionDeOrigen(origen: OrigenDePresentacion): Presentacion | undefined {
    return this.props.presentaciones.find((p) => p.origen === origen);
  }

  /**
   * Escribe (o saca, con `null`) la presentación de una ruta vieja. Si ya
   * existe se corrige en su lugar: así la caja que el comerciante ya usa no
   * cambia de id y lo que la factura recordaba de ella sigue valiendo.
   */
  private escribirPresentacionDeOrigen(
    origen: OrigenDePresentacion,
    datos: Omit<DatosDePresentacion, 'id' | 'codigos'> | null,
  ): void {
    const actual = this.presentacionDeOrigen(origen);
    if (datos === null) {
      if (actual !== undefined) {
        this.props.presentaciones = this.props.presentaciones.filter((p) => p !== actual);
      }
      return;
    }
    // Si el nombre choca con otra presentación (la ficha nueva ya cargó una
    // "Caja"), se le agrega de dónde viene en vez de rechazar la ruta vieja.
    const ocupado = (nombre: string) =>
      this.props.presentaciones.some((p) => p !== actual && p.nombre.toLowerCase() === nombre.toLowerCase());
    const nombre = ocupado(datos.nombre) ? `${datos.nombre} (${origen})` : datos.nombre;
    const armada = armarPresentacion({ ...datos, nombre, id: actual?.id ?? null, codigos: actual?.codigos ?? [] }, actual);
    armada.origen = origen;
    this.props.presentaciones =
      actual === undefined
        ? [...this.props.presentaciones, armada]
        : this.props.presentaciones.map((p) => (p === actual ? armada : p));
  }

  /**
   * LA PRESENTACIÓN DE COMPRA DE SIEMPRE: la que escribió la ruta vieja del
   * bulto o, si no hay, la primera que sirve para comprar. Es la que usa la
   * factura que dice "en bultos" sin decir cuál.
   */
  get presentacionDeCompra(): Presentacion | undefined {
    return this.presentacionDeOrigen('bulto') ?? this.props.presentaciones.find((p) => p.paraComprar);
  }

  // ---------- Los campos viejos, leídos de las presentaciones ----------

  get unidadesPorPack(): number | null {
    return this.presentacionDeOrigen('pack')?.equivalencia ?? null;
  }

  get precioPack(): Money | null {
    const pack = this.presentacionDeOrigen('pack');
    return pack === undefined ? null : Money.desdePesos(this.precioDePresentacion(pack));
  }

  /** `true` si este producto se puede vender por pack además de por unidad. */
  seVendePorPack(): boolean {
    return this.presentacionDeOrigen('pack') !== undefined;
  }

  /**
   * Define (o saca) el pack de venta, por la ruta vieja.
   *
   * Los dos valores van juntos: un pack sin precio, o un precio sin cantidad, no
   * se puede vender. Si falta uno, se saca.
   */
  definirPack(unidades: number | null, precio: Money | null): void {
    if (unidades === null || precio === null || !Number.isFinite(unidades) || unidades <= 0) {
      this.escribirPresentacionDeOrigen('pack', null);
      return;
    }
    Producto.validarPrecio(precio);
    this.escribirPresentacionDeOrigen('pack', {
      nombre: `Pack de ${String(unidades).replace('.', ',')}`,
      equivalencia: unidades,
      precio,
      paraVender: true,
      paraComprar: false,
    });
  }

  get unidadAlternativa(): string | null {
    return this.presentacionDeOrigen('alternativa')?.nombre ?? null;
  }

  get precioUnidadAlternativa(): Money | null {
    const alternativa = this.presentacionDeOrigen('alternativa');
    return alternativa === undefined ? null : Money.desdePesos(this.precioDePresentacion(alternativa));
  }

  get equivalenciaUnidadAlternativa(): number | null {
    return this.presentacionDeOrigen('alternativa')?.equivalencia ?? null;
  }

  /** `true` si este producto se puede vender además en una segunda unidad. */
  seVendeEnDosUnidades(): boolean {
    return this.presentacionDeOrigen('alternativa') !== undefined;
  }

  /**
   * Define (o saca) la segunda unidad de venta, por la ruta vieja.
   *
   * Los tres van juntos por la misma razón que el pack: una unidad sin precio no
   * se puede cobrar, y un precio sin equivalencia no se puede descontar del
   * stock. Si falta uno, se saca.
   */
  definirUnidadAlternativa(
    unidad: string | null,
    precio: Money | null,
    equivalencia: number | null,
  ): void {
    const nombre = (unidad ?? '').trim();
    if (
      nombre === '' ||
      precio === null ||
      equivalencia === null ||
      !Number.isFinite(equivalencia) ||
      equivalencia <= 0
    ) {
      this.escribirPresentacionDeOrigen('alternativa', null);
      return;
    }
    Producto.validarPrecio(precio);
    this.escribirPresentacionDeOrigen('alternativa', {
      nombre,
      equivalencia,
      precio,
      paraVender: true,
      paraComprar: false,
    });
  }

  get minimoDeVenta(): number | null {
    return this.props.minimoDeVenta;
  }

  get ubicacion(): string | null {
    return this.props.ubicacion;
  }

  /**
   * Fija lo mínimo que se puede llevar. `null` o menos de 2 lo saca: "mínimo 1"
   * no es un mínimo, es vender de a uno.
   */
  definirMinimoDeVenta(minimo: number | null): void {
    this.props.minimoDeVenta =
      minimo === null || !Number.isFinite(minimo) || minimo < 2 ? null : minimo;
  }

  /** Dónde está guardado en el depósito. Vacío lo deja sin ubicación. */
  definirUbicacion(ubicacion: string | null): void {
    this.props.ubicacion = (ubicacion ?? '').trim() || null;
  }

  /** El impuesto a las bebidas que paga, o `null` si no paga. */
  get codigoIla(): CodigoIla | null {
    return this.props.codigoIla ?? null;
  }

  /**
   * Fija el impuesto a las bebidas que paga. `null` se lo saca.
   *
   * Afecta lo que se compre de aquí en adelante: las compras ya anotadas
   * guardan el impuesto que pagaron, igual que cada venta guarda su IVA.
   */
  definirCodigoIla(codigo: CodigoIla | null): void {
    this.props.codigoIla = Producto.validarCodigoIla(codigo);
  }

  get escalonesDePrecio(): ReadonlyArray<EscalonDePrecio> {
    return this.props.escalonesDePrecio;
  }

  /**
   * El precio que corresponde a esa cantidad, o `null` si no hay escalón que
   * aplique y manda el precio de lista.
   *
   * Gana el escalón MÁS ALTO que la cantidad alcanza: comprando 60 con escalones
   * en 10 y en 50, se paga el de 50.
   */
  precioPorCantidad(cantidad: number): Money | null {
    let elegido: EscalonDePrecio | null = null;
    for (const escalon of this.props.escalonesDePrecio) {
      if (cantidad >= escalon.desde && (elegido === null || escalon.desde > elegido.desde)) {
        elegido = escalon;
      }
    }
    return elegido?.precio ?? null;
  }

  /**
   * Define (o borra) la lista mayorista.
   *
   * Se ordena acá y no en la pantalla: el orden es parte de la regla, no de cómo
   * se muestra. Un escalón desde 1 no existe —eso es el precio de lista— y dos
   * escalones desde la misma cantidad son una contradicción, así que gana el
   * último que se mandó.
   */
  definirEscalonesDePrecio(escalones: EscalonDePrecio[]): void {
    const porDesde = new Map<number, Money>();
    for (const escalon of escalones) {
      const desde = Math.round(escalon.desde);
      if (!Number.isFinite(desde) || desde < 2) {
        throw new EscalonDePrecioInvalidoException(
          'un escalón empieza en 2 unidades o más; con 1 no es un escalón, es el precio de lista',
        );
      }
      if (escalon.precio.esNegativo() || escalon.precio.pesos === 0) {
        throw new EscalonDePrecioInvalidoException(
          `el precio del escalón desde ${desde} tiene que ser mayor que cero`,
        );
      }
      porDesde.set(desde, escalon.precio);
    }
    this.props.escalonesDePrecio = [...porDesde.entries()]
      .map(([desde, precio]) => ({ desde, precio }))
      .sort((a, b) => a.desde - b.desde);
  }

  get esAlcohol(): boolean {
    return this.props.esAlcohol;
  }

  /**
   * ¿Lo arma la cocina?
   *
   * Un plato NO tiene existencias propias: no hay "seis lomos en el depósito".
   * Lo que hay son los insumos, y esos bajan por la receta cuando el plato sale
   * de la cocina. Si además se le descontara stock al venderlo, su ficha
   * quedaría cada día más negativa sin querer decir nada, y la pantalla de
   * Stock pediría reponer un plato.
   */
  get sePrepara(): boolean {
    return this.props.sePrepara;
  }

  /**
   * Cambia si el producto lo arma la cocina.
   *
   * Es un dato del producto y no de la receta a propósito: hay platos que se
   * arman y todavía no tienen la receta cargada, y ya desde ese momento no
   * corresponde contarles existencias.
   */
  marcarSePrepara(sePrepara: boolean): void {
    if (this.props.sePrepara === sePrepara) return;
    this.props.sePrepara = sePrepara;
    // Inventario escucha esto para abrir o cerrar la ficha de stock. Solo se
    // registra cuando el valor CAMBIA: guardar el producto sin tocar el flag no
    // puede disparar la apertura ni el cierre de nada.
    this.record(new ComoSeReponeCambiado(this.id.toString(), sePrepara));
  }

  /** El nombre de la presentación de compra (ruta vieja del bulto). */
  get presentacion(): string | null {
    return this.presentacionDeCompra?.nombre ?? null;
  }

  /** Cuántas unidades base trae la presentación de compra (ruta vieja del bulto). */
  get unidadesPorBulto(): number | null {
    return this.presentacionDeCompra?.equivalencia ?? null;
  }

  /** `true` si este producto se compra por bulto y se vende fraccionado. */
  seFracciona(): boolean {
    return this.presentacionDeCompra !== undefined;
  }

  /**
   * Define (o saca) la presentación de compra, por la ruta vieja.
   *
   * Un factor que no sea un número positivo NO se guarda a medias: se saca. Un
   * producto con presentación "Saco de 25 kg" y factor 0 convertiría toda carga
   * a cero, que es peor que no tener fraccionamiento.
   */
  definirFraccionamiento(cambios: Fraccionamiento): void {
    const factor = cambios.unidadesPorBulto;
    if (factor === null || !Number.isFinite(factor) || factor <= 0) {
      this.escribirPresentacionDeOrigen('bulto', null);
      return;
    }
    const nombre = (cambios.presentacion ?? '').trim();
    const actual = this.presentacionDeOrigen('bulto');
    this.escribirPresentacionDeOrigen('bulto', {
      nombre: nombre !== '' ? nombre : `Bulto de ${String(factor).replace('.', ',')}`,
      equivalencia: factor,
      precio: actual?.precio ?? null,
      // Si en la ficha nueva ya la marcaron para vender también, se respeta.
      paraVender: actual?.paraVender ?? false,
      paraComprar: true,
    });
  }

  /**
   * Cuántas unidades BASE entran con esa cantidad de bultos.
   *
   * Con `presentacionId`, la de esa presentación (diez cajas de 24 son 240
   * latas). Sin él, la presentación de compra de siempre. Si el producto no
   * tiene ninguna, la cantidad pasa tal cual: así quien carga mercadería no
   * tiene que preguntar antes si este producto es especial.
   */
  unidadesDeBultos(bultos: number, presentacionId?: string | null): number {
    const elegida =
      (presentacionId ? this.presentacionConId(presentacionId) : undefined) ?? this.presentacionDeCompra;
    if (elegida === undefined) return bultos;
    return Math.round(bultos * elegida.equivalencia * 1000) / 1000;
  }

  // ---------- El SKU ----------

  /** El código propio del negocio, o `null`. */
  get sku(): string | null {
    return this.props.sku ?? null;
  }

  /** Pone (o saca, con `null` o vacío) el SKU. La unicidad la mira el caso de uso. */
  definirSku(sku: string | null): void {
    this.props.sku = Producto.validarSku(sku);
  }

  get precio(): Money {
    return this.props.precio;
  }

  get costo(): Money | null {
    return this.props.costo;
  }

  get tasaIvaDefault(): TasaIva {
    return this.props.tasaIvaDefault;
  }

  get stockMinimo(): number {
    return this.props.stockMinimo;
  }

  get activo(): boolean {
    return this.props.activo;
  }

  /**
   * RN-08: cambia el precio base y registra PrecioActualizado con el precio
   * anterior y el nuevo. Si el precio no cambia, es un no-op sin evento.
   */
  actualizarPrecio(nuevo: Money): void {
    Producto.validarPrecio(nuevo);
    if (nuevo.equals(this.props.precio)) {
      return;
    }
    const anterior = this.props.precio;
    this.props.precio = nuevo;
    this.record(new PrecioActualizado(this.id.toString(), anterior, nuevo));
  }

  /**
   * EL COSTO SE RECALCULA CON LO QUE ACABA DE ENTRAR, POR PROMEDIO PONDERADO.
   *
   * Compraste 10 kg a $800 y te quedaban 5 kg que te habían costado $600: de
   * ahí en adelante el kilo te cuesta $733, no $800 ni $600. Es la única
   * cuenta que refleja lo que de verdad tenés en la bodega, y es la que hace
   * que el margen de los reportes signifique algo.
   *
   * `netoPagado` es la plata de esa línea de la factura, SIN IVA: el IVA de
   * compra es crédito fiscal, no costo, y meterlo inflaría el costo un 19% y
   * haría que platos que ganan plata parezcan que pierden.
   *
   * TRES CASOS EN LOS QUE NO SE PONDERA, y en los tres el costo nuevo es el de
   * esta compra a secas:
   *
   * - **Sin costo cargado.** No hay con qué promediar. La primera compra lo
   *   fija, que es mejor que tratarlo como cero: cero subvaluaría el
   *   inventario para siempre.
   * - **Saldo en cero.** No quedaba nada de lo anterior, así que lo anterior no
   *   pesa.
   * - **Saldo negativo.** Ponderar contra un saldo bajo cero da un número sin
   *   significado, y el negativo es justamente la señal de que hay que contar.
   *
   * SE PONDERA CON LA CANTIDAD ENTERA QUE ENTRÓ, descarte incluido: esa
   * mercadería se pagó igual, y descontarla del divisor haría que lo que se
   * tiró encareciera lo que quedó.
   */
  ponderarCostoPorCompra(compra: {
    /** Lo que había en la ficha ANTES de esta entrada, en unidades de venta. */
    saldoPrevio: number;
    /** Lo que entró, ya convertido a unidades de venta. */
    unidadesIngresadas: number;
    /** La plata de esa línea de la factura, neta y en pesos. */
    netoPagado: number;
  }): void {
    if (!Number.isFinite(compra.unidadesIngresadas) || compra.unidadesIngresadas <= 0) return;
    if (!Number.isFinite(compra.netoPagado) || compra.netoPagado < 0) return;

    const costoDeEstaCompra = compra.netoPagado / compra.unidadesIngresadas;
    const anterior = this.props.costo;
    const sePondera =
      anterior !== null && Number.isFinite(compra.saldoPrevio) && compra.saldoPrevio > 0;

    // UNA SOLA REDONDEADA, AL FINAL. Redondear el costo de esta compra antes de
    // promediarlo arrastraría el error dos veces, y sobre un insumo que se
    // compra todas las semanas eso se nota al fin de mes.
    const nuevo = sePondera
      ? Math.round(
          (compra.saldoPrevio * (anterior).pesos + compra.netoPagado) /
            (compra.saldoPrevio + compra.unidadesIngresadas),
        )
      : Math.round(costoDeEstaCompra);

    this.actualizarCosto(Money.desdePesos(nuevo), 'compra');
  }

  /**
   * LA NOTA DE CRÉDITO DEL PROVEEDOR BAJA EL COSTO: saca del promedio la plata
   * de la nota y, si se devolvió mercadería, esas unidades.
   *
   *   costo nuevo = (saldoAntes × costo − rebaja) / (saldoAntes − unidadesQueSalen)
   *
   * Con devolución, la rebaja es la plata de la nota: devuelves 2 de 10
   * compradas a $1.000 y te acreditan $2.000, quedan 8 que costaron $8.000,
   * $1.000 cada uno.
   *
   * SIN DEVOLUCIÓN ES UNA REBAJA DE PRECIO DE LA FACTURA, Y SE REPARTE ENTRE
   * SUS UNIDADES (revisión del 28-11-2026). Compraste 10 a $1.000 y te
   * devuelven $2.000 por precio mal cobrado: cada una costó $200 menos. Si ya
   * vendiste 9, solo la que queda baja: $800. Antes toda la rebaja caía en la
   * unidad que quedaba y el costo quedaba en $0, y la compra siguiente
   * promediaba contra ese cero. Sin saber cuántas unidades traía la factura
   * (la nota sin su factura) no hay cómo repartirla, y el costo no se mueve.
   *
   * No se mueve cuando no hay con qué: sin costo cargado, sin stock antes, o si
   * no queda nada después (no hay unidades que valorizar). Nunca baja de cero.
   */
  corregirCostoPorNotaDeCredito(nota: {
    saldoAntes: number;
    unidadesQueSalen: number;
    netoDevuelto: number;
    /** Sin devolución: cuántas unidades de este producto traía la factura que corrige. */
    unidadesDeLaFactura?: number | null;
  }): void {
    const anterior = this.props.costo;
    if (anterior === null) return;
    if (!Number.isFinite(nota.saldoAntes) || nota.saldoAntes <= 0) return;
    if (!Number.isFinite(nota.netoDevuelto) || nota.netoDevuelto < 0) return;
    const salen = Math.max(nota.unidadesQueSalen, 0);
    const quedan = nota.saldoAntes - salen;
    if (quedan <= 0) return;
    let rebaja = nota.netoDevuelto;
    if (salen === 0) {
      const deLaFactura = nota.unidadesDeLaFactura ?? null;
      if (deLaFactura === null || !Number.isFinite(deLaFactura) || deLaFactura <= 0) return;
      rebaja = (nota.netoDevuelto * Math.min(nota.saldoAntes, deLaFactura)) / deLaFactura;
    }
    const nuevo = Math.max(0, Math.round((nota.saldoAntes * anterior.pesos - rebaja) / quedan));
    this.actualizarCosto(Money.desdePesos(nuevo), 'nota_credito');
  }

  /** RN-05: costo ≥ 0; null lo deja sin definir. */
  actualizarCosto(nuevo: Money | null, origen: OrigenDelCosto = 'manual'): void {
    Producto.validarCosto(nuevo);
    const anterior = this.props.costo;
    // Guardar el mismo costo de nuevo no es un cambio. Sin esta guarda, cada
    // compra al mismo precio dejaría un renglón en el historial que no cuenta
    // nada, y el historial se vuelve ilegible justo cuando hace falta leerlo.
    if (anterior === null && nuevo === null) return;
    if (anterior !== null && nuevo !== null && anterior.pesos === nuevo.pesos) return;

    this.props.costo = nuevo;
    // Sacarle el costo a un producto es una corrección a mano, no un costo
    // nuevo: no hay qué anotar en un historial de costos.
    if (nuevo !== null) {
      this.record(new CostoActualizado(this.id.toString(), anterior, nuevo, origen));
    }
  }

  /**
   * RN-06: margen porcentual sobre el costo = (precio − costo) / costo × 100.
   * Devuelve null si el costo no está definido O es cero (margen indefinido:
   * decisión documentada en spec.md — null en vez de excepción, para que los
   * listados no revienten con productos a medio cargar).
   */
  margenPct(): number | null {
    const costo = this.props.costo;
    if (costo === null || costo.esCero()) {
      return null;
    }
    return (this.props.precio.restar(costo).pesos / costo.pesos) * 100;
  }

  /** RN-01: el nombre nunca queda vacío. */
  renombrar(nuevoNombre: string): void {
    this.props.nombre = Producto.validarNombre(nuevoNombre);
  }

  /**
   * RN-02/RN-03: cambia (o saca, con null) el código del producto.
   *
   * Se carga mal muy seguido: el lector de códigos lee el código del envase de
   * al lado, o se tipea uno de más. Sin esto había que desactivar el producto y
   * cargarlo de nuevo, perdiendo el historial. La unicidad por tenant la
   * verifica el caso de uso, que es quien ve a los demás productos.
   */
  cambiarCodigo(nuevo: CodigoProducto | null): void {
    if (nuevo !== null) this.noEsDeUnaPresentacion(nuevo);
    this.props.codigo = nuevo;
  }

  /**
   * El código de la caja no puede ser también el de la lata: la pistola no
   * sabría cuál de las dos cobrar.
   */
  private noEsDeUnaPresentacion(codigo: CodigoProducto): void {
    const presentacion = this.presentacionPorCodigo(codigo);
    if (presentacion !== undefined) {
      throw new PresentacionInvalidaException(
        `el código ${codigo.valor} ya es de "${presentacion.nombre}"; sácaselo ahí si es del producto suelto`,
      );
    }
  }

  /** La unidad es texto libre del usuario (KG, Botella, Bulto). */
  cambiarUnidad(nueva: string): void {
    this.props.unidad = (nueva ?? '').trim();
  }

  /**
   * La tasa de IVA con la que sale a la venta.
   *
   * Se carga mal seguido (todo afecto por defecto, y después aparecen los
   * libros o los alimentos exentos) y afecta cada boleta que se emite de ahí en
   * más. Las ya emitidas no se tocan: cada venta guarda su propia tasa.
   */
  cambiarTasaIva(nueva: TasaIva): void {
    this.props.tasaIvaDefault = nueva;
  }

  /** RN-07: umbral de alerta de stock; 0 apaga la alerta. */
  cambiarStockMinimo(nuevo: number): void {
    Producto.validarStockMinimo(nuevo);
    if (nuevo === this.props.stockMinimo) return;
    this.props.stockMinimo = nuevo;
    // Stock y "Para reponer" leen el mínimo de la ficha de stock de cada local:
    // sin este aviso, el de acá no les llegaba nunca.
    this.record(new StockMinimoCambiado(this.id.toString(), nuevo));
  }

  /**
   * Corrige varios campos de una sola vez. Ausente = no se toca.
   *
   * Valida TODO antes de tocar nada, a propósito: aplicando campo por campo, un
   * stock mínimo negativo al final dejaba el nombre y el precio ya cambiados en
   * el objeto en memoria. El producto queda corregido entero o queda como
   * estaba.
   */
  corregir(cambios: CambiosProducto): void {
    const nombre = cambios.nombre !== undefined ? Producto.validarNombre(cambios.nombre) : undefined;
    if (cambios.precio !== undefined) {
      Producto.validarPrecio(cambios.precio);
    }
    if (cambios.costo !== undefined) {
      Producto.validarCosto(cambios.costo);
    }
    if (cambios.stockMinimo !== undefined) {
      Producto.validarStockMinimo(cambios.stockMinimo);
    }
    if (cambios.codigoIla !== undefined) {
      Producto.validarCodigoIla(cambios.codigoIla);
    }
    const sku = cambios.sku !== undefined ? Producto.validarSku(cambios.sku) : undefined;
    if (cambios.codigo !== undefined && cambios.codigo !== null) {
      this.noEsDeUnaPresentacion(cambios.codigo);
    }

    if (nombre !== undefined) {
      this.props.nombre = nombre;
    }
    if (cambios.codigo !== undefined) {
      this.cambiarCodigo(cambios.codigo);
    }
    if (cambios.precio !== undefined) {
      // Por acá y no asignando: es el único cambio que registra evento.
      this.actualizarPrecio(cambios.precio);
    }
    if (cambios.costo !== undefined) {
      this.props.costo = cambios.costo;
    }
    if (cambios.unidad !== undefined) {
      this.cambiarUnidad(cambios.unidad);
    }
    if (cambios.marca !== undefined) {
      // Vacío es lo mismo que sin marca: el que borra el campo la está sacando.
      this.props.marca = cambios.marca?.trim() || null;
    }
    if (cambios.categoria !== undefined) {
      this.props.categoria = cambios.categoria?.trim() || null;
    }
    if (cambios.tasaIvaDefault !== undefined) {
      this.cambiarTasaIva(cambios.tasaIvaDefault);
    }
    if (cambios.stockMinimo !== undefined) {
      // Por `cambiarStockMinimo` y no escribiendo la prop: es lo que avisa a
      // inventario (ver `StockMinimoCambiado`).
      this.cambiarStockMinimo(cambios.stockMinimo);
    }
    if (cambios.esAlcohol !== undefined) {
      this.props.esAlcohol = cambios.esAlcohol;
    }
    if (cambios.sePrepara !== undefined) {
      // Por `marcarSePrepara` y no escribiendo la prop: es lo que registra el
      // evento que abre o cierra la ficha de stock. Escribirla directo dejaba
      // el flag y la ficha diciendo cosas distintas.
      this.marcarSePrepara(cambios.sePrepara);
    }
    if (cambios.minimoDeVenta !== undefined) {
      this.definirMinimoDeVenta(cambios.minimoDeVenta);
    }
    if (cambios.ubicacion !== undefined) {
      this.definirUbicacion(cambios.ubicacion);
    }
    if (cambios.codigoIla !== undefined) {
      this.definirCodigoIla(cambios.codigoIla);
    }
    if (sku !== undefined) {
      this.props.sku = sku;
    }
  }

  /**
   * Anota que otra ficha pasó a ser una de sus presentaciones. El evento lo
   * arma el caso de uso, que es quien ve a los dos productos.
   */
  registrarQueSeJunto(evento: ProductoJuntado): void {
    this.record(evento);
  }

  /** En qué producto quedó esta ficha al juntarla, o `null`. */
  get juntadoEn(): { productoId: string; equivalencia: number } | null {
    return this.props.juntadoEn ?? null;
  }

  /**
   * ESTA FICHA PASA A SER UNA PRESENTACIÓN DE OTRA: queda inactiva y recuerda
   * en cuál quedó y con qué equivalencia (ver `juntadoEn`).
   */
  juntarEn(productoBaseId: string, equivalencia: number): void {
    this.desactivar();
    this.props.juntadoEn = { productoId: productoBaseId, equivalencia };
  }

  /** RN-09/RN-10: oculta el producto sin romper historial. */
  desactivar(): void {
    if (!this.props.activo) {
      throw new ProductoYaInactivoException(this.id.toString());
    }
    this.props.activo = false;
  }

  /** RN-09: vuelve a ofrecer el producto en el catálogo. */
  activar(): void {
    if (this.props.activo) {
      throw new ProductoYaActivoException(this.id.toString());
    }
    this.props.activo = true;
  }

  /**
   * Solo los cinco códigos del SII. Un código inventado no rompería nada hoy,
   * pero el día que la factura lo lleve al SII la rechazaría.
   */
  private static validarCodigoIla(codigo: CodigoIla | null): CodigoIla | null {
    if (codigo === null) return null;
    if (!esCodigoIla(codigo)) {
      throw new CodigoIlaInvalidoException(String(codigo));
    }
    return codigo;
  }

  static readonly LARGO_MAXIMO_SKU = 40;

  /**
   * El SKU se guarda recortado y en MAYÚSCULAS: "cr-470" y "CR-470 " son el
   * mismo para el que lo escribe, y así se busca y se compara sin sorpresas.
   * Vacío es lo mismo que no tener.
   */
  static validarSku(sku: string | null | undefined): string | null {
    const limpio = (sku ?? '').trim().toUpperCase();
    if (limpio === '') return null;
    if (limpio.length > Producto.LARGO_MAXIMO_SKU) {
      throw new SkuInvalidoException(`usa ${Producto.LARGO_MAXIMO_SKU} letras o números como máximo`);
    }
    return limpio;
  }

  private static validarNombre(nombre: string): string {
    const limpio = nombre.trim();
    if (limpio === '') {
      throw new NombreProductoVacioException();
    }
    return limpio;
  }

  private static validarPrecio(precio: Money): void {
    if (precio.esNegativo()) {
      throw new PrecioInvalidoException(precio);
    }
  }

  private static validarCosto(costo: Money | null): void {
    if (costo !== null && costo.esNegativo()) {
      throw new CostoInvalidoException(costo);
    }
  }

  private static validarStockMinimo(stockMinimo: number): void {
    if (!Number.isFinite(stockMinimo) || stockMinimo < 0) {
      throw new StockMinimoInvalidoException(stockMinimo);
    }
  }
}
