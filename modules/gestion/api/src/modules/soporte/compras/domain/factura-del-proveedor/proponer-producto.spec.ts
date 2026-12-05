import { normalizarTextoDeFactura } from '../texto-de-factura';
import {
  claveDeCodigoDelProveedor,
  codigosRepetidos,
  comoGtin,
  EmparejadorDeProductos,
  esCodigoUtil,
  LoQueSeRecuerda,
  ProductoParaEmparejar,
} from './proponer-producto';
import { DUN_CAJA_CERVEZA, EAN_CERVEZA, EAN_COCA_ZERO } from './factura-de-prueba.fixture';

const CATALOGO: ProductoParaEmparejar[] = [
  { id: 'cerveza', nombre: 'Cerveza Cristal lata 350 cc', codigos: [EAN_CERVEZA], unidadesPorBulto: 24 },
  { id: 'coca-15', nombre: 'Coca-Cola Zero 1,5 L', codigos: [EAN_COCA_ZERO], unidadesPorBulto: 6 },
  { id: 'coca-3', nombre: 'Coca-Cola Zero 3 L', codigos: [], unidadesPorBulto: null },
  { id: 'fanta-15', nombre: 'Fanta 1,5 L', codigos: [], unidadesPorBulto: null },
  { id: 'mani', nombre: 'Maní salado 200 g', codigos: [], unidadesPorBulto: null },
  { id: 'queso-gauda', nombre: 'Queso gauda laminado', codigos: [], unidadesPorBulto: null },
  { id: 'queso-mantecoso', nombre: 'Queso mantecoso laminado', codigos: [], unidadesPorBulto: null },
  { id: 'pan', nombre: 'Pan amasado', codigos: ['4512', 'PAN-01'], unidadesPorBulto: null },
];

const emparejador = (memoria: LoQueSeRecuerda[] = []) =>
  new EmparejadorDeProductos(CATALOGO, new Map(memoria.map((m) => [m.textoNormalizado, m])));

describe('proponer el producto de cada renglón', () => {
  describe('por código de barras', () => {
    it('el EAN del proveedor es el del producto: es ese, sin dudar', () => {
      expect(
        emparejador().proponer({
          nombre: 'ALGO QUE NO SE PARECE',
          codigos: [{ tipo: 'EAN13', valor: EAN_COCA_ZERO }],
          unidad: 'UN',
        }),
      ).toEqual({ productoId: 'coca-15', por: 'codigo_de_barras', enBultos: false });
    });

    it('el código de la CAJA lleva a la unidad, y propone que viene en cajas', () => {
      // La distribuidora factura por caja con el DUN14; tu producto tiene el
      // EAN de la lata. Sin esta cuenta, no calzaba nunca.
      expect(
        emparejador().proponer({
          nombre: 'CERVEZA',
          codigos: [{ tipo: 'DUN14', valor: DUN_CAJA_CERVEZA }],
          unidad: null,
        }),
      ).toEqual({ productoId: 'cerveza', por: 'codigo_de_barras', enBultos: true });
    });

    it('el código con ceros adelante es el mismo código', () => {
      expect(
        emparejador().proponer({ nombre: 'X', codigos: [{ tipo: 'EAN13', valor: `0${EAN_COCA_ZERO}` }], unidad: null })
          ?.productoId,
      ).toBe('coca-15');
    });

    it('EL CÓDIGO INTERNO DEL PROVEEDOR NO ES UN CÓDIGO DE BARRAS, aunque se parezca a uno tuyo', () => {
      // Tu pan tiene el código corto "4512" (un catálogo importado de Eleventa
      // los tiene así) y el proveedor manda su código interno "004512" para una
      // cerveza. Antes se proponía el pan, marcado como seguro.
      const propuesta = emparejador().proponer({
        nombre: 'CERVEZA ESCUDO LATA',
        codigos: [{ tipo: 'INT1', valor: '004512' }],
        unidad: null,
      });
      expect(propuesta?.productoId).not.toBe('pan');
      expect(
        emparejador().proponer({ nombre: 'X', codigos: [{ tipo: 'INT1', valor: 'PAN-01' }], unidad: null }),
      ).toBeNull();
    });

    it('un EAN que viene como código interno sí sirve: lo que manda es que sea un código de barras válido', () => {
      expect(
        emparejador().proponer({ nombre: 'X', codigos: [{ tipo: 'INT1', valor: EAN_COCA_ZERO }], unidad: null })
          ?.productoId,
      ).toBe('coca-15');
    });

    it('un código con el largo de un EAN pero con el verificador malo no calza', () => {
      const malo = EAN_COCA_ZERO.slice(0, 12) + String((Number(EAN_COCA_ZERO[12]) + 1) % 10);
      expect(
        emparejador().proponer({ nombre: 'X', codigos: [{ tipo: 'EAN13', valor: malo }], unidad: null }),
      ).toBeNull();
    });
  });

  describe('por lo que ya aprendió de ese proveedor', () => {
    it('por su código interno, aunque haya cambiado el nombre', () => {
      const propuesta = emparejador([
        { textoNormalizado: claveDeCodigoDelProveedor('MAN-200'), productoId: 'mani', enBultos: false },
      ]).proponer({ nombre: 'MANI OFERTA 2X1', codigos: [{ tipo: 'INT1', valor: 'MAN-200' }], unidad: 'UN' });
      expect(propuesta).toEqual({ productoId: 'mani', por: 'memoria', enBultos: false });
    });

    it('por cómo escribe el nombre, y recuerda que venía en cajas', () => {
      const propuesta = emparejador([
        { textoNormalizado: normalizarTextoDeFactura('Queso Gauda X 1KG'), productoId: 'queso-gauda', enBultos: true },
      ]).proponer({ nombre: 'QUESO GAUDA  X 1KG', codigos: [], unidad: 'UN' });
      expect(propuesta).toEqual({ productoId: 'queso-gauda', por: 'memoria', enBultos: true });
    });

    it('un código que la factura repite en varios renglones no se usa para recordar', () => {
      // El proveedor que pone "0" o el mismo código a todo no dice qué producto
      // es: proponía el último aprendido para todos los renglones.
      const memoria = [{ textoNormalizado: claveDeCodigoDelProveedor('GEN-1'), productoId: 'mani', enBultos: false }];
      const propuesta = emparejador(memoria).proponer(
        { nombre: 'DETERGENTE LIQUIDO 3L', codigos: [{ tipo: 'INT1', valor: 'GEN-1' }], unidad: null },
        new Set(['GEN-1']),
      );
      expect(propuesta).toBeNull();
    });

    it('lo aprendido sobre un producto que ya no está en el catálogo no se propone', () => {
      const propuesta = emparejador([
        { textoNormalizado: normalizarTextoDeFactura('PRODUCTO VIEJO'), productoId: 'borrado', enBultos: null },
      ]).proponer({ nombre: 'PRODUCTO VIEJO', codigos: [], unidad: null });
      expect(propuesta?.productoId).not.toBe('borrado');
    });

    it('si no sabe si venía en cajas, lo deduce de la unidad del renglón', () => {
      const propuesta = emparejador([
        { textoNormalizado: normalizarTextoDeFactura('MANI'), productoId: 'mani', enBultos: null },
      ]).proponer({ nombre: 'MANI', codigos: [], unidad: 'CAJA' });
      expect(propuesta?.enBultos).toBe(true);
    });
  });

  describe('por nombre parecido', () => {
    it('"BEB COCA COLA ZERO 1.5LT DESECH" es la Coca-Cola Zero de 1,5 L y no la de 3 L', () => {
      expect(
        emparejador().proponer({ nombre: 'BEB COCA COLA ZERO 1.5LT DESECH', codigos: [], unidad: 'UN' }),
      ).toEqual({ productoId: 'coca-15', por: 'parecido', enBultos: false });
    });

    it('"MANI SALADO MARCO POLO 200GR" es el maní de 200 g', () => {
      expect(
        emparejador().proponer({ nombre: 'MANI SALADO MARCO POLO 200GR', codigos: [], unidad: 'UN' })?.productoId,
      ).toBe('mani');
    });

    it('"QUESO LAMINADO" a secas no propone ninguno de los dos quesos: una propuesta dudosa es peor que ninguna', () => {
      expect(emparejador().proponer({ nombre: 'QUESO LAMINADO', codigos: [], unidad: null })).toBeNull();
    });

    it('algo que no se parece a nada no propone nada', () => {
      expect(emparejador().proponer({ nombre: 'DETERGENTE LIQUIDO 3L', codigos: [], unidad: null })).toBeNull();
    });
  });
});

describe('qué código sirve para qué', () => {
  it('un código de barras se reconoce por su largo y su verificador, con o sin ceros adelante', () => {
    expect(comoGtin(EAN_COCA_ZERO)).toBe(`0${EAN_COCA_ZERO}`);
    expect(comoGtin(`0${EAN_COCA_ZERO}`)).toBe(`0${EAN_COCA_ZERO}`);
    expect(comoGtin('4512')).toBeNull();
    expect(comoGtin('00000000')).toBeNull();
  });

  it('"0", "-" y "S/C" no sirven para recordar; un código de verdad sí', () => {
    expect(['0', '00', '-', 'S/C', ' '].map(esCodigoUtil)).toEqual([false, false, false, false, false]);
    expect(esCodigoUtil('CER-350')).toBe(true);
  });

  it('dice qué códigos se repiten en la factura', () => {
    expect(
      codigosRepetidos([
        { codigos: [{ tipo: 'INT1', valor: 'A' }] },
        { codigos: [{ tipo: 'INT1', valor: 'A' }, { tipo: 'INT1', valor: 'B' }] },
      ]),
    ).toEqual(new Set(['A']));
  });
});

describe('las presentaciones y el SKU al emparejar', () => {
  const CAJA_CRISTAL = '17802100000009';
  const conPresentaciones = (memoria: LoQueSeRecuerda[] = []) =>
    new EmparejadorDeProductos(
      [
        ...CATALOGO,
        {
          id: 'cristal-470',
          nombre: 'Cristal lata 470',
          codigos: [],
          unidadesPorBulto: null,
          sku: 'CR-470',
          presentaciones: [{ id: 'caja-24', codigos: [CAJA_CRISTAL] }],
        },
      ],
      new Map(memoria.map((m) => [m.textoNormalizado, m])),
    );

  it('el código de la caja cargada como presentación propone el producto EN esa caja', () => {
    expect(
      conPresentaciones().proponer({ nombre: 'CERV CRISTAL 470 CJ', codigos: [{ tipo: 'DUN14', valor: CAJA_CRISTAL }], unidad: 'CJ' }),
    ).toEqual({ productoId: 'cristal-470', por: 'codigo_de_barras', enBultos: true, presentacionId: 'caja-24' });
  });

  it('el código interno del proveedor que es tu SKU propone ese producto, seguro si el nombre se parece', () => {
    expect(
      conPresentaciones().proponer({ nombre: 'CERV CRISTAL LT 470', codigos: [{ tipo: 'INT1', valor: 'cr-470' }], unidad: 'UN' }),
    ).toEqual({ productoId: 'cristal-470', por: 'sku', enBultos: false });
  });

  it('el SKU con un nombre que no se parece queda para revisar (revisión del 24-10)', () => {
    expect(
      conPresentaciones().proponer({ nombre: 'ALGO RARO', codigos: [{ tipo: 'INT1', valor: 'cr-470' }], unidad: 'UN' }),
    ).toEqual({ productoId: 'cristal-470', por: 'sku_a_revisar', enBultos: false });
  });

  it('el código del proveedor que casualmente es el SKU de tu pan no le gana al nombre parecido', () => {
    const catalogo: ProductoParaEmparejar[] = [
      { id: 'pan', nombre: 'Pan amasado', codigos: [], unidadesPorBulto: null, sku: '4512' },
      { id: 'escudo', nombre: 'Cerveza Escudo lata 470', codigos: [], unidadesPorBulto: null },
    ];
    const conSku = new EmparejadorDeProductos(catalogo, new Map());
    const renglon = { nombre: 'CERV ESCUDO LT 470', codigos: [{ tipo: 'INT1', valor: '4512' }], unidad: 'UN' };
    expect(conSku.proponer(renglon)).toEqual({ productoId: 'escudo', por: 'parecido', enBultos: false });
    // Sin nada parecido, el pan se propone igual, pero para revisar: nunca como seguro.
    const soloElPan = new EmparejadorDeProductos([catalogo[0]], new Map());
    expect(soloElPan.proponer(renglon)).toEqual({ productoId: 'pan', por: 'sku_a_revisar', enBultos: false });
  });

  it('lo aprendido del proveedor pesa más que el SKU, y recuerda en qué caja venía', () => {
    const recuerdo: LoQueSeRecuerda = {
      textoNormalizado: claveDeCodigoDelProveedor('CR-470'),
      productoId: 'mani',
      enBultos: true,
      presentacionId: null,
    };
    expect(
      conPresentaciones([recuerdo]).proponer({ nombre: 'X', codigos: [{ tipo: 'INT1', valor: 'CR-470' }], unidad: null }),
    ).toEqual({ productoId: 'mani', por: 'memoria', enBultos: true });
    const enCaja: LoQueSeRecuerda = {
      textoNormalizado: normalizarTextoDeFactura('CERVEZA CRISTAL 470'),
      productoId: 'cristal-470',
      enBultos: true,
      presentacionId: 'caja-24',
    };
    expect(
      conPresentaciones([enCaja]).proponer({ nombre: 'CERVEZA CRISTAL 470', codigos: [], unidad: null }),
    ).toEqual({ productoId: 'cristal-470', por: 'memoria', enBultos: true, presentacionId: 'caja-24' });
  });
});
