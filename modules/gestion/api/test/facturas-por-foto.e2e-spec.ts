/**
 * LA FACTURA POR FOTO, DE PUNTA A PUNTA.
 *
 * El celular abre el QR del negocio, manda la foto sin sesión, la IA la lee
 * (acá, una de mentira que contesta lo que diría la de verdad) y la factura
 * aparece en Compras. Se revisa con la misma pantalla del XML y se confirma
 * con el mismo `xml/cargar`; al quedar cargada sale sola de la bandeja.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { ClienteDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas, sembrarConfiguracionDePruebas } from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { LectorDeFotosPort, LoQueLeyo, ModoDeLectura } from '../src/modules/soporte/compras/application/ports/lector-de-fotos.port';
import { LecturaDeLaFoto } from '../src/modules/soporte/compras/domain/factura-de-la-foto/lectura-de-la-foto';
import { FotosDeFacturasRepository } from '../src/modules/soporte/compras/domain/repositories/fotos-de-facturas.repository';
import { TenantContext } from '../src/shared/infrastructure/tenant-context';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]);

const LEIDA: LecturaDeLaFoto = {
  tipo: 'factura',
  varios: false,
  completa: true,
  rutEmisor: '76.481.230-1',
  razonSocial: 'DISTRIBUIDORA DEL SUR LTDA.',
  rutReceptor: '76.123.456-0',
  folio: 184302,
  fecha: '2026-11-07',
  vence: null,
  neto: 18960,
  exento: null,
  iva: 3602,
  impuestos: [{ cod: '26', tasa: 20.5, monto: 3887 }],
  descuento: null,
  total: 26449,
  l: [{ c: 24, d: 'CERVEZA LATA 470CC', p: 790, m: 18960, i: '26' }],
};

class LectorDePrueba extends LectorDeFotosPort {
  respuesta: LecturaDeLaFoto = LEIDA;
  modos: ModoDeLectura[] = [];
  encendido() {
    return true;
  }
  async leer(_imagenes: Buffer[], modo: ModoDeLectura): Promise<LoQueLeyo> {
    this.modos.push(modo);
    return { lectura: this.respuesta, tokensEntrada: 2400, tokensSalida: 150 };
  }
}

interface Foto {
  id: string;
  estado: string;
  motivo: string | null;
  queHacer: string | null;
  folio: number | null;
  montoTotal: number | null;
}

describe('Compras · las facturas por foto — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  const lector = new LectorDePrueba();

  beforeAll(async () => {
    const entorno = await crearAppDePruebas(undefined, (m) => m.overrideProvider(LectorDeFotosPort).useValue(lector));
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    lector.respuesta = LEIDA;
    lector.modos = [];
    const db = app.get(DataSource);
    await db.query(
      `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado)
       VALUES ($1, 'Botillería San Andrés', 'botisanandres', 'generico', 'pyme', 'activo')
       ON CONFLICT (id) DO NOTHING`,
      [TENANT_ID_PRUEBA],
    );
    await sembrarConfiguracionDePruebas(db);
    await db.query(
      `UPDATE tenancy_configuraciones
          SET jsonb_negocio = jsonb_set(coalesce(jsonb_negocio, '{}'::jsonb), '{rut}', '"76123456-0"'::jsonb)
        WHERE tenant_id = $1`,
      [TENANT_ID_PRUEBA],
    );
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const sinSesion = () => request(app.getHttpServer() as Parameters<typeof request>[0]);

  async function laLlave(): Promise<string> {
    return ((await http.get('/facturas-compra/fotos')).body as { llave: string }).llave;
  }

  async function mandarFoto(llave: string) {
    return sinSesion()
      .post(`/fotos-de-facturas/${llave}`)
      .attach('entera', JPEG, 'hoja.jpg')
      .attach('arriba', JPEG, 'arriba.jpg')
      .attach('abajo', JPEG, 'abajo.jpg');
  }

  /** La lectura corre en segundo plano: se espera a que termine. */
  async function fotosCuandoTermine(): Promise<Foto[]> {
    for (let i = 0; i < 50; i += 1) {
      const { fotos } = (await http.get('/facturas-compra/fotos')).body as { fotos: Foto[] };
      if (fotos.every((f) => f.estado !== 'leyendo')) return fotos;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('la lectura no terminó');
  }

  it('llega la foto por el QR, se lee, se revisa como XML, se carga y sale de la bandeja', async () => {
    const llave = await laLlave();
    expect(llave).toMatch(/^[A-Za-z0-9_-]{32}$/);
    // La misma llave cada vez: el QR impreso sigue sirviendo.
    expect(await laLlave()).toBe(llave);

    const deQuien = await sinSesion().get(`/fotos-de-facturas/${llave}`);
    expect(deQuien.status).toBe(200);
    expect(deQuien.body).toEqual({ negocio: 'Botillería San Andrés', encendido: true });

    const subida = await mandarFoto(llave);
    expect(subida.status).toBe(201);

    const [foto] = await fotosCuandoTermine();
    expect(foto).toMatchObject({ estado: 'lista', folio: 184302, montoTotal: 26449, queHacer: null });
    expect(lector.modos).toEqual(['rapida']);

    const leida = await http.get(`/facturas-compra/fotos/${foto.id}/leida`);
    expect(leida.status).toBe(200);
    const { archivo, facturas } = leida.body as {
      archivo: string;
      facturas: Array<{ folio: number; impedimento: unknown; avisos: Array<{ codigo: string }>; renglones: Array<{ impuestoAdicional: number }> }>;
    };
    expect(facturas[0]).toMatchObject({ folio: 184302, impedimento: null });
    expect(facturas[0].avisos.map((a) => a.codigo)).toContain('LEIDA_DE_UNA_FOTO');
    expect(facturas[0].avisos.map((a) => a.codigo)).not.toContain('TIMBRE_SIN_VERIFICAR');
    expect(facturas[0].renglones[0].impuestoAdicional).toBe(3887);

    const imagen = await http.get(`/facturas-compra/fotos/${foto.id}/imagen`);
    expect(imagen.status).toBe(200);
    expect(imagen.headers['content-type']).toBe('image/jpeg');

    const cerveza = await http.post('/productos').send({ nombre: 'Cerveza lata 470 cc', precio: 1290, tasaIva: '19' });
    const cargada = await http.post('/facturas-compra/xml/cargar').send({
      archivo,
      tipoDte: 33,
      folio: 184302,
      rutEmisor: '76481230-1',
      renglones: [{ numero: 1, productoId: (cerveza.body as { id: string }).id }],
    });
    expect(cargada.status).toBe(201);

    expect(((await http.get('/facturas-compra/fotos')).body as { fotos: Foto[] }).fotos).toEqual([]);
  });

  it('la foto cortada queda pidiendo otra, con qué hacer en palabras', async () => {
    lector.respuesta = { ...LEIDA, completa: false, total: null };
    expect((await mandarFoto(await laLlave())).status).toBe(201);
    const [foto] = await fotosCuandoTermine();
    expect(foto).toMatchObject({ estado: 'otra_foto', motivo: 'FOTO_CORTADA' });
    expect(foto.queHacer).toContain('Saca otra');
    expect((await http.get(`/facturas-compra/fotos/${foto.id}/leida`)).status).toBe(409);
  });

  describe('volver a leer, solo la que falló y con tope', () => {
    /** Las sumas no cuadran en ningún paso: la lectura termina en "no se pudo". */
    const NO_CUADRA: LecturaDeLaFoto = { ...LEIDA, total: 1 };
    const volverALeer = (id: string) => http.post(`/facturas-compra/fotos/${id}/volver-a-leer`);

    it('una foto ya leída no se vuelve a leer: no gasta lecturas ni pierde lo leído', async () => {
      expect((await mandarFoto(await laLlave())).status).toBe(201);
      const [foto] = await fotosCuandoTermine();
      expect(foto.estado).toBe('lista');
      const llamadasAntes = lector.modos.length;

      const otraVez = await volverALeer(foto.id);

      expect(otraVez.status).toBe(409);
      expect(otraVez.body).toMatchObject({ code: 'FOTO_DE_FACTURA_NO_SE_VUELVE_A_LEER' });
      expect(lector.modos).toHaveLength(llamadasAntes);
      expect((await fotosCuandoTermine())[0]).toMatchObject({ estado: 'lista', folio: 184302 });
    });

    it('la que falló se vuelve a leer, y a la cuarta vez ya no', async () => {
      lector.respuesta = NO_CUADRA;
      expect((await mandarFoto(await laLlave())).status).toBe(201);
      const [foto] = await fotosCuandoTermine();
      expect(foto.estado).toBe('no_se_pudo');

      for (let vez = 1; vez <= 3; vez += 1) {
        expect((await volverALeer(foto.id)).status).toBe(202);
        expect((await fotosCuandoTermine())[0].estado).toBe('no_se_pudo');
      }
      const llamadasAntes = lector.modos.length;
      const cuarta = await volverALeer(foto.id);

      expect(cuarta.status).toBe(409);
      expect(cuarta.body).toMatchObject({ code: 'FOTO_DE_FACTURA_NO_SE_VUELVE_A_LEER' });
      expect((cuarta.body as { message: string }).message).toContain('Saca otra');
      expect(lector.modos).toHaveLength(llamadasAntes);
    });

    it('veinte pedidos a la vez sobre la misma foto: entra uno solo', async () => {
      // Directo contra el repositorio: es la sentencia la que decide, y así los
      // veinte llegan de verdad juntos y ninguna lectura corre en el medio.
      lector.respuesta = NO_CUADRA;
      expect((await mandarFoto(await laLlave())).status).toBe(201);
      const [foto] = await fotosCuandoTermine();
      const fotos = app.get(FotosDeFacturasRepository, { strict: false });
      const reglas = { trabadaAntesDe: new Date(Date.now() - 3 * 60 * 1000), maximo: 3 };

      const resultados = await TenantContext.run(TENANT_ID_PRUEBA, () =>
        Promise.all(Array.from({ length: 20 }, () => fotos.volverALeer(foto.id, reglas))),
      );

      expect(resultados.filter((r) => r === 'vuelve')).toHaveLength(1);
      expect(resultados.filter((r) => r === 'leyendo')).toHaveLength(19);
    });

    it('la foto de otro negocio o que no existe sigue respondiendo 404', async () => {
      const nadie = await volverALeer('3b0f2c1e-8a7d-4c9b-9e5a-1f2d3c4b5a6e');
      expect(nadie.status).toBe(404);
    });
  });

  it('cambiar el QR deja sin servir el anterior', async () => {
    const vieja = await laLlave();
    const { llave: nueva } = (await http.post('/facturas-compra/fotos/llave')).body as { llave: string };
    expect(nueva).not.toBe(vieja);
    expect((await sinSesion().get(`/fotos-de-facturas/${vieja}`)).status).toBe(404);
    expect((await mandarFoto(vieja)).status).toBe(404);
    expect((await mandarFoto(nueva)).status).toBe(201);
    // La lectura sigue sola: se espera, para que no escriba mientras la
    // siguiente prueba limpia la base.
    await fotosCuandoTermine();
  });

  it('lo que no es JPEG no entra', async () => {
    const llave = await laLlave();
    const pdf = await sinSesion().post(`/fotos-de-facturas/${llave}`).attach('entera', Buffer.from('%PDF-1.7'), 'f.pdf');
    expect(pdf.status).toBe(422);
    expect(pdf.body).toMatchObject({ code: 'IMAGEN_DE_FACTURA_INVALIDA' });
  });

  it('descartar la saca de la bandeja', async () => {
    expect((await mandarFoto(await laLlave())).status).toBe(201);
    const [foto] = await fotosCuandoTermine();
    expect((await http.patch(`/facturas-compra/fotos/${foto.id}/descartar`)).status).toBe(200);
    expect(((await http.get('/facturas-compra/fotos')).body as { fotos: Foto[] }).fotos).toEqual([]);
  });
});
