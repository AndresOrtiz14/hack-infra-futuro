import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { CodigoIla, leerCodigoIla } from '@shared/domain/impuesto-a-las-bebidas';
import { EventPublisher } from '@shared/application/event-publisher';
import { Producto } from '../../domain/entities/producto.entity';
import { CodigoProducto } from '../../domain/value-objects/codigo-producto.vo';
import { ProductoRepository } from '../../domain/repositories/producto.repository';

export interface FilaImportacionProducto {
  nombre?: string;
  precio?: number | string;
  /** '19' o '0'. Sin valor, se asume 19: es lo normal en Chile. */
  tasaIva?: string;
  codigo?: string | null;
  unidad?: string;
  costo?: number | string | null;
  stockMinimo?: number | string;
  /** La marca, texto libre. Vacío = no se toca. */
  marca?: string | null;
  /** La categoría ("Cervezas", "Confites"), texto libre. Vacío = no se toca. */
  categoria?: string | null;
  /** "sí" o "no" (también si, s, x, 1, true / n, 0, false). Vacío = no se toca. */
  esAlcohol?: string | boolean | null;
  /**
   * Los OTROS códigos de barra de la misma mercadería, separados por `|`, `,`,
   * `;` o espacio. Se SUMAN a los que ya tiene: subir el archivo dos veces no
   * los duplica ni los borra.
   */
  codigosAlternativos?: string | string[] | null;
  /**
   * El escalón mayorista: desde tantas unidades, tanto el precio. Van los dos
   * juntos: con uno solo, la fila se carga igual pero SIN mayorista y con un
   * aviso, porque un precio mayorista sin "desde cuántas" no se puede aplicar
   * (y rechazar la fila por eso dejaría el producto sin cargar por un dato
   * que el sistema viejo ni siquiera tenía).
   */
  precioMayorista?: number | string | null;
  mayoristaDesde?: number | string | null;
  /**
   * Cuántos hay en el local activo, para abrirle la ficha de stock con eso. Solo
   * cuenta en la fila que CREA el producto: a uno que ya estaba no se le toca el
   * stock (O7-RF4). Vacío = la ficha nace en 0, como siempre.
   */
  stockInicial?: number | string | null;
  /**
   * El impuesto a las bebidas: el código del SII o en palabras ("licores",
   * "vinos", "no paga"). Vacío = no se toca, como la marca: la botillería que
   * vuelve a subir su lista de precios sin la columna no pierde lo que ya
   * tenía puesto.
   */
  codigoIla?: string | number | null;
  /**
   * El SKU, el código propio del negocio. Sirve también para reconocer la fila
   * (después del código de barras y antes del nombre). Vacío = no se toca. Un
   * SKU que ya tiene otro producto no se le roba: la fila se carga sin él, con
   * aviso.
   */
  sku?: string | number | null;
}

export type ResultadoDeFila = 'creado' | 'actualizado' | 'error';

export interface ResultadoImportacion {
  /** Número de fila del archivo, empezando en 1 (sin contar el encabezado). */
  fila: number;
  resultado: ResultadoDeFila;
  nombre: string;
  /** Por qué falló, en el idioma del que carga. Solo en las que fallaron. */
  motivo?: string;
  /**
   * Algo que NO impidió cargar la fila pero conviene saber: un código
   * alternativo que ya era de otro producto y no se le pudo poner, por ejemplo.
   */
  aviso?: string;
  /** El stock con que se abre la ficha en el local activo. Solo en las filas que crean el producto. */
  stockInicial?: number;
  /**
   * El costo que la fila le cambia a un producto que ya estaba, con el de antes
   * y el de después. Solo viene cuando de verdad cambia: la celda que trae el
   * mismo costo que la ficha no lo toca.
   */
  costo?: { antes: number | null; despues: number };
}

export interface OpcionesImportacion {
  /**
   * La vista previa: responde exactamente lo mismo que la importación de verdad
   * y no escribe nada, ni el catálogo ni los eventos del buzón (O7-RN1).
   */
  simular?: boolean;
  /**
   * DEJAR LOS COSTOS COMO ESTÁN (revisión del 28-11-2026, #100). El servidor no
   * sabe qué costo traía la lista cuando se bajó: si se bajó antes de la última
   * compra, la celda trae el costo de antes y lo devolvía a ese número. Con
   * esto, la celda de costo no toca a los productos que YA TENÍAN costo (el
   * promedio de sus compras); a los que no tenían se les pone igual, porque esa
   * celda la escribió alguien. Lo elige la vista previa.
   */
  conservarCostos?: boolean;
}

export interface ResumenImportacion {
  creados: number;
  actualizados: number;
  errores: number;
  /**
   * A cuántos productos que ya estaban la planilla les cambia el costo. Es lo
   * que la vista previa tiene que decir antes de subir: el costo de la ficha es
   * el promedio de las compras, y una lista bajada antes de la última compra lo
   * devuelve al de antes.
   */
  costosQueCambian: number;
  filas: ResultadoImportacion[];
}

/**
 * Carga una lista de productos de una, la primera vez.
 *
 * ES EL GANCHO DE MIGRACIÓN: "cambiate, te damos la plantilla". Un almacén con
 * 400 productos no los va a cargar de a uno, y si no puede traerse su lista no
 * se cambia.
 *
 * TRES DECISIONES QUE SOSTIENEN TODO:
 *
 * 1. **Una fila mala NO voltea el archivo.** Se reporta y se sigue. Un listado
 *    de 200 productos con un precio mal escrito no puede obligar a corregir el
 *    Excel y empezar de nuevo; el comerciante corrige esa fila y vuelve a
 *    subirla.
 * 2. **Vuelve a subir el mismo archivo y no se duplica nada.** Se busca por
 *    CÓDIGO —cualquiera de los que tiene el producto, no solo el principal—, y
 *    si no hay código, por NOMBRE. Lo que ya existe se actualiza. Sin esto, el
 *    que sube dos veces termina con el catálogo repetido y sin forma de
 *    limpiarlo. El nombre solo junta cuando el código no dice otra cosa: dos
 *    "Coca-Cola 1,5 L" con códigos distintos son dos productos (ver
 *    `porElNombre`).
 * 3. **Actualizar toca lo que la fila TRAE, no lo que no trae.** El precio y el
 *    costo son lo que cambia entre listas; la marca, la categoría, si es
 *    alcohol, los otros códigos y el escalón mayorista se aplican solo cuando
 *    la celda viene con algo. Pisar la unidad o el stock mínimo con los vacíos de un Excel
 *    borraría lo que el comerciante configuró a mano después de la primera
 *    carga.
 *
 * Y una regla que protege la pistola: **un código no se le roba a otro
 * producto**. Si un código alternativo ya lo tiene otra ficha, la fila se
 * carga igual pero SIN ese código, con un aviso que dice de quién es. Dos
 * fichas que responden al mismo código rompen la búsqueda por lector para las
 * dos, y el importador no puede decidir cuál de las dos es la que vale.
 */
/**
 * Cómo escribe Excel un número largo en notación científica: "7,8029E+12" o
 * "7.8029E+12". Se busca en cualquier parte de la celda, porque la de códigos
 * alternativos trae varios separados por comas.
 */
const CODIGO_DANADO_POR_EXCEL = /\d(?:[.,]\d+)?\s*[eE]\+\d+/;

export class ImportarProductosUseCase {
  constructor(
    private readonly productos: ProductoRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(filas: FilaImportacionProducto[], opciones: OpcionesImportacion = {}): Promise<ResumenImportacion> {
    const simular = opciones.simular === true;
    const conservarCostos = opciones.conservarCostos === true;
    // El catálogo se lee UNA vez: buscar producto por producto serían 400
    // consultas para un archivo de 400 filas.
    const existentes = await this.productos.listarTodos();
    const porCodigo = new Map<string, Producto>();
    // Varios por nombre: dos productos distintos pueden llamarse igual (la
    // misma bebida de dos proveedores, cada una con su código).
    const porNombre = new Map<string, Producto[]>();
    const porSku = new Map<string, Producto>();
    for (const producto of existentes) {
      for (const codigo of producto.todosLosCodigos) porCodigo.set(codigo.valor, producto);
      // El código de una caja o un six-pack también es de su producto: no se le
      // puede dar a otro, ni sirve para reconocer la fila (le cambiaría el precio
      // de la lata con el de la caja).
      for (const codigo of producto.codigosDePresentaciones) porCodigo.set(codigo.valor, producto);
      ImportarProductosUseCase.indexarNombre(porNombre, producto);
      if (producto.sku !== null) porSku.set(producto.sku, producto);
    }

    const resultados: ResultadoImportacion[] = [];
    for (const [indice, fila] of filas.entries()) {
      const numero = indice + 1;
      const nombre = (fila.nombre ?? '').trim();
      try {
        // Todo lo que puede estar mal escrito se lee ANTES de tocar el catálogo:
        // si el "sí/no" de alcohol no se entiende, la fila falla entera y limpia,
        // no con el producto ya creado a medias.
        const codigo = (fila.codigo ?? '').toString().trim();
        ImportarProductosUseCase.revisarQueExcelNoLoDano(codigo, fila.codigosAlternativos);
        const alternativos = ImportarProductosUseCase.codigos(fila.codigosAlternativos).filter(
          (c) => c.valor !== codigo.toUpperCase(),
        );
        const esAlcohol = ImportarProductosUseCase.siONo(fila.esAlcohol, 'Es alcohol');
        const { escalon, aviso: avisoEscalon } = ImportarProductosUseCase.escalon(fila);
        const marca = (fila.marca ?? '').toString().trim();
        const categoria = (fila.categoria ?? '').toString().trim();
        const stockInicial = ImportarProductosUseCase.stockInicial(fila.stockInicial);
        // Antes de tocar el catálogo, como el "sí/no" de alcohol: lo que no se
        // entiende hace fallar la fila limpia.
        const codigoIla = leerCodigoIla(fila.codigoIla);
        const sku = Producto.validarSku((fila.sku ?? '').toString());
        if (codigo !== '') {
          const dueno = porCodigo.get(codigo.toUpperCase());
          const presentacion = dueno?.presentacionPorCodigo(CodigoProducto.crear(codigo));
          if (dueno !== undefined && presentacion !== undefined) {
            throw new Error(
              `El código ${codigo} es de "${presentacion.nombre}" de "${dueno.nombre}". Usa el código del producto suelto, o déjalo vacío.`,
            );
          }
        }

        // Se reconoce por el código principal del archivo —que puede ser
        // cualquiera de los que el producto tiene en Gestio, principal o
        // alternativo— y, si no hay código, por nombre. Los alternativos del
        // archivo NO sirven para reconocer: si uno de ellos es de otro producto,
        // eso es un código que no se puede robar (se avisa), no una pista de que
        // la fila habla de ese otro producto. Usarlos de pista haría que una
        // celda mal copiada le cambiara el precio a la ficha equivocada.
        const porElCodigo = codigo !== '' ? porCodigo.get(codigo.toUpperCase()) : undefined;
        // EL CÓDIGO ES DE UN PRODUCTO Y EL NOMBRE ES DE OTRO (auditoría del
        // 12-11-2026, C3): la fila no se carga. Pasa cuando una celda de
        // código quedó mal copiada o dañada, y cargarla le cambiaba el precio
        // a la ficha equivocada sin ningún aviso. Un nombre distinto que no es
        // de nadie sí se acepta: es el mismo producto escrito de otra forma.
        const delNombre = nombre !== '' ? (porNombre.get(ImportarProductosUseCase.clave(nombre)) ?? []) : [];
        if (porElCodigo !== undefined && delNombre.length > 0 && !delNombre.includes(porElCodigo)) {
          throw new Error(
            `El código ${codigo} es de "${porElCodigo.nombre}", pero la fila dice "${nombre}", que es otro producto. Revisa el código de esta fila.`,
          );
        }
        const existente =
          porElCodigo ??
          (sku !== null ? porSku.get(sku) : undefined) ??
          ImportarProductosUseCase.porElNombre(delNombre, nombre, codigo);

        if (existente !== undefined) {
          const { avisos, costo } = this.actualizar(existente, fila, {
            codigo,
            alternativos,
            esAlcohol,
            escalon,
            marca,
            categoria,
            codigoIla,
            porCodigo,
            conservarCostos,
          });
          avisos.push(...ImportarProductosUseCase.ponerSku(existente, sku, porSku));
          if (stockInicial !== undefined) {
            avisos.push('ya estaba en el catálogo: su stock no se cambió (se ajusta en Stock)');
          }
          await this.guardar(existente, simular);
          for (const c of existente.todosLosCodigos) porCodigo.set(c.valor, existente);
          if (existente.sku !== null) porSku.set(existente.sku, existente);
          resultados.push({
            fila: numero,
            resultado: 'actualizado',
            nombre: existente.nombre,
            ...ImportarProductosUseCase.conAviso([...avisos, ...(avisoEscalon ? [avisoEscalon] : [])]),
            ...(costo !== undefined ? { costo } : {}),
          });
          continue;
        }

        const { producto, avisos } = this.crear(nombre, fila, stockInicial, {
          codigo,
          alternativos,
          esAlcohol,
          escalon,
          marca,
          categoria,
          codigoIla,
          porCodigo,
        });
        avisos.push(...ImportarProductosUseCase.ponerSku(producto, sku, porSku));
        await this.guardar(producto, simular);
        // Se indexa lo recién creado: un archivo con el mismo producto dos veces
        // actualiza la segunda vez en vez de fallar por código duplicado.
        for (const c of producto.todosLosCodigos) porCodigo.set(c.valor, producto);
        ImportarProductosUseCase.indexarNombre(porNombre, producto);
        if (producto.sku !== null) porSku.set(producto.sku, producto);
        resultados.push({
          fila: numero,
          resultado: 'creado',
          nombre: producto.nombre,
          ...ImportarProductosUseCase.conAviso([...avisos, ...(avisoEscalon ? [avisoEscalon] : [])]),
          ...(stockInicial !== undefined ? { stockInicial } : {}),
        });
      } catch (error) {
        resultados.push({
          fila: numero,
          resultado: 'error',
          nombre: nombre === '' ? '(sin nombre)' : nombre,
          motivo: error instanceof Error ? error.message : 'No se pudo cargar',
        });
      }
    }

    return {
      creados: resultados.filter((r) => r.resultado === 'creado').length,
      actualizados: resultados.filter((r) => r.resultado === 'actualizado').length,
      errores: resultados.filter((r) => r.resultado === 'error').length,
      costosQueCambian: resultados.filter((r) => r.costo !== undefined).length,
      filas: resultados,
    };
  }

  private crear(
    nombre: string,
    fila: FilaImportacionProducto,
    stockInicial: number | undefined,
    extra: CamposLeidos,
  ): { producto: Producto; avisos: string[] } {
    const producto = Producto.crear({
      nombre,
      precio: Money.desdePesos(ImportarProductosUseCase.numero(fila.precio, 'precio')),
      // 19 por defecto: en Chile lo exento es la excepción, y pedir la columna
      // en cada fila haría fallar la mitad de los archivos de verdad.
      tasaIvaDefault: TasaIva.desdeCodigo(
        ImportarProductosUseCase.vacia(fila.tasaIva) ? '19' : (fila.tasaIva ?? '').toString().trim(),
      ),
      codigo: extra.codigo === '' ? null : CodigoProducto.crear(extra.codigo),
      unidad: fila.unidad?.trim() || undefined,
      costo:
        ImportarProductosUseCase.vacia(fila.costo)
          ? null
          : Money.desdePesos(ImportarProductosUseCase.numero(fila.costo, 'costo')),
      stockMinimo:
        ImportarProductosUseCase.vacia(fila.stockMinimo)
          ? undefined
          : ImportarProductosUseCase.numero(fila.stockMinimo, 'stock mínimo'),
      marca: extra.marca === '' ? null : extra.marca,
      categoria: extra.categoria === '' ? null : extra.categoria,
      esAlcohol: extra.esAlcohol ?? false,
      codigoIla: extra.codigoIla ?? null,
      // Viaja en `producto.creado`: inventario abre la ficha del local activo
      // con esto (y la de los otros locales en 0).
      stockInicial,
    });
    const avisos = ImportarProductosUseCase.sumarCodigos(producto, extra.alternativos, extra.porCodigo);
    if (extra.escalon !== undefined) {
      producto.definirEscalonesDePrecio([extra.escalon]);
    }
    return { producto, avisos };
  }

  private actualizar(
    producto: Producto,
    fila: FilaImportacionProducto,
    extra: CamposLeidos,
  ): { avisos: string[]; costo?: { antes: number | null; despues: number } } {
    if (!ImportarProductosUseCase.vacia(fila.precio)) {
      producto.actualizarPrecio(
        Money.desdePesos(ImportarProductosUseCase.numero(fila.precio, 'precio')),
      );
    }
    // EL COSTO DE LA FICHA ES EL PROMEDIO DE LAS COMPRAS (revisión del
    // 28-11-2026). La lista que se baja trae la columna Costo, así que volver
    // a subirla después de cargar una factura devolvía el costo al de antes de
    // esa compra, sin decir nada. La celda que trae el mismo costo de la ficha
    // no lo toca; la que trae otro lo cambia, pero queda dicho en la fila y
    // contado en el resumen, para que la vista previa lo muestre antes de subir.
    let costo: { antes: number | null; despues: number } | undefined;
    let costoQueSeDejo: number | null = null;
    if (!ImportarProductosUseCase.vacia(fila.costo)) {
      const nuevo = Money.desdePesos(ImportarProductosUseCase.numero(fila.costo, 'costo'));
      const antes = producto.costo?.pesos ?? null;
      if (antes !== null && antes !== nuevo.pesos && extra.conservarCostos === true) {
        costoQueSeDejo = antes;
      } else if (antes !== nuevo.pesos) {
        producto.actualizarCosto(nuevo, 'importacion');
        costo = { antes, despues: nuevo.pesos };
      }
    }
    if (extra.marca !== '') {
      producto.corregir({ marca: extra.marca });
    }
    if (extra.categoria !== '') {
      producto.corregir({ categoria: extra.categoria });
    }
    if (extra.esAlcohol !== undefined) {
      producto.corregir({ esAlcohol: extra.esAlcohol });
    }
    if (extra.codigoIla !== undefined) {
      producto.corregir({ codigoIla: extra.codigoIla });
    }
    // El código principal del archivo también se suma si el producto no lo
    // tenía: es como el comerciante le pone código de barras a lo que cargó
    // sin código la primera vez.
    const codigos = [...extra.alternativos];
    if (extra.codigo !== '') codigos.unshift(CodigoProducto.crear(extra.codigo));
    const avisos = ImportarProductosUseCase.sumarCodigos(producto, codigos, extra.porCodigo);
    if (extra.escalon !== undefined) {
      // Se agrega a la lista que ya tenía; el mismo "desde" reemplaza al viejo.
      producto.definirEscalonesDePrecio([...producto.escalonesDePrecio, extra.escalon]);
    }
    if (costoQueSeDejo !== null) {
      avisos.push(`el costo se dejó como estaba (${Money.desdePesos(costoQueSeDejo).toString()})`);
    }
    if (costo !== undefined) {
      avisos.push(
        costo.antes === null
          ? `queda con costo ${Money.desdePesos(costo.despues).toString()}`
          : `el costo cambia de ${Money.desdePesos(costo.antes).toString()} a ${Money.desdePesos(costo.despues).toString()}`,
      );
    }
    return costo !== undefined ? { avisos, costo } : { avisos };
  }

  /**
   * Simulando no se escribe NADA: ni el producto ni sus eventos, que el
   * repositorio encola en el buzón en la misma transacción. Todo lo demás corre
   * igual, así que la vista previa dice exactamente lo que va a pasar.
   */
  private async guardar(producto: Producto, simular: boolean): Promise<void> {
    if (simular) {
      return;
    }
    await this.productos.guardar(producto);
    await this.publisher.publish(producto.pullDomainEvents());
  }

  /**
   * Le suma códigos al producto, salvo los que ya son de OTRO producto: esos se
   * saltan con aviso. Devuelve los avisos.
   */
  private static sumarCodigos(
    producto: Producto,
    codigos: CodigoProducto[],
    porCodigo: Map<string, Producto>,
  ): string[] {
    const avisos: string[] = [];
    for (const codigo of codigos) {
      const presentacion = producto.presentacionPorCodigo(codigo);
      if (presentacion !== undefined) {
        avisos.push(`el código ${codigo.valor} es de "${presentacion.nombre}": no se agregó al producto suelto`);
        continue;
      }
      const duenio = porCodigo.get(codigo.valor);
      if (duenio !== undefined && duenio !== producto) {
        avisos.push(`el código ${codigo.valor} ya lo tiene "${duenio.nombre}": no se agregó`);
        continue;
      }
      producto.agregarCodigo(codigo);
    }
    return avisos;
  }

  /**
   * Le pone el SKU de la fila, salvo que lo tenga OTRO producto: ahí se salta
   * con aviso, igual que un código de barras. Vacío no toca el que tenía.
   */
  private static ponerSku(producto: Producto, sku: string | null, porSku: Map<string, Producto>): string[] {
    if (sku === null || producto.sku === sku) return [];
    const duenio = porSku.get(sku);
    if (duenio !== undefined && duenio !== producto) {
      return [`el SKU ${sku} ya lo tiene "${duenio.nombre}": no se puso`];
    }
    if (producto.sku !== null) porSku.delete(producto.sku);
    producto.definirSku(sku);
    return [];
  }

  private static conAviso(avisos: string[]): { aviso?: string } {
    return avisos.length === 0 ? {} : { aviso: avisos.join('; ') };
  }

  /**
   * EL PRODUCTO QUE LA FILA NOMBRA, cuando el código no lo encontró
   * (revisión del 28-11-2026).
   *
   * El nombre juntaba siempre: dos "Coca-Cola 1,5 L" con códigos distintos
   * quedaban en una sola ficha, con el precio de la segunda fila y los dos
   * códigos. Ahora el código manda:
   *
   * - La fila CON código que nadie tiene solo se junta con un producto del
   *   mismo nombre que no tiene ningún código: es ponerle el código de barras a
   *   lo que se cargó sin código la primera vez. Si los del mismo nombre ya
   *   tienen el suyo, es otro producto y se crea.
   * - La fila SIN código se junta por nombre, como siempre. Si hay dos con ese
   *   nombre no se adivina cuál: la fila falla y pide el código.
   */
  private static porElNombre(delNombre: Producto[], nombre: string, codigo: string): Producto | undefined {
    if (codigo !== '') return delNombre.find((p) => p.todosLosCodigos.length === 0);
    if (delNombre.length > 1) {
      throw new Error(
        `Hay ${delNombre.length} productos que se llaman "${nombre}": escribe el código de barras o el SKU de esta fila para saber cuál es.`,
      );
    }
    return delNombre[0];
  }

  private static indexarNombre(porNombre: Map<string, Producto[]>, producto: Producto): void {
    const clave = ImportarProductosUseCase.clave(producto.nombre);
    const actuales = porNombre.get(clave) ?? [];
    if (!actuales.includes(producto)) porNombre.set(clave, [...actuales, producto]);
  }

  /**
   * Los nombres se comparan sin mayúsculas ni espacios de más.
   *
   * "Coca Cola 1.5L" y "coca cola 1.5l " son el mismo producto para quien lo
   * carga, y tratarlos distinto duplicaría el catálogo en la primera migración.
   */
  private static clave(nombre: string): string {
    return nombre.trim().toLowerCase().replace(/\s+/g, ' ');
  }

  /**
   * Acepta el número como lo escribe Excel en Chile: "1.290" y "1290,5".
   *
   * El punto es separador de miles y la coma es el decimal. Leerlo al revés
   * convertiría un producto de $1.290 en uno de $1,29.
   */
  private static numero(valor: number | string | null | undefined, campo: string): number {
    if (typeof valor === 'number') return valor;
    const texto = (valor ?? '').toString().trim();
    if (texto === '') {
      throw new Error(`Falta el ${campo}.`);
    }
    const limpio = texto.replace(/\$/g, '').replace(/\./g, '').replace(',', '.').trim();
    const numero = Number(limpio);
    if (!Number.isFinite(numero)) {
      throw new Error(`"${texto}" no es un ${campo} válido.`);
    }
    return numero;
  }

  /**
   * UNA CELDA VACÍA ES UNA CELDA QUE NO VINO.
   *
   * La columna que falta en la planilla, o que está y quedó en blanco, llega como
   * texto vacío, y a veces con espacios. Tratarla como un valor escrito hacía
   * fallar la fila por un dato que el comerciante nunca puso: la tasa de IVA
   * vacía salía como "Tasa de IVA inválida".
   */
  private static vacia(valor: number | string | boolean | string[] | null | undefined): boolean {
    return valor === undefined || valor === null || (typeof valor === 'string' && valor.trim() === '');
  }

  /** El stock inicial de la fila, o `undefined` si la celda viene vacía. */
  private static stockInicial(valor: number | string | null | undefined): number | undefined {
    if (ImportarProductosUseCase.vacia(valor)) {
      return undefined;
    }
    const cantidad = ImportarProductosUseCase.numero(valor, 'stock inicial');
    if (cantidad < 0) {
      throw new Error(`El stock inicial no puede ser negativo (${cantidad}).`);
    }
    return cantidad;
  }

  /**
   * "sí"/"no" como lo escribe cualquiera: sí, si, s, x, 1, true / no, n, 0,
   * false. Vacío es "no dijo nada" y no toca lo que había. Otra cosa es un
   * error de esa fila: adivinar que "quizás" quiso decir "sí" es peor que
   * pedir que lo corrijan.
   */
  private static siONo(
    valor: string | boolean | null | undefined,
    campo: string,
  ): boolean | undefined {
    if (valor === undefined || valor === null) return undefined;
    if (typeof valor === 'boolean') return valor;
    const texto = valor.toString().trim().toLowerCase();
    if (texto === '') return undefined;
    if (['sí', 'si', 's', 'x', '1', 'true', 'verdadero', 'yes', 'y'].includes(texto)) return true;
    if (['no', 'n', '0', 'false', 'falso'].includes(texto)) return false;
    throw new Error(`"${valor}" no se entiende en ${campo}: escribe sí o no.`);
  }

  /** "7802345000012 | 7802345000029" (o con coma, punto y coma o espacio) → códigos, sin repetidos. */
  /**
   * EL CÓDIGO QUE EXCEL DAÑÓ (auditoría del 12-11-2026, C3).
   *
   * Al abrir un CSV, Excel convierte los códigos de barra largos en
   * "7,8029E+12", y al guardarlo de nuevo los deja así: todos los productos
   * del mismo fabricante quedan con el MISMO código. El importador reconocía
   * por código, así que todas esas filas caían sobre la primera ficha y le
   * pisaban el precio. Ese número ya no es un código de nadie: la fila falla
   * y dice qué hacer.
   */
  private static revisarQueExcelNoLoDano(
    codigo: string,
    alternativos: string | string[] | null | undefined,
  ): void {
    const danados = [codigo, ...(Array.isArray(alternativos) ? alternativos : [alternativos ?? ''])]
      .map((valor) => valor.toString())
      .filter((valor) => CODIGO_DANADO_POR_EXCEL.test(valor));
    if (danados.length > 0) {
      throw new Error(
        `El código ${danados[0].trim()} viene dañado por Excel (lo convirtió en un número con "E+"). Vuelve a bajar la lista, ábrela poniendo la columna del código como texto, o guárdala como .xlsx.`,
      );
    }
  }

  private static codigos(valor: string | string[] | null | undefined): CodigoProducto[] {
    if (valor === undefined || valor === null) return [];
    const partes = Array.isArray(valor)
      ? valor.map((v) => v.toString())
      : valor.toString().split(/[|,;\s]+/);
    const vistos = new Set<string>();
    const codigos: CodigoProducto[] = [];
    for (const parte of partes) {
      if (parte.trim() === '') continue;
      const codigo = CodigoProducto.crear(parte);
      if (vistos.has(codigo.valor)) continue;
      vistos.add(codigo.valor);
      codigos.push(codigo);
    }
    return codigos;
  }

  /**
   * El escalón mayorista, si la fila lo trae completo. Con la mitad, no se
   * aplica y se avisa: el producto se carga igual.
   */
  private static escalon(fila: FilaImportacionProducto): {
    escalon?: { desde: number; precio: Money };
    aviso?: string;
  } {
    const tienePrecio = !ImportarProductosUseCase.vacia(fila.precioMayorista);
    const tieneDesde = !ImportarProductosUseCase.vacia(fila.mayoristaDesde);
    if (!tienePrecio && !tieneDesde) return {};
    if (tienePrecio !== tieneDesde) {
      return {
        aviso: tienePrecio
          ? 'el precio mayorista no se aplicó: falta "Mayorista desde" (desde cuántas unidades se cobra)'
          : 'el "Mayorista desde" no se aplicó: falta el precio mayorista',
      };
    }
    return {
      escalon: {
        desde: ImportarProductosUseCase.numero(fila.mayoristaDesde, 'mayorista desde'),
        precio: Money.desdePesos(
          ImportarProductosUseCase.numero(fila.precioMayorista, 'precio mayorista'),
        ),
      },
    };
  }
}

/** Lo que se leyó de la fila antes de tocar el catálogo, ya validado. */
interface CamposLeidos {
  codigo: string;
  alternativos: CodigoProducto[];
  esAlcohol: boolean | undefined;
  escalon: { desde: number; precio: Money } | undefined;
  marca: string;
  categoria: string;
  /** `undefined`: la celda vino vacía y no se toca. `null`: "no paga". */
  codigoIla: CodigoIla | null | undefined;
  porCodigo: Map<string, Producto>;
  /** Ver `OpcionesImportacion.conservarCostos`. Solo al actualizar. */
  conservarCostos?: boolean;
}
