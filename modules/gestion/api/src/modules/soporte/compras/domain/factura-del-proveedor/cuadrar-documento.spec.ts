import { cuadrarDocumento, repartir } from './cuadrar-documento';
import { leerDocumentosDelProveedor } from './documento-del-proveedor';
import { armarFactura, ENVIO_DE_LA_DISTRIBUIDORA } from './factura-de-prueba.fixture';

const cuadrar = (xml: string) => cuadrarDocumento(leerDocumentosDelProveedor(xml)[0]);
/** Los códigos de los avisos: lo que la pantalla usa para clasificarlos. */
const codigos = (cuadrada: ReturnType<typeof cuadrar>) => cuadrada.avisos.map((a) => a.codigo);

describe('cuadrar la factura del proveedor', () => {
  describe('la factura de la distribuidora', () => {
    const cuadrada = cuadrar(ENVIO_DE_LA_DISTRIBUIDORA);
    const [cerveza, coca, mani] = cuadrada.renglones;

    it('la garantía de los envases no es mercadería: quedan tres renglones, y se avisa', () => {
      expect(cuadrada.renglones.map((r) => r.numero)).toEqual([1, 2, 3]);
      expect(cuadrada.advertencias.join(' ')).toMatch(/garantía de los envases \(\$2\.400\).*se le paga aparte/);
      expect(cuadrada.avisos).toContainEqual(expect.objectContaining({ codigo: 'GARANTIA_DE_ENVASES', gravedad: 'informa' }));
      expect(cuadrada.avisos.map((a) => a.texto)).toEqual(cuadrada.advertencias);
    });

    it('el 2% de pronto pago se reparte: el neto de cada renglón baja un 2%', () => {
      // Sin repartirlo, el costo de cada producto quedaba un 2% más alto que
      // lo que de verdad se pagó.
      expect(cerveza.montoNeto).toBe(23520);
      expect(coca.montoNeto).toBe(10584);
      expect(mani.montoNeto).toBe(4410);
    });

    it('los renglones suman EXACTAMENTE el neto de la factura', () => {
      const suma = cuadrada.renglones.reduce((s, r) => s + r.montoNeto, 0);
      expect(suma).toBe(38514);
    });

    it('el impuesto a las cervezas va a la cerveza y el de las bebidas a la bebida', () => {
      expect(cerveza.impuestoAdicional).toBe(4822);
      expect(coca.impuestoAdicional).toBe(1058);
      expect(mani.impuestoAdicional).toBe(0);
    });

    it('el precio por unidad sale del neto ya cuadrado, no del precio de lista', () => {
      expect(cerveza.precioUnitario).toBe(11760); // 23.520 / 2 cajas
      expect(coca.precioUnitario).toBe(882); // 10.584 / 12
      expect(mani.precioUnitario).toBe(441); // con el 10% del renglón y el 2% general
    });

    it('los totales son los de la factura, y lo que no es neto ni IVA son los otros impuestos', () => {
      expect(cuadrada.totales).toEqual({ neto: 38514, iva: 7318, otrosImpuestos: 5880, total: 51712 });
    });

    it('el descuento general explica la diferencia: no hay aviso de descuadre', () => {
      expect(cuadrada.advertencias.join(' ')).not.toMatch(/se cuadraron a la factura/i);
    });
  });

  it('PRECIOS CON IVA INCLUIDO: los renglones se pasan a neto, no se leen como netos', () => {
    // Leído como neto, el costo del arroz subía un 19%.
    const cuadrada = cuadrar(
      armarFactura({
        montosBrutos: true,
        neto: 2000,
        iva: 380,
        total: 2380,
        renglones: [
          { nombre: 'ARROZ', cantidad: 1, monto: 1190 },
          { nombre: 'AZUCAR', cantidad: 1, monto: 1190 },
        ],
      }),
    );
    expect(cuadrada.renglones.map((r) => r.montoNeto)).toEqual([1000, 1000]);
    expect(cuadrada.advertencias).toEqual([]);
  });

  it('LA FACTURA EXENTA: todo es exento aunque los renglones no lo digan', () => {
    const cuadrada = cuadrar(
      armarFactura({ tipoDte: 34, exento: 5000, total: 5000, renglones: [{ nombre: 'LIBRO', monto: 5000 }] }),
    );
    expect(cuadrada.renglones[0].tasaIva).toBe('0');
    expect(cuadrada.totales).toEqual({ neto: 5000, iva: 0, otrosImpuestos: 0, total: 5000 });
  });

  it('afectos y exentos en la misma factura se cuadran cada uno con su total', () => {
    const cuadrada = cuadrar(
      armarFactura({
        neto: 1000,
        exento: 300,
        iva: 190,
        total: 1490,
        renglones: [
          { nombre: 'PAN', monto: 1000 },
          { nombre: 'HUEVOS', monto: 300, indExe: 1 },
        ],
      }),
    );
    expect(cuadrada.renglones.map((r) => [r.tasaIva, r.montoNeto])).toEqual([
      ['19', 1000],
      ['0', 300],
    ]);
    expect(cuadrada.totales.neto).toBe(1300);
  });

  it('si los renglones no suman lo que dice la factura, se cuadra igual pero SE AVISA', () => {
    const cuadrada = cuadrar(
      armarFactura({
        neto: 9000,
        iva: 1710,
        total: 10710,
        renglones: [{ nombre: 'ACEITE', monto: 10000, cantidad: 10 }],
      }),
    );
    expect(cuadrada.renglones[0].montoNeto).toBe(9000);
    expect(cuadrada.advertencias.join(' ')).toMatch(/suman \$10\.000 y la factura dice \$9\.000/);
    expect(cuadrada.avisos).toContainEqual(expect.objectContaining({ codigo: 'MONTOS_NO_CALZAN', gravedad: 'revisar' }));
  });

  it('lo no facturable y el monto que no está en ningún renglón traen su código', () => {
    const cuadrada = cuadrar(
      armarFactura({
        neto: 1000,
        exento: 500,
        iva: 190,
        total: 1690,
        renglones: [
          { nombre: 'ARROZ', monto: 1000 },
          { nombre: 'TAZON DE REGALO', monto: 0, indExe: 2 },
        ],
      }),
    );
    expect(cuadrada.avisos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ codigo: 'NO_FACTURABLE', gravedad: 'informa' }),
        expect.objectContaining({ codigo: 'MONTO_SIN_RENGLONES', gravedad: 'revisar' }),
      ]),
    );
  });

  it('el impuesto a las bebidas sin renglones marcados se reparte entre todos, y se avisa', () => {
    const cuadrada = cuadrar(
      armarFactura({
        neto: 2000,
        iva: 380,
        impuestos: [{ tipo: '27', tasa: 10, monto: 200 }],
        total: 2580,
        renglones: [
          { nombre: 'JUGO', monto: 1000 },
          { nombre: 'NECTAR', monto: 1000 },
        ],
      }),
    );
    expect(cuadrada.renglones.map((r) => r.impuestoAdicional)).toEqual([100, 100]);
    expect(cuadrada.advertencias.join(' ')).toMatch(/sin decir en qué renglones/);
    expect(codigos(cuadrada)).toContain('IMPUESTO_REPARTIDO');
  });

  it('EL IVA ANTICIPADO DE LA HARINA no es costo: se recupera como el IVA', () => {
    const cuadrada = cuadrar(
      armarFactura({
        neto: 10000,
        iva: 1900,
        impuestos: [{ tipo: '19', tasa: 12, monto: 1200 }],
        total: 13100,
        renglones: [{ nombre: 'HARINA 25KG', monto: 10000, codImpAdic: '19' }],
      }),
    );
    expect(cuadrada.renglones[0].impuestoAdicional).toBe(0);
    expect(cuadrada.totales.otrosImpuestos).toBe(1200);
    expect(cuadrada.advertencias).toEqual([]);
  });

  it('un impuesto que no conocemos no se suma al costo, y se avisa', () => {
    const cuadrada = cuadrar(
      armarFactura({
        neto: 1000,
        iva: 190,
        impuestos: [{ tipo: '45', monto: 500 }],
        total: 1690,
        renglones: [{ nombre: 'FUEGOS', monto: 1000 }],
      }),
    );
    expect(cuadrada.renglones[0].impuestoAdicional).toBe(0);
    expect(cuadrada.advertencias.join(' ')).toMatch(/código 45/);
    expect(cuadrada.avisos).toContainEqual(expect.objectContaining({ codigo: 'IMPUESTO_DESCONOCIDO', gravedad: 'revisar' }));
  });

  it('la factura exenta con un descuento general no inventa descuadres', () => {
    const cuadrada = cuadrar(
      armarFactura({
        tipoDte: 34,
        exento: 4500,
        total: 4500,
        renglones: [{ nombre: 'LIBRO', monto: 5000 }],
        descuentosGlobales: [{ movimiento: 'D', tipoValor: '$', valor: 500 }],
      }),
    );
    expect(cuadrada.renglones[0].montoNeto).toBe(4500);
    expect(cuadrada.advertencias).toEqual([]);
  });

  it('EL PRECIO DE CENTAVOS: el costo se guarda en pesos enteros, y se avisa', () => {
    // 2.400 tornillos por $3.360 son $1,4 cada uno; guardados como $1, el
    // inventario recibía un 29% menos de costo sin que nadie lo supiera.
    const cuadrada = cuadrar(
      armarFactura({
        neto: 3360,
        iva: 638,
        total: 3998,
        renglones: [{ nombre: 'TORNILLO 6X1', cantidad: 2400, monto: 3360 }],
      }),
    );
    expect(cuadrada.renglones[0].precioUnitario).toBe(1);
    expect(cuadrada.advertencias.join(' ')).toMatch(/\$1,4 por unidad.*En cajas/);
    expect(codigos(cuadrada)).toContain('PRECIO_CON_DECIMALES');
  });

  it('una retención que baja el total se avisa en vez de quedar como un impuesto negativo mudo', () => {
    const cuadrada = cuadrar(
      armarFactura({
        neto: 10000,
        iva: 1900,
        impuestos: [{ tipo: '30', monto: 1900 }],
        total: 10000,
        renglones: [{ nombre: 'POROTOS', monto: 10000 }],
      }),
    );
    expect(cuadrada.totales.otrosImpuestos).toBe(-1900);
    expect(cuadrada.advertencias.join(' ')).toMatch(/descuenta \$1\.900/);
    expect(codigos(cuadrada)).toContain('RETENCION_O_CREDITO');
  });

  it('un renglón sin cantidad (un servicio) cuenta como uno', () => {
    const cuadrada = cuadrar(
      armarFactura({ neto: 5000, iva: 950, total: 5950, renglones: [{ nombre: 'FLETE', monto: 5000 }] }),
    );
    expect(cuadrada.renglones[0].cantidad).toBe(1);
    expect(cuadrada.renglones[0].precioUnitario).toBe(5000);
  });
});

describe('repartir', () => {
  it('no pierde ni inventa un peso', () => {
    const partes = repartir(100, [1, 1, 1]);
    expect(partes.reduce((a, b) => a + b, 0)).toBe(100);
    expect(partes).toEqual([34, 33, 33]);
  });

  it('reparte en proporción', () => {
    expect(repartir(1000, [3, 1])).toEqual([750, 250]);
  });

  it('si todos pesan cero, reparte parejo', () => {
    expect(repartir(10, [0, 0])).toEqual([5, 5]);
  });

  it('reparte también un total negativo', () => {
    expect(repartir(-10, [1, 1])).toEqual([-5, -5]);
  });
});
