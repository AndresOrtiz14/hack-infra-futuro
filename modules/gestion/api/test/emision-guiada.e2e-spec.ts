/**
 * LA BOLETA ELECTRÓNICA GUIADA (O5 del PRD del onboarding), por HTTP y contra
 * Postgres real:
 *
 * - `GET /fiscal/preparacion` dice qué le falta al negocio para emitir.
 * - Encender `fiscal` sin estar listo responde 422 `FISCAL_NO_ESTA_LISTO`.
 * - El negocio que YA emite (don Claudio) no queda preso de esa validación, y
 *   sigue vendiendo y emitiendo (NF-1).
 * - El aviso de folios por acabarse sale una vez, a la campana y al correo, sin
 *   tocar el contador de folios.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { CorreoPort } from '@shared/application/correo.port';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { EvaluarFoliosPorAcabarseUseCase } from '@modules/fiscal/application/caf/evaluar-folios-por-acabarse.use-case';
import { armarCertificadoDePruebas } from '@modules/fiscal/infrastructure/sii/certificado-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import {
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeAdminDe,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';

const EMISOR = {
  rut: '76123456-0',
  razonSocial: 'Minimarket Don Pepe SpA',
  giro: 'Almacén de barrio',
  actividadEconomica: [471100],
  direccionOrigen: 'Av. Siempre Viva 742',
  comunaOrigen: 'Santiago',
  fechaResolucion: '0',
  numeroResolucion: 0,
};

interface Configuracion {
  modulosActivos: string[];
  modulos: { emiteConSii: boolean };
}

/** El cuerpo de una respuesta, con la forma que se espera. */
const cuerpo = <T>(respuesta: request.Response): T => respuesta.body as T;

describe('La boleta electrónica guiada (O5) — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let pfx: string;

  jest.setTimeout(120_000);

  beforeAll(async () => {
    const entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    // Generar la llave RSA bloquea el hilo: se hace una vez, fuera de los tests.
    pfx = armarCertificadoDePruebas({ rut: '76123456-0', nombre: 'PEPE PEREZ' }).pfx.toString('base64');
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const db = () => app.get(DataSource);
  const servidor = () => app.getHttpServer() as App;

  /** Un negocio registrado por la API, con un cliente HTTP que habla como su admin. */
  async function negocioNuevo() {
    const alta = await http.post('/tenants').send({
      nombre: 'Minimarket Nuevo',
      subdominio: `nuevo${Math.random().toString(36).slice(2, 8)}`,
      rubro: 'almacen',
    });
    expect(alta.status).toBe(201);
    const tenantId = cuerpo<{ id: string }>(alta).id;
    const token = await tokenDeAdminDe(app, tenantId);
    const agente = request(servidor());
    const como = (req: request.Test) => req.set('X-Tenant', tenantId).set('Authorization', `Bearer ${token}`);
    return {
      get: (url: string) => como(agente.get(url)),
      put: (url: string) => como(agente.put(url)),
      patch: (url: string) => como(agente.patch(url)),
      post: (url: string) => como(agente.post(url)),
    };
  }

  /**
   * El negocio de pruebas como don Claudio: ACTIVO, sin fecha de prueba y con
   * `fiscal` encendido desde antes de esta regla. Sin emisor ni certificado
   * cargados: en modo simulado emite con el emisor fijo, así que la
   * preparación dice que le falta todo y aun así vende y emite.
   */
  async function comoDonClaudio(): Promise<void> {
    await db().query(
      `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, trial_hasta)
       VALUES ($1, 'Minimarket Don Claudio', 'donclaudioprueba', 'generico', 'pyme', 'activo', NULL)
       ON CONFLICT (id) DO NOTHING`,
      [TENANT_ID_PRUEBA],
    );
    await sembrarConfiguracionDePruebas(db());
  }

  describe('GET /fiscal/preparacion', () => {
    it('un negocio recién registrado no tiene nada, y lo dice en el orden en que se hace', async () => {
      const negocio = await negocioNuevo();

      const respuesta = await negocio.get('/fiscal/preparacion');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual({
        emisorCompleto: false,
        certificado: 'falta',
        folios: {},
        listoParaEmitir: false,
        faltantes: ['emisor', 'certificado', 'folios'],
      });
    });

    it('con emisor, certificado y folios queda listo para emitir', async () => {
      const negocio = await negocioNuevo();
      expect((await negocio.put('/emisor').send(EMISOR)).status).toBe(200);
      expect((await negocio.post('/fiscal/certificados/leer').send({ pfxBase64: pfx, password: 'secreto123' })).status).toBe(201);
      expect((await negocio.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 60 })).status).toBe(201);

      const respuesta = await negocio.get('/fiscal/preparacion');

      expect(respuesta.body).toEqual({
        emisorCompleto: true,
        certificado: 'vigente',
        folios: { '39': 60 },
        listoParaEmitir: true,
        faltantes: [],
      });
    });

    /** La pide un usuario REAL con esos módulos y nada más, como en `permisos-por-ruta`. */
    async function comoUsuarioCon(modulos: string[]) {
      const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: false, modulos });
      return request(servidor())
        .get('/fiscal/preparacion')
        .set('X-Tenant', TENANT_ID_PRUEBA)
        .set('Authorization', `Bearer ${token}`);
    }

    it('la leen las pantallas que la llaman: Configuración, el Resumen y Vender', async () => {
      expect((await comoUsuarioCon(['config'])).status).toBe(200);
      expect((await comoUsuarioCon(['dashboard'])).status).toBe(200);
      // Vender mira si quedan folios antes de cobrar: sin esto, el cajero
      // cobraba con boleta y el aviso de que salió sin folio llegaba después.
      expect((await comoUsuarioCon(['ventas'])).status).toBe(200);
    });

    it('y nadie más: ni la clave suelta de los documentos, que no abre ninguna pantalla, ni otra pantalla', async () => {
      expect((await comoUsuarioCon(['fiscal'])).status).toBe(403);
      expect((await comoUsuarioCon(['inventario'])).status).toBe(403);
    });
  });

  describe('encender la emisión', () => {
    it('sin certificado: 422 FISCAL_NO_ESTA_LISTO con lo que falta, y no queda encendida (O5-CA1)', async () => {
      const negocio = await negocioNuevo();
      await negocio.put('/emisor').send(EMISOR);
      const antes = cuerpo<Configuracion>(await negocio.get('/configuracion')).modulosActivos;

      const respuesta = await negocio.put('/configuracion/modulos').send({ claves: [...antes, 'fiscal'] });

      expect(respuesta.status).toBe(422);
      expect(respuesta.body).toMatchObject({ code: 'FISCAL_NO_ESTA_LISTO', faltantes: ['certificado', 'folios'] });
      expect(cuerpo<Configuracion>(await negocio.get('/configuracion')).modulosActivos).not.toContain('fiscal');
    });

    it('por el camino viejo de los flags (PATCH con emiteConSii) tampoco se enciende', async () => {
      const negocio = await negocioNuevo();

      const respuesta = await negocio.patch('/configuracion/modulos').send({ emiteConSii: true });

      expect(respuesta.status).toBe(422);
      expect(respuesta.body).toMatchObject({ faltantes: ['emisor', 'certificado', 'folios'] });
      expect(cuerpo<Configuracion>(await negocio.get('/configuracion')).modulos.emiteConSii).toBe(false);
    });

    it('con todo listo se enciende', async () => {
      const negocio = await negocioNuevo();
      await negocio.put('/emisor').send(EMISOR);
      await negocio.post('/fiscal/certificados/leer').send({ pfxBase64: pfx, password: 'secreto123' });
      await negocio.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 60 });
      const antes = cuerpo<Configuracion>(await negocio.get('/configuracion')).modulosActivos;

      const respuesta = await negocio.put('/configuracion/modulos').send({ claves: [...antes, 'fiscal'] });

      expect(respuesta.status).toBe(200);
      expect(cuerpo<Configuracion>(await negocio.get('/configuracion')).modulosActivos).toContain('fiscal');
    });

    it('DON CLAUDIO: con fiscal ya encendido guarda sus módulos, y sigue vendiendo y emitiendo (O5-RN2, NF-1)', async () => {
      await comoDonClaudio();
      expect(await http.get('/fiscal/preparacion')).toMatchObject({ body: { listoParaEmitir: false } });
      const modulos = cuerpo<Configuracion>(await http.get('/configuracion')).modulosActivos;
      expect(modulos).toContain('fiscal');

      const guardado = await http.put('/configuracion/modulos').send({ claves: [...modulos, 'remitos'] });

      expect(guardado.status).toBe(200);
      expect(cuerpo<Configuracion>(await http.get('/configuracion')).modulosActivos).toEqual(
        expect.arrayContaining(['fiscal', 'remitos']),
      );

      // Y vende y emite como antes.
      expect((await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 100 })).status).toBe(201);
      const clienteId = cuerpo<{ id: string }>(await http.post('/clientes').send({ nombre: 'Cliente de mostrador' })).id;
      const ventaId = cuerpo<{ id: string }>(
        await http.post('/ventas').send({
          tipoDocumento: 'boleta',
          clienteId,
          fecha: '2026-09-15T12:00:00.000Z',
          formaPago: 'contado',
        }),
      ).id;
      await http.post(`/ventas/${ventaId}/lineas`).send({
        linea: { descripcion: 'Pan amasado', cantidad: 1, precioUnitario: 2000, tasaIva: '19' },
      });
      expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
      const dte = await http.get(`/dte/por-origen/${ventaId}`);
      expect(dte.body).toMatchObject({ tipoDte: 39, estado: 'timbrado', folio: expect.any(Number) as number });
    });
  });

  describe('aviso de folios por acabarse (O5-RF3)', () => {
    /** Documentos de boleta timbrados en los últimos días: el ritmo con que se gastan los folios. */
    async function timbradosEnLaUltimaSemana(cantidad: number): Promise<void> {
      await db().query(
        `INSERT INTO documentos_tributarios (id, tenant_id, tipo_dte, documento_origen_id, estado, folio, ambiente, timbrado_en, datos_origen)
         SELECT gen_random_uuid(), $1, 39, gen_random_uuid(), 'aceptado', 5000 + n, 'certificacion',
                now() - (n % 6) * interval '1 day', '{}'::jsonb
           FROM generate_series(1, $2) AS n`,
        [TENANT_ID_PRUEBA, cantidad],
      );
    }

    it('60 folios y 10 al día: sale un aviso a la campana y un correo al dueño; correrlo otra vez no lo repite (O5-CA2)', async () => {
      await comoDonClaudio();
      await http.patch('/configuracion/negocio').send({ email: 'claudio@minimarket.cl' });
      expect((await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 60 })).status).toBe(201);
      await timbradosEnLaUltimaSemana(70);
      const correos = jest.spyOn(app.get(CorreoPort), 'enviar');
      const evaluar = app.get(EvaluarFoliosPorAcabarseUseCase);

      await TenantContext.run(TENANT_ID_PRUEBA, () => evaluar.execute(new Date()));
      await TenantContext.run(TENANT_ID_PRUEBA, () => evaluar.execute(new Date()));

      const avisos = cuerpo<Array<{ tipo: string; titulo: string }>>(
        await http.get('/notificaciones?usuarioId=00000000-0000-4000-8000-0000000000aa'),
      );
      expect(avisos.filter((aviso) => aviso.tipo === 'folios_por_acabarse').map((aviso) => aviso.titulo)).toEqual([
        'Te quedan folios de boleta electrónica para unos 6 días',
      ]);
      expect(correos).toHaveBeenCalledTimes(1);
      expect(correos.mock.calls[0][0]).toMatchObject({ para: 'claudio@minimarket.cl' });
      correos.mockRestore();

      // Lo avisado quedó en su tabla, y el contador de folios del CAF no se tocó.
      const avisados: Array<{ nivel_avisado: number }> = await db().query(
        `SELECT nivel_avisado FROM fiscal_avisos_de_folios WHERE tenant_id = $1`,
        [TENANT_ID_PRUEBA],
      );
      expect(avisados).toEqual([{ nivel_avisado: 7 }]);
      const contadores: Array<{ ultimo_folio_asignado: number | null }> = await db().query(
        `SELECT ultimo_folio_asignado FROM cafs WHERE tenant_id = $1`,
        [TENANT_ID_PRUEBA],
      );
      expect(contadores).toEqual([{ ultimo_folio_asignado: null }]);
    });
  });
});
