import {
  calzaConLaBusqueda,
  categoriasParaMostrar,
  llaveDeCategoria,
  ordenDeLaLista,
  palabrasDe,
  type CamposDeBusqueda,
} from './busqueda-de-productos';

/**
 * Las reglas de `lib/buscar.ts` del front, que la pantalla Productos usaba
 * cuando buscaba ella. Si alguna cambia acá, el comerciante deja de encontrar
 * lo que antes encontraba.
 */
describe('Buscar en el catálogo', () => {
  const fideos: CamposDeBusqueda = {
    textos: ['Fideos Spaghetti 400 g', 'FID-400', 'Pastas', 'Caja'],
    codigos: ['7801234500012', '7809999000011', 'FID-400', '7805555000017'],
  };
  const calza = (consulta: string, campos = fideos) =>
    calzaConLaBusqueda(campos, palabrasDe(consulta));

  it('sin nada escrito calza todo', () => {
    expect(palabrasDe('   ')).toEqual([]);
    expect(calza('')).toBe(true);
  });

  it('sin tildes ni mayúsculas, para los dos lados', () => {
    const azucar = { textos: ['Azúcar IANSA 1 kg'], codigos: [] };
    const nino = { textos: ['Pañales Niño talla G'], codigos: [] };
    expect(calza('azucar', azucar)).toBe(true);
    expect(calza('AZÚCAR', azucar)).toBe(true);
    expect(calza('nino', nino)).toBe(true);
    expect(calza('panales', nino)).toBe(true);
  });

  it('todas las palabras, en cualquier orden', () => {
    expect(calza('fideos 400')).toBe(true);
    expect(calza('400 spaghetti fideos')).toBe(true);
    expect(calza('fideos 500')).toBe(false);
  });

  it('cada palabra puede estar en un campo distinto: el nombre, la categoría o una presentación', () => {
    expect(calza('pastas fideos')).toBe(true);
    expect(calza('caja spaghetti')).toBe(true);
  });

  it('una palabra no calza pegando el final de un campo con el principio del otro', () => {
    // "g" del nombre y "fid" del SKU: "gfid" no está en ninguno de los dos.
    expect(calza('gfid')).toBe(false);
  });

  it('una sola palabra se busca también en los códigos, entero o un pedazo', () => {
    expect(calza('7801234500012')).toBe(true);
    expect(calza('99990')).toBe(true);
    expect(calza('7805555')).toBe(true);
  });

  it('con dos palabras, los códigos no cuentan: "fideos 500" no trae los de 400 por su código', () => {
    // El 500 está adentro de 7801234500012.
    expect(calza('500')).toBe(true);
    expect(calza('fideos 500')).toBe(false);
  });

  it('el SKU partido en dos palabras se encuentra igual, por el texto', () => {
    const royal = { textos: ['Cerveza Royal', 'CR-470'], codigos: ['CR-470'] };
    expect(calza('cr 470', royal)).toBe(true);
    expect(calza('cr 470', { ...royal, textos: ['Cerveza Royal'] })).toBe(false);
  });

  it('la categoría: misma llave escrita de cualquier forma', () => {
    expect(llaveDeCategoria(' Lácteos ')).toBe('lacteos');
    expect(llaveDeCategoria('LACTEOS')).toBe('lacteos');
    expect(llaveDeCategoria(null)).toBe('');
  });

  it('el orden: alfabético sin tildes ni mayúsculas, y el id desempata', () => {
    const lista = [
      { nombre: 'Zapallo', id: 'b' },
      { nombre: 'Ácido cítrico', id: 'a' },
      { nombre: 'azúcar', id: 'c' },
      { nombre: 'Azúcar', id: 'e' },
      { nombre: 'Azúcar', id: 'd' },
    ];
    expect([...lista].sort(ordenDeLaLista).map((p) => p.id)).toEqual(['a', 'd', 'e', 'c', 'b']);
  });

  describe('los botones de categoría', () => {
    it('uno por estante, con la forma mejor escrita y en orden alfabético', () => {
      expect(
        categoriasParaMostrar([
          { texto: 'lacteos', productos: 9 },
          { texto: 'Lácteos', productos: 2 },
          { texto: 'Bebidas', productos: 5 },
          { texto: 'cervezas', productos: 3 },
        ]),
      ).toEqual(['Bebidas', 'cervezas', 'Lácteos']);
    });

    it('entre dos igual de bien escritas gana la de más productos', () => {
      expect(
        categoriasParaMostrar([
          { texto: 'Confites', productos: 1 },
          { texto: 'CONFITES', productos: 4 },
        ]),
      ).toEqual(['CONFITES']);
    });

    it('las vacías no son un estante', () => {
      expect(categoriasParaMostrar([{ texto: '  ', productos: 3 }])).toEqual([]);
    });
  });
});
