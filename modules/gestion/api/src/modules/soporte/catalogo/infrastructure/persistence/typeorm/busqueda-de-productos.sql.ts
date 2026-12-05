/**
 * LA BÚSQUEDA DE PRODUCTOS, EN SQL.
 *
 * Las reglas de `domain/busqueda-de-productos.ts` escritas como condiciones
 * sobre `catalogo_productos p`. Las usan la lista de Productos de a una página
 * y la de Stock, que cruza las fichas con el producto: las dos tienen que
 * encontrar lo mismo que encontraba la pantalla cuando buscaba ella.
 */

/**
 * SIN TILDES NI MAYÚSCULAS.
 *
 * Lo mismo que `paraComparar` de `domain/busqueda-de-productos.ts`, con
 * `translate` y no con la extensión `unaccent`: no hay que instalar nada en la
 * base y no depende del idioma con que se creó. Cubre las vocales con tilde,
 * diéresis y acento grave o circunflejo, la ñ y la ç, en minúscula y en
 * mayúscula (con la base en idioma "C", `lower` no baja la Á; acá se baja
 * igual). Lo que JavaScript limpia y esto no (una ã, una ø) no aparece en un
 * catálogo chileno.
 */
const CON_TILDE = 'áéíóúàèìòùäëïöüâêîôûñçÁÉÍÓÚÀÈÌÒÙÄËÏÖÜÂÊÎÔÛÑÇ';
const SIN_TILDE = ('aeiou'.repeat(4) + 'nc').repeat(2);
export const sinTildes = (expresion: string) => `translate(lower(${expresion}), '${CON_TILDE}', '${SIN_TILDE}')`;

/**
 * EL ORDEN DE LAS LISTAS: el nombre sin tildes, letra por letra como `<` en
 * JavaScript ("C" no depende del idioma con que se creó la base), y el id para
 * desempatar. Fijo, para que pasar de página no repita ni salte productos.
 */
export const ORDEN_POR_NOMBRE = `${sinTildes('p.nombre')} COLLATE "C", p.nombre COLLATE "C", p.id`;

/** Lo escrito como pedazo de un LIKE: el %, el _ y la barra que escriba la persona no son comodines. */
const comoPedazo = (palabra: string) => `%${palabra.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Las palabras buscadas (ya pasadas por `palabrasDe`), como condición sobre
 * `catalogo_productos p`. Suma sus valores a `params` y los nombra por número.
 * Sin palabras devuelve `TRUE`.
 *
 * `conCategoria`: Productos encuentra también por la categoría ("lacteos");
 * Stock no, igual que antes en la pantalla (`camposDeProducto` a secas).
 */
export function condicionDeLasPalabras(
  palabras: readonly string[],
  params: unknown[],
  { conCategoria }: { conCategoria: boolean },
): string {
  if (palabras.length === 0) return 'TRUE';
  const soloUna = palabras.length === 1;
  const partes = palabras.map((palabra) => {
    params.push(comoPedazo(palabra));
    const pedazo = `$${params.length}`;
    const contiene = (expresion: string) => `${sinTildes(expresion)} LIKE ${pedazo} ESCAPE '\\'`;
    const donde = [
      contiene('p.nombre'),
      contiene("coalesce(p.sku, '')"),
      ...(conCategoria ? [contiene("coalesce(p.categoria, '')")] : []),
      `EXISTS (SELECT 1 FROM catalogo_producto_presentaciones pr
                WHERE pr.tenant_id = p.tenant_id AND pr.producto_id = p.id AND ${contiene('pr.nombre')})`,
    ];
    if (soloUna) {
      // Los alternativos y los de las presentaciones viven en la misma tabla.
      donde.push(
        contiene("coalesce(p.codigo, '')"),
        `EXISTS (SELECT 1 FROM catalogo_producto_codigos c
                  WHERE c.tenant_id = p.tenant_id AND c.producto_id = p.id AND ${contiene('c.codigo')})`,
      );
    }
    return `(${donde.join(' OR ')})`;
  });
  return partes.join(' AND ');
}
