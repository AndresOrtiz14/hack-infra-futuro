/**
 * BUSCAR EN EL CATÁLOGO COMO BUSCA LA PANTALLA.
 *
 * Hasta el 26-11-2026 la pantalla Productos se bajaba el catálogo entero y
 * buscaba ella (`lib/buscar.ts` del front). Con la lista paginada en el
 * servidor, la búsqueda la hace la base, y tiene que encontrar EXACTAMENTE lo
 * mismo que encontraba la pantalla: si no, el que escribe "azucar" y antes veía
 * "Azúcar" va a creer que el producto se borró y lo va a cargar de nuevo.
 *
 * Las reglas, copiadas de `lib/buscar.ts` del front:
 *
 * - Sin tildes ni mayúsculas: "azucar" encuentra "Azúcar" y "nino" "Niño".
 * - Todas las palabras, en cualquier orden: "fideos 400" y "400 fideos"
 *   encuentran "Fideos spaghetti 400 g". Cada palabra tiene que estar entera
 *   dentro de UN campo (el nombre, el SKU, la categoría o el nombre de una
 *   presentación), aunque cada una puede estar en uno distinto.
 * - Una sola palabra se busca también en los códigos de barras, entero o un
 *   pedazo. Con dos o más, no: "fideos 500" no puede traer los fideos de 400
 *   porque su código de trece dígitos tiene un 500 adentro.
 *
 * Este archivo es la versión en memoria y la que fija las reglas.
 * `TypeOrmProductoRepository` hace lo mismo en SQL y el e2e de la lista
 * paginada comprueba que las dos encuentren lo mismo.
 */

/** Lo escrito, en la forma en que se compara: sin tildes, en minúscula y con un espacio entre palabras. */
export function paraComparar(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Las palabras de una búsqueda, ya normalizadas. Vacía si no se escribió nada. */
export function palabrasDe(consulta: string): string[] {
  const texto = paraComparar(consulta);
  return texto === '' ? [] : texto.split(' ');
}

/**
 * La llave de una categoría: "lacteos", " Lácteos" y "LÁCTEOS" son el mismo
 * estante. Igual que `llaveDeCategoria` de `lib/categorias.ts` del front, que
 * no junta los espacios de adentro.
 */
export function llaveDeCategoria(categoria: string | null | undefined): string {
  return (categoria ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Lo que se mira de un producto al buscarlo. */
export interface CamposDeBusqueda {
  /** El nombre, el SKU, la categoría y los nombres de las presentaciones. */
  textos: Array<string | null | undefined>;
  /** El código principal, los alternativos, el SKU y los de las presentaciones. */
  codigos: Array<string | null | undefined>;
}

/**
 * Los campos de un producto del catálogo: los mismos que junta la pantalla
 * Productos (`camposDeProducto` más la categoría). El SKU va en los dos lados:
 * "CR-470" se parte en dos palabras al buscar, y dos palabras se buscan en los
 * textos, no en los códigos.
 */
export function camposDelProducto(p: {
  nombre: string;
  sku: string | null;
  categoria: string | null;
  codigo: { valor: string } | null;
  codigosAlternativos: ReadonlyArray<{ valor: string }>;
  presentaciones: ReadonlyArray<{ nombre: string; codigos: ReadonlyArray<{ valor: string }> }>;
}): CamposDeBusqueda {
  return {
    textos: [p.nombre, p.sku, p.categoria, ...p.presentaciones.map((x) => x.nombre)],
    codigos: [
      p.codigo?.valor,
      ...p.codigosAlternativos.map((c) => c.valor),
      p.sku,
      ...p.presentaciones.flatMap((x) => x.codigos.map((c) => c.valor)),
    ],
  };
}

/** ¿Calza el producto con esas palabras (ya pasadas por `palabrasDe`)? Sin palabras, calza todo. */
export function calzaConLaBusqueda(campos: CamposDeBusqueda, palabras: readonly string[]): boolean {
  if (palabras.length === 0) return true;
  const textos = campos.textos.map((t) => paraComparar(t ?? '')).filter((t) => t !== '');
  const enAlgunTexto = (palabra: string) => textos.some((t) => t.includes(palabra));
  if (palabras.length === 1) {
    const [palabra] = palabras;
    const codigos = campos.codigos.map((c) => paraComparar(c ?? '')).filter((c) => c !== '');
    return enAlgunTexto(palabra) || codigos.some((c) => c.includes(palabra));
  }
  return palabras.every(enAlgunTexto);
}

/**
 * EL ORDEN DE LA LISTA: alfabético por el nombre sin tildes ni mayúsculas, y
 * entre dos que se escriben igual, el id. Fijo, para que pasar de página no
 * repita ni salte productos. La base ordena igual (con `COLLATE "C"` sobre el
 * nombre normalizado, que compara letra por letra como `<` de JavaScript).
 */
export function ordenDeLaLista(
  a: { nombre: string; id: string },
  b: { nombre: string; id: string },
): number {
  const na = paraComparar(a.nombre);
  const nb = paraComparar(b.nombre);
  if (na !== nb) return na < nb ? -1 : 1;
  if (a.nombre !== b.nombre) return a.nombre < b.nombre ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Cuál de las formas escritas de una categoría se muestra: la que se ve mejor escrita. */
function puntaje(texto: string): number {
  return (/^[A-ZÁÉÍÓÚÑÜ]/.test(texto) ? 2 : 0) + (/[áéíóúñü]/i.test(texto) ? 1 : 0);
}

/**
 * LAS CATEGORÍAS DEL CATÁLOGO, COMO BOTONES.
 *
 * Recibe cada forma en que se escribió una categoría y en cuántos productos,
 * y devuelve un botón por estante: "lacteos" y "Lácteos" son uno solo, y se
 * muestra la forma mejor escrita (la que empieza con mayúscula, después la que
 * tiene tildes, después la de más productos). En orden alfabético. Es la misma
 * regla de `categoriasDe` en `lib/categorias.ts` del front, que la sacaba de la
 * lista entera; ahora la lista llega de a una página y no alcanza para eso.
 */
export function categoriasParaMostrar(
  formas: ReadonlyArray<{ texto: string; productos: number }>,
): string[] {
  const porLlave = new Map<string, Map<string, number>>();
  for (const { texto, productos } of formas) {
    const limpio = texto.trim();
    const llave = llaveDeCategoria(limpio);
    if (llave === '') continue;
    const deLaLlave = porLlave.get(llave) ?? new Map<string, number>();
    deLaLlave.set(limpio, (deLaLlave.get(limpio) ?? 0) + productos);
    porLlave.set(llave, deLaLlave);
  }
  return [...porLlave.values()]
    .map(
      (deLaLlave) =>
        [...deLaLlave.entries()].sort(
          (a, b) => puntaje(b[0]) - puntaje(a[0]) || b[1] - a[1] || a[0].localeCompare(b[0], 'es'),
        )[0][0],
    )
    .sort((a, b) => a.localeCompare(b, 'es'));
}
