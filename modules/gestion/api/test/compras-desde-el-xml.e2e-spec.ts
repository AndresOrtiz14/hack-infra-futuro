/**
 * LA FACTURA DEL PROVEEDOR ENTRA DESDE SU XML, DE PUNTA A PUNTA.
 *
 * Lo que las pruebas unitarias no pueden decir: que las columnas nuevas
 * existen y se leen de vuelta, que los totales del documento sobreviven a la
 * base, y que el evento de la compra termina subiendo el stock y moviendo el
 * costo con el impuesto a las bebidas sumado. Se usa el mismo envío de la
 * distribuidora que las pruebas del dominio, mandado en ISO-8859-1 como llega
 * de verdad.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from './utils/app-de-pruebas';
import {
  armarFactura,
  EAN_CERVEZA,
  EAN_COCA_ZERO,
  ENVIO_DE_LA_DISTRIBUIDORA,
  RUT_DISTRIBUIDORA,
} from '../src/modules/soporte/compras/domain/factura-del-proveedor/factura-de-prueba.fixture';

const enBase64 = (texto: string) => Buffer.from(texto, 'latin1').toString('base64');

/** El cuerpo de las respuestas, dicho en tipos para no leer `any` a ciegas. */
interface FacturaLeida {
  tipoDte: number;
  folio: number;
  emisor: { rut: string; razonSocial: string };
  proveedor: { id: string; quitado: boolean } | null;
  impedimento: { codigo: string } | null;
  renglones: Array<{ numero: number; propuesta: { productoId: string; enBultos: boolean } | null }>;
  avisos: Array<{ codigo: string; gravedad: string; texto: string }>;
  advertencias: string[];
}
interface Leidas {
  facturas: FacturaLeida[];
}
interface Cargada {
  proveedorId: string;
}
interface Rechazo {
  code: string;
  message: string;
}

describe('Compras · la factura del proveedor desde su XML — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;

  beforeAll(async () => {
    const entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(app.get(DataSource));
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  async function crearProducto(datos: Record<string, unknown>): Promise<string> {
    const r = await http.post('/productos').send({ precio: 1000, tasaIva: '19', ...datos });
    expect(r.status).toBe(201);
    return (r.body as { id: string }).id;
  }

  async function elCatalogo() {
    const cerveza = await crearProducto({ nombre: 'Cerveza Cristal lata 350 cc', codigo: EAN_CERVEZA });
    const caja = await http
      .patch(`/productos/${cerveza}/fraccionamiento`)
      .send({ presentacion: 'Caja de 24', unidadesPorBulto: 24 });
    expect(caja.status).toBe(200);
    const coca = await crearProducto({ nombre: 'Coca-Cola Zero 1,5 L', codigo: EAN_COCA_ZERO });
    const mani = await crearProducto({ nombre: 'Maní salado 200 g' });
    return { cerveza, coca, mani };
  }

  const stockDe = async (id: string) =>
    Number(((await http.get(`/inventario/stock/${id}`)).body as { cantidad: number | string }).cantidad);
  const costoDe = async (id: string) =>
    ((await http.get('/productos')).body as Array<{ id: string; costo: number | null }>).find((p) => p.id === id)
      ?.costo ?? null;

  it('leer, confirmar con un clic, y ver entrar el stock y el costo', async () => {
    const { cerveza, coca, mani } = await elCatalogo();

    const leida = await http.post('/facturas-compra/xml/leer').send({ archivo: enBase64(ENVIO_DE_LA_DISTRIBUIDORA) });
    expect(leida.status).toBe(200);
    const [factura, nota] = (leida.body as Leidas).facturas;
    // Desde el 19-10 la nota de crédito también entra (antes: DOCUMENTO_NO_SE_CARGA_DESDE_XML).
    expect(nota.impedimento).toBeNull();
    expect(factura.impedimento).toBeNull();
    expect(factura.emisor.razonSocial).toBe('DISTRIBUIDORA DEL SUR & CIA LTDA');
    // Los avisos llegan con su código y su gravedad, y también como frases para
    // la pantalla de antes del código.
    expect(factura.avisos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ codigo: 'GUIA_YA_INGRESADA', gravedad: 'peligro' }),
        expect.objectContaining({ codigo: 'GARANTIA_DE_ENVASES', gravedad: 'informa' }),
      ]),
    );
    expect(factura.avisos.map((a) => a.texto)).toEqual(factura.advertencias);
    expect(factura.renglones.map((r) => r.propuesta?.productoId)).toEqual([
      cerveza,
      coca,
      mani,
    ]);

    // El clic: la pantalla manda las propuestas tal como vinieron.
    const cargada = await http.post('/facturas-compra/xml/cargar').send({
      archivo: enBase64(ENVIO_DE_LA_DISTRIBUIDORA),
      tipoDte: factura.tipoDte,
      folio: factura.folio,
      rutEmisor: factura.emisor.rut,
      renglones: factura.renglones.map((r) => ({
        numero: r.numero,
        productoId: r.propuesta?.productoId,
        enBultos: r.propuesta?.enBultos,
      })),
    });
    expect(cargada.status).toBe(201);
    expect(cargada.body).toMatchObject({
      neto: 38514,
      iva: 7318,
      otrosImpuestos: 5880,
      total: 51712,
      proveedorNuevo: true,
    });

    // Dos cajas de 24 entran como 48 latas.
    expect(await stockDe(cerveza)).toBe(48);
    expect(await stockDe(coca)).toBe(12);
    expect(await stockDe(mani)).toBe(10);

    // La bebida cuesta 970 y no 882: el impuesto a las bebidas es costo.
    expect(await costoDe(coca)).toBe(970);
    expect(await costoDe(mani)).toBe(441);
    // La lata: 14.171 la caja de 24.
    expect(await costoDe(cerveza)).toBeCloseTo(14171 / 24, 0);

    // Los totales del documento sobreviven a la base.
    const { proveedorId } = cargada.body as Cargada;
    const lista = await http.get(`/facturas-compra?proveedorId=${proveedorId}`);
    expect(lista.body).toEqual([
      expect.objectContaining({
        numeroDocumento: '4521',
        neto: 38514,
        iva: 7318,
        otrosImpuestos: 5880,
        total: 51712,
        desdeXml: true,
        // El vencimiento del XML (FchVenc) se guarda: antes se leía y se perdía.
        fechaVencimiento: '2026-11-08',
        saldo: 51712,
      }),
    ]);

    // Y la segunda vez dice que ya está cargada antes de dejar confirmar.
    const otraVez = await http.post('/facturas-compra/xml/leer').send({ archivo: enBase64(ENVIO_DE_LA_DISTRIBUIDORA) });
    const [repetida] = (otraVez.body as Leidas).facturas;
    expect(repetida.impedimento?.codigo).toBe('FACTURA_COMPRA_REPETIDA');
    expect(repetida.proveedor).toMatchObject({ id: proveedorId, quitado: false });
  });

  it('subir el PDF en vez del XML dice qué subir', async () => {
    const r = await http
      .post('/facturas-compra/xml/leer')
      .send({ archivo: Buffer.from('%PDF-1.7 factura').toString('base64') });
    expect(r.status).toBe(409);
    expect((r.body as Rechazo).code).toBe('XML_DE_FACTURA_ILEGIBLE');
    expect((r.body as Rechazo).message).toMatch(/sube el archivo XML/i);
  });

  it('un renglón sin producto no deja nada a medias', async () => {
    await elCatalogo();
    const r = await http.post('/facturas-compra/xml/cargar').send({
      archivo: enBase64(ENVIO_DE_LA_DISTRIBUIDORA),
      tipoDte: 33,
      folio: 4521,
      rutEmisor: '96989120-4',
      renglones: [{ numero: 1, omitir: true }],
    });
    expect(r.status).toBe(409);
    expect((r.body as Rechazo).code).toBe('RENGLON_SIN_PRODUCTO');
    expect((await http.get('/proveedores')).body).toEqual([]);
  });

  // Auditoría del 19-10: la nota de crédito del proveedor no entraba desde su XML.
  it('la nota de crédito del XML rebaja la factura que corrige y saca lo devuelto', async () => {
    const { mani } = await elCatalogo();
    const facturaXml = armarFactura({
      folio: 100,
      neto: 5000,
      iva: 950,
      total: 5950,
      renglones: [{ nombre: 'MANI SALADO 200G', cantidad: 10, precio: 500, monto: 5000 }],
    });
    const cargada = await http.post('/facturas-compra/xml/cargar').send({
      archivo: enBase64(facturaXml),
      tipoDte: 33,
      folio: 100,
      rutEmisor: RUT_DISTRIBUIDORA,
      renglones: [{ numero: 1, productoId: mani }],
    });
    expect(cargada.status).toBe(201);
    expect(await stockDe(mani)).toBe(10);

    const notaXml = armarFactura({
      tipoDte: 61,
      folio: 7,
      neto: 1000,
      iva: 190,
      total: 1190,
      renglones: [{ nombre: 'DEVOLUCION MANI', cantidad: 2, precio: 500, monto: 1000 }],
      referencias: [{ tipo: '33', folio: 100, codigo: 1, razon: 'DEVOLUCION' }],
    });
    const leida = (await http.post('/facturas-compra/xml/leer').send({ archivo: enBase64(notaXml) })).body as {
      facturas: Array<{ impedimento: unknown; notaDeCredito: { facturaId: string | null; devuelveMercaderia: boolean } }>;
    };
    expect(leida.facturas[0].impedimento).toBeNull();
    expect(leida.facturas[0].notaDeCredito).toMatchObject({
      facturaId: (cargada.body as { id: string }).id,
      devuelveMercaderia: true,
    });

    const nota = await http.post('/facturas-compra/xml/cargar').send({
      archivo: enBase64(notaXml),
      tipoDte: 61,
      folio: 7,
      rutEmisor: RUT_DISTRIBUIDORA,
      renglones: [{ numero: 1, productoId: mani }],
    });

    expect(nota.status).toBe(201);
    expect(nota.body).toMatchObject({ total: 1190, rebajadoDeLaFactura: 1190 });
    expect(await stockDe(mani)).toBe(8);
    const { proveedorId } = cargada.body as Cargada;
    const lista = (await http.get(`/facturas-compra?proveedorId=${proveedorId}`)).body as Array<{
      numeroDocumento: string;
      saldo: number;
    }>;
    expect(lista.find((f) => f.numeroDocumento === '100')?.saldo).toBe(5950 - 1190);
  });

  // Auditoría del 12-11-2026: la nota de una factura que no está cargada sacaba
  // la mercadería igual, y sin su factura no había cómo deshacerlo.
  it('la nota de crédito de una factura que no está cargada no saca mercadería si nadie lo marca', async () => {
    const { mani } = await elCatalogo();
    const facturaXml = armarFactura({
      folio: 101,
      neto: 5000,
      iva: 950,
      total: 5950,
      renglones: [{ nombre: 'MANI SALADO 200G', cantidad: 10, precio: 500, monto: 5000 }],
    });
    await http.post('/facturas-compra/xml/cargar').send({
      archivo: enBase64(facturaXml),
      tipoDte: 33,
      folio: 101,
      rutEmisor: RUT_DISTRIBUIDORA,
      renglones: [{ numero: 1, productoId: mani }],
    });
    expect(await stockDe(mani)).toBe(10);

    const notaXml = armarFactura({
      tipoDte: 61,
      folio: 8,
      neto: 1000,
      iva: 190,
      total: 1190,
      renglones: [{ nombre: 'DEVOLUCION MANI', cantidad: 2, precio: 500, monto: 1000 }],
      referencias: [{ tipo: '33', folio: 999, codigo: 1, razon: 'DEVOLUCION' }],
    });
    const leida = (await http.post('/facturas-compra/xml/leer').send({ archivo: enBase64(notaXml) })).body as {
      facturas: Array<{ notaDeCredito: { facturaId: string | null; devuelveMercaderia: boolean } }>;
    };
    expect(leida.facturas[0].notaDeCredito).toMatchObject({ facturaId: null, devuelveMercaderia: false });

    const nota = await http.post('/facturas-compra/xml/cargar').send({
      archivo: enBase64(notaXml),
      tipoDte: 61,
      folio: 8,
      rutEmisor: RUT_DISTRIBUIDORA,
      renglones: [{ numero: 1, productoId: mani }],
    });

    expect(nota.status).toBe(201);
    expect(await stockDe(mani)).toBe(10);
  });
});
