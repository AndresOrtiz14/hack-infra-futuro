/**
 * LA CASILLA DE FACTURAS, DE PUNTA A PUNTA.
 *
 * Un proveedor manda la factura al correo del negocio, Cloudflare lo entrega
 * crudo en `/correo-entrante/facturas`, y la factura aparece en la bandeja.
 * Desde ahí se carga con el mismo `xml/cargar` del archivo subido a mano, y la
 * bandeja la muestra como cargada sin que nadie lo anote.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import request from 'supertest';
import MailComposer from 'nodemailer/lib/mail-composer';
import {
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { ENVIO_DE_LA_DISTRIBUIDORA } from '../src/modules/soporte/compras/domain/factura-del-proveedor/factura-de-prueba.fixture';

const LLAVE = 'llave-de-la-casilla-para-las-pruebas-0123456789';

interface Documento {
  id: string;
  tipoDte: number;
  folio: number;
  timbre: string;
  versiones: number;
}
interface Bandeja {
  direccion: string | null;
  puedeRecibir: boolean;
  documentos: Documento[];
  porRevisar: number;
}

describe('Compras · la casilla de facturas — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  const anterior = process.env.CASILLA_LLAVE;

  beforeAll(async () => {
    process.env.CASILLA_LLAVE = LLAVE;
    const entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    const db = app.get(DataSource);
    await db.query(
      `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado)
       VALUES ($1, 'Botillería San Andrés', 'botisanandres', 'generico', 'pyme', 'activo')
       ON CONFLICT (id) DO NOTHING`,
      [TENANT_ID_PRUEBA],
    );
    await sembrarConfiguracionDePruebas(db);
    await anotarRut('76123456-0');
  });

  /** Sin el RUT del negocio la casilla no recibe nada: no hay cómo saber qué es suyo. */
  async function anotarRut(rut: string | null): Promise<void> {
    await app.get(DataSource).query(
      `UPDATE tenancy_configuraciones
          SET jsonb_negocio = jsonb_set(coalesce(jsonb_negocio, '{}'::jsonb), '{rut}', $2::jsonb)
        WHERE tenant_id = $1`,
      [TENANT_ID_PRUEBA, JSON.stringify(rut)],
    );
  }

  afterAll(async () => {
    process.env.CASILLA_LLAVE = anterior;
    await cerrarApp(app);
  });

  async function correo(xml = ENVIO_DE_LA_DISTRIBUIDORA): Promise<Buffer> {
    return new MailComposer({
      from: 'dte@distribuidora.cl',
      to: 'botisanandres@facturas.higestio.com',
      subject: 'Envío de DTE',
      text: 'Adjuntamos la factura.',
      attachments: [
        { filename: 'DTE_33_4521.xml', content: Buffer.from(xml, 'latin1'), contentType: 'application/xml' },
        { filename: 'Factura 4521.pdf', content: Buffer.from('%PDF-1.7 ...'), contentType: 'application/pdf' },
      ],
    })
      .compile()
      .build();
  }

  const entregar = async (crudo: Buffer, llave = LLAVE, para = 'botisanandres@facturas.higestio.com') =>
    request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/correo-entrante/facturas')
      .set('Content-Type', 'message/rfc822')
      .set('x-llave-de-la-casilla', llave)
      .set('x-para', para)
      .send(crudo);

  it('llega el correo, queda en la bandeja, se carga, y sale de la bandeja', async () => {
    const entregado = await entregar(await correo());
    expect(entregado.status).toBe(200);
    expect(entregado.body).toMatchObject({ deUnNegocio: true, nuevos: 2, guardarCopia: false });

    const bandeja = (await http.get('/facturas-compra/bandeja')).body as Bandeja;
    expect(bandeja).toMatchObject({
      direccion: 'botisanandres@facturas.higestio.com',
      puedeRecibir: true,
      porRevisar: 2,
    });
    const factura = bandeja.documentos.find((d) => d.tipoDte === 33);
    // El timbre de la factura de prueba es inventado, y la bandeja lo dice.
    expect(factura).toMatchObject({ folio: 4521, timbre: 'invalido', versiones: 1 });

    // El archivo vuelve tal cual llegó, y se lee con el mismo xml/leer.
    const { archivo } = (await http.get(`/facturas-compra/bandeja/${factura?.id}/archivo`)).body as {
      archivo: string;
    };
    const leida = await http.post('/facturas-compra/xml/leer').send({ archivo });
    expect(leida.status).toBe(200);

    const mani = await http.post('/productos').send({ nombre: 'Maní salado 200 g', precio: 990, tasaIva: '19' });
    const cargada = await http.post('/facturas-compra/xml/cargar').send({
      archivo,
      tipoDte: 33,
      folio: 4521,
      rutEmisor: '96989120-4',
      renglones: [
        { numero: 1, omitir: true },
        { numero: 2, omitir: true },
        { numero: 3, productoId: (mani.body as { id: string }).id },
      ],
    });
    expect(cargada.status).toBe(201);

    // La factura cargada sale de la bandeja. La nota de crédito, con otro
    // número de la misma numeración, NO cuenta como cargada.
    const despues = (await http.get('/facturas-compra/bandeja')).body as Bandeja;
    expect(despues.documentos.map((d) => d.tipoDte)).toEqual([61]);
    expect(despues.porRevisar).toBe(1);
  });

  it('SIN EL RUT DEL NEGOCIO no entra nada, y pide copia al respaldo', async () => {
    await anotarRut(null);
    const r = await entregar(await correo());
    expect(r.body).toMatchObject({ sinRutDelNegocio: true, nuevos: 0, guardarCopia: true });
    expect(((await http.get('/facturas-compra/bandeja')).body as Bandeja).puedeRecibir).toBe(false);
  });

  it('sin la casilla encendida responde 503: el Worker guarda la copia y nada se pierde', async () => {
    process.env.CASILLA_LLAVE = '';
    try {
      expect((await entregar(await correo())).status).toBe(503);
    } finally {
      process.env.CASILLA_LLAVE = LLAVE;
    }
  });

  it('el mismo correo dos veces no duplica nada', async () => {
    await entregar(await correo());
    const otraVez = await entregar(await correo());
    expect(otraVez.body).toMatchObject({ nuevos: 0, repetidos: 2 });
    expect(((await http.get('/facturas-compra/bandeja')).body as Bandeja).documentos).toHaveLength(2);
  });

  it('sin la llave, o con otra, no entra nada', async () => {
    const sinLlave = await entregar(await correo(), 'otra-llave-que-no-es-la-de-la-casilla-0123456789');
    expect(sinLlave.status).toBe(401);
    expect(((await http.get('/facturas-compra/bandeja')).body as Bandeja).documentos).toHaveLength(0);
  });

  it('un correo a una dirección que no es de nadie se recibe y se ignora', async () => {
    const r = await entregar(await correo(), LLAVE, 'nadie@facturas.higestio.com');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ deUnNegocio: false, nuevos: 0 });
  });

  it('descartar lo saca de la bandeja', async () => {
    await entregar(await correo());
    const { documentos } = (await http.get('/facturas-compra/bandeja')).body as Bandeja;
    const nota = documentos.find((d) => d.tipoDte === 61);
    expect((await http.patch(`/facturas-compra/bandeja/${nota?.id}/descartar`)).status).toBe(200);
    const despues = (await http.get('/facturas-compra/bandeja')).body as Bandeja;
    expect(despues.documentos.map((d) => d.tipoDte)).toEqual([33]);
  });
});
