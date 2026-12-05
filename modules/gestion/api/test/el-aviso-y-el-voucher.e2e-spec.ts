/**
 * EL AVISO DE CAJA SIN CERRAR Y LA FOTO DEL VOUCHER (#77 de la lista del
 * 29-11), contra Postgres: la consulta del recordatorio trae cuándo se abrió el
 * turno, y la foto de un cierre ya cerrado no se cambia.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppDePruebas, ClienteDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA } from './utils/variables-de-entorno';
import { TurnosSinCerrarPort } from '@modules/tesoreria/application/ports/turnos-sin-cerrar.port';

/** Un JPEG chico: los tres bytes de cabecera y relleno. */
const jpeg = (bytes: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(bytes - 3, 7)]);

describe('El aviso de caja sin cerrar y la foto del voucher — E2E', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  async function turnoAbierto(): Promise<{ caja: string; cierreId: string }> {
    const cuenta = await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja', saldoInicial: 0 });
    expect(cuenta.status).toBe(201);
    const caja = (cuenta.body as { id: string }).id;
    const turno = await http.post('/cierre-caja').send({ cuentaId: caja });
    expect(turno.status).toBe(201);
    return { caja, cierreId: (turno.body as { id: string }).id };
  }

  it('el recordatorio sabe cuándo se abrió cada turno, para avisar una hora después de su cierre', async () => {
    await app.get(DataSource).query(`UPDATE tenancy_sucursales SET hora_de_cierre = '21:00' WHERE id = $1`, [SUCURSAL_ID_PRUEBA]);
    const antes = Date.now();
    const { cierreId } = await turnoAbierto();

    const candidatos = await app.get(TurnosSinCerrarPort).candidatos();

    const delTurno = candidatos.find((c) => c.cierreId === cierreId);
    expect(delTurno).toMatchObject({ horaDeCierre: '21:00' });
    expect(delTurno?.abiertoEl).toBeInstanceOf(Date);
    expect(Math.abs((delTurno?.abiertoEl.getTime() ?? 0) - antes)).toBeLessThan(60_000);
  });

  it('recién cerrado entra la foto del voucher; una segunda ya no la reemplaza', async () => {
    const { cierreId } = await turnoAbierto();
    expect((await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({ contado: 0 })).status).toBe(200);

    const primera = await http.put(`/cierre-caja/${cierreId}/voucher`).attach('foto', jpeg(2048), 'v.jpg');
    expect(primera.status).toBe(200);
    const otra = await http.put(`/cierre-caja/${cierreId}/voucher`).attach('foto', jpeg(1024), 'v2.jpg');
    expect((otra.body as { code: string }).code).toBe('FOTO_DE_VOUCHER_YA_GUARDADA');

    const [{ bytes }]: Array<{ bytes: number }> = await app
      .get(DataSource)
      .query(`SELECT bytes FROM tesoreria_vouchers WHERE cierre_id = $1`, [cierreId]);
    expect(Number(bytes)).toBe(2048);
  });
});
