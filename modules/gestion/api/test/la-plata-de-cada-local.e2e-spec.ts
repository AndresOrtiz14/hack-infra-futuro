/**
 * LA PLATA DE CADA LOCAL (revisión del 24-10-2026).
 *
 * Lo que mueve plata tiene que moverla en la caja del local al que pertenece:
 * la del encargo, la del cobro con tarjeta que cae en una cuenta compartida, y
 * la del turno que se reabre después de que otra caja ya cerró.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  CLAVE_DE_ADMIN_E2E,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  firmarTokenDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { ventaParaCobrar } from './utils/venta-para-cobrar';

type Cuerpo = Record<string, unknown>;

describe('La plata de cada local', () => {
  let app: INestApplication;
  let base: DataSource;

  beforeAll(async () => {
    const entorno = await crearAppDePruebas();
    app = entorno.app;
    base = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(base);
    await conClaveDeAdminE2E(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const servidor = () => app.getHttpServer() as Parameters<typeof request>[0];
  /** Un administrador parado en `local` (o en "Todos los locales" con `consolidado`). */
  const en = (local: string, token = firmarTokenDePruebas(TENANT_ID_PRUEBA)) => {
    const armar = (r: request.Test) =>
      r.set('X-Tenant', TENANT_ID_PRUEBA).set('Authorization', `Bearer ${token}`).set('X-Sucursal', local);
    return {
      get: (url: string) => armar(request(servidor()).get(url)),
      post: (url: string) => armar(request(servidor()).post(url)),
      patch: (url: string) => armar(request(servidor()).patch(url)),
      put: (url: string) => armar(request(servidor()).put(url)),
    };
  };
  const centro = SUCURSAL_ID_PRUEBA;

  async function otroLocal(id: string, nombre = 'Norte'): Promise<string> {
    await base.query(
      `INSERT INTO tenancy_sucursales (id, tenant_id, nombre, es_casa_matriz, activa) VALUES ($1, $2, $3, false, true)`,
      [id, TENANT_ID_PRUEBA, nombre],
    );
    return id;
  }

  async function cuenta(local: string, nombre: string, tipo = 'caja'): Promise<string> {
    const r = await en(local).post('/cuentas').send({ nombre, tipo, saldoInicial: 0 });
    expect(r.status).toBe(201);
    return (r.body as { id: string }).id;
  }

  async function destinos(local: string, porMedio: Record<string, string>): Promise<void> {
    const r = await en(local)
      .put('/cuentas/destino-por-medio')
      .send({ destinos: Object.entries(porMedio).map(([medio, cuentaId]) => ({ medio, cuentaId })) });
    expect(r.status).toBe(200);
  }

  const saldo = async (id: string): Promise<number> =>
    Number((await base.query(`SELECT saldo_actual FROM tesoreria_cajas WHERE id = $1`, [id]))[0].saldo_actual);

  async function cobroCon(local: string, medio: string, monto: number): Promise<void> {
    const cliente = await en(local).post('/clientes').send({ nombre: `Cliente ${Math.random()}` });
    const clienteId = (cliente.body as { id: string }).id;
    const r = await en(local)
      .post('/cobros')
      .send({
        clienteId,
        fecha: new Date().toISOString(),
        medioPago: medio,
        imputaciones: [{ ventaId: await ventaParaCobrar(base, clienteId), monto, saldoPendiente: monto }],
      });
    expect(r.status).toBe(201);
  }

  async function abrir(local: string, cuentaId: string): Promise<string> {
    await new Promise((r) => setTimeout(r, 30));
    const r = await en(local).post('/cierre-caja').send({ cuentaId, contado: 0 });
    expect(r.status).toBe(201);
    return (r.body as { id: string }).id;
  }

  async function cerrar(local: string, cierreId: string): Promise<void> {
    const r = await en(local).patch(`/cierre-caja/${cierreId}/cerrar`).send({ contado: 0 });
    expect(r.status).toBe(200);
    await new Promise((r) => setTimeout(r, 30));
  }

  const esperadoCon = (arqueo: request.Response, medio: string): number =>
    ((arqueo.body as { porMedio: Array<{ medio: string; esperado: number }> }).porMedio.find((m) => m.medio === medio)
      ?.esperado ?? 0);

  async function encargoEn(local: string, abono = 10000, medioPago = 'efectivo'): Promise<string> {
    const cliente = await en(local).post('/clientes').send({ nombre: 'Doña Rosa' });
    const r = await en(local)
      .post('/encargos')
      .send({
        clienteId: (cliente.body as { id: string }).id,
        fechaRetiro: '2026-11-15',
        items: [{ descripcion: 'Torta', cantidad: 1, precioUnitario: 35000 }],
        senia: abono,
        medioPago,
      });
    expect(r.status).toBe(201);
    return (r.body as { id: string }).id;
  }
  const estadoDe = async (id: string): Promise<string> =>
    ((await base.query(`SELECT estado FROM ventas_encargos WHERE id = $1`, [id])) as Array<{ estado: string }>)[0].estado;

  /**
   * El abono del encargo entró a la caja de su local: de ahí sale si se
   * devuelve, y en la misma pasada que se anula.
   */
  describe('anular un encargo devolviendo el abono', () => {
    it('desde "Todos los locales" sale de la caja del local del encargo', async () => {
      const caja = await cuenta(centro, 'Caja centro');
      await destinos(centro, { efectivo: caja });
      const id = await encargoEn(centro);
      expect(await saldo(caja)).toBe(10000);

      const r = await en('consolidado').patch(`/encargos/${id}/anular`).send({ devolverAbono: true });

      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ senia: 10000, abonoDevuelto: true, devuelto: 10000 });
      expect(await estadoDe(id)).toBe('anulado');
      expect(await saldo(caja)).toBe(0);
    });

    it('parado en otro local no se anula, y no sale plata de ninguna caja', async () => {
      const norte = await otroLocal('00000000-0000-4000-8000-00000000e0e0');
      const cajaCentro = await cuenta(centro, 'Caja centro');
      await destinos(centro, { efectivo: cajaCentro });
      const cajaNorte = await cuenta(norte, 'Caja norte');
      await destinos(norte, { efectivo: cajaNorte });
      const id = await encargoEn(norte);
      await base.query(`UPDATE tesoreria_cajas SET saldo_actual = 50000 WHERE id = $1`, [cajaCentro]);

      const parado = await en(centro).patch(`/encargos/${id}/anular`).send({ devolverAbono: true });
      expect(parado.status).toBe(409);
      expect((parado.body as Cuerpo).code).toBe('ENCARGO_DE_OTRO_LOCAL');
      expect(await estadoDe(id)).toBe('pendiente');
      expect(await saldo(cajaCentro)).toBe(50000);
      expect(await saldo(cajaNorte)).toBe(10000);

      const desdeSuLocal = await en(norte).patch(`/encargos/${id}/anular`).send({ devolverAbono: true });
      expect(desdeSuLocal.status).toBe(200);
      expect(await saldo(cajaNorte)).toBe(0);
      expect(await saldo(cajaCentro)).toBe(50000);
    });

    it('si la plata no puede salir, el encargo sigue abierto y en la lista', async () => {
      const caja = await cuenta(centro, 'Caja centro');
      await destinos(centro, { efectivo: caja });
      const id = await encargoEn(centro);
      // Un encargo de antes del 23-10, que no sabe con qué se pagó, devuelto
      // por transferencia, que no tiene cuenta configurada.
      await base.query(`UPDATE ventas_encargos SET abono_por_medio = '{}'::jsonb WHERE id = $1`, [id]);

      const r = await en(centro).patch(`/encargos/${id}/anular`).send({ devolverAbono: true, medioPago: 'transferencia' });

      expect(r.status).toBe(422);
      expect(await estadoDe(id)).toBe('pendiente');
      const lista = (await en(centro).get('/encargos')).body as Array<{ id: string }>;
      expect(lista.map((e) => e.id)).toContain(id);
      expect(await saldo(caja)).toBe(10000);
    });
  });

  /**
   * Un abono que llega mientras se entrega, se marca listo o se anula espera
   * su turno: no se pisa con el guardado del otro.
   */
  describe('el abono que llega al mismo tiempo', () => {
    it('entregar y abonar a la vez: la caja recibe lo que vale la torta, ni un peso más', async () => {
      const caja = await cuenta(centro, 'Caja centro');
      await destinos(centro, { efectivo: caja });
      const ids: string[] = [];
      for (let i = 0; i < 5; i++) ids.push(await encargoEn(centro));

      const resultados = await Promise.all(
        ids.map((id, i) =>
          Promise.all([
            en(centro).patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta', medioPago: 'efectivo' }),
            en(centro).patch(`/encargos/${id}/abonar`).send({ monto: 5000, medioPago: 'efectivo', claveIdempotencia: `a-${i}` }),
          ]),
        ),
      );

      for (const [retiro] of resultados) expect(retiro.status).toBe(200);
      // Cada torta vale $35.000: entre abono, otro abono y el saldo, eso entra.
      expect(await saldo(caja)).toBe(5 * 35000);
      for (const [i, id] of ids.entries()) {
        const [fila] = (await base.query(`SELECT estado, senia FROM ventas_encargos WHERE id = $1`, [id])) as Array<{
          estado: string;
          senia: number;
        }>;
        expect(fila.estado).toBe('retirado');
        expect(Number(fila.senia)).toBe(resultados[i][1].status === 200 ? 15000 : 10000);
      }
    });

    it('marcar listo y abonar a la vez: el abono queda sumado', async () => {
      const caja = await cuenta(centro, 'Caja centro');
      await destinos(centro, { efectivo: caja });
      const ids: string[] = [];
      for (let i = 0; i < 5; i++) ids.push(await encargoEn(centro));

      await Promise.all(
        ids.map((id, i) =>
          Promise.all([
            en(centro).patch(`/encargos/${id}/listo`),
            en(centro).patch(`/encargos/${id}/abonar`).send({ monto: 5000, medioPago: 'efectivo', claveIdempotencia: `l-${i}` }),
          ]),
        ),
      );

      const filas = (await base.query(`SELECT estado, senia FROM ventas_encargos WHERE id = ANY($1::uuid[])`, [ids])) as Array<{
        estado: string;
        senia: number;
      }>;
      expect(filas.map((f) => [f.estado, Number(f.senia)])).toEqual(ids.map(() => ['listo', 15000]));
      expect(await saldo(caja)).toBe(5 * 15000);
    });
  });

  /**
   * La máquina por cobrar es una cuenta del negocio: los dos locales la usan.
   * El débito del Norte es del arqueo del Norte, no del Centro.
   */
  describe('la tarjeta que entra a la máquina del negocio', () => {
    it('el arqueo del Centro no espera el débito que se cobró en el Norte', async () => {
      const norte = await otroLocal('00000000-0000-4000-8000-00000000e0e1');
      const cajaCentro = await cuenta(centro, 'Caja centro');
      const maquina = await cuenta(centro, 'Máquina por cobrar', 'billetera_digital');
      const [fila] = await base.query(`SELECT sucursal_id FROM tesoreria_cajas WHERE id = $1`, [maquina]);
      expect(fila.sucursal_id).toBeNull();
      await destinos(centro, { efectivo: cajaCentro, debito: maquina });
      const cajaNorte = await cuenta(norte, 'Caja norte');
      await destinos(norte, { efectivo: cajaNorte, debito: maquina });

      const turnoCentro = await abrir(centro, cajaCentro);
      const turnoNorte = await abrir(norte, cajaNorte);
      await cobroCon(norte, 'debito', 25000);
      await cobroCon(centro, 'debito', 4000);

      expect(esperadoCon(await en(centro).get(`/cierre-caja/${turnoCentro}/arqueo`), 'debito')).toBe(4000);
      expect(esperadoCon(await en(norte).get(`/cierre-caja/${turnoNorte}/arqueo`), 'debito')).toBe(25000);

      // Y el detalle del cierre, que pone los cobros al lado del voucher.
      await cerrar(centro, turnoCentro);
      const detalle = await en(centro).get(`/cierre-caja/${turnoCentro}`);
      expect(detalle.status).toBe(200);
      const cobros = (detalle.body as { cobrosDeTarjeta: Array<{ monto: number }> }).cobrosDeTarjeta;
      expect(cobros.map((c) => c.monto)).toEqual([4000]);
    });
  });

  /**
   * Se reabre la caja A del lunes cuando la B ya cerró el martes. El turno
   * reabierto es el del lunes: la tarjeta y las ventas del martes son de B.
   */
  describe('reabrir el último cierre de una caja', () => {
    it('el turno reabierto no cuenta la tarjeta que entró después de su cierre original', async () => {
      const cajaA = await cuenta(centro, 'Caja A');
      const cajaB = await cuenta(centro, 'Caja B');
      const maquina = await cuenta(centro, 'Máquina por cobrar', 'billetera_digital');
      await destinos(centro, { efectivo: cajaA, debito: maquina });

      const lunes = await abrir(centro, cajaA);
      await cobroCon(centro, 'debito', 3000);
      await cerrar(centro, lunes);

      await destinos(centro, { efectivo: cajaB, debito: maquina });
      const martes = await abrir(centro, cajaB);
      await cobroCon(centro, 'debito', 25000);
      await cerrar(centro, martes);

      const reabierto = await en(centro)
        .post(`/cierre-caja/${lunes}/reabrir`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, motivo: 'faltó anotar un retiro' });
      expect(reabierto.status).toBe(201);
      const nuevo = (reabierto.body as { nuevoCierreId: string }).nuevoCierreId;

      expect(esperadoCon(await en(centro).get(`/cierre-caja/${nuevo}/arqueo`), 'debito')).toBe(3000);

      // Y al volver a cerrarlo, el cuadre congelado y el detalle dicen lo mismo.
      await cerrar(centro, nuevo);
      const detalle = await en(centro).get(`/cierre-caja/${nuevo}`);
      const cuerpo = detalle.body as {
        cierre: { lineas: Array<{ medio: string; esperado: number }> };
        cobrosDeTarjeta: Array<{ monto: number }>;
      };
      expect(cuerpo.cierre.lineas.find((l) => l.medio === 'tarjeta')?.esperado).toBe(3000);
      expect(cuerpo.cobrosDeTarjeta.map((c) => c.monto)).toEqual([3000]);
    });
  });

  /**
   * El cajero cuenta a ciegas: lo que debería haber no le llega ni por la
   * pantalla ni por la API.
   */
  describe('lo que el cajero cuenta a ciegas', () => {
    it('lo vendido con tarjeta, día por día o del período, es solo del administrador', async () => {
      const cajero = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['tesoreria', 'ventas'] });
      expect((await en(centro, cajero).get('/cuentas/tarjeta-por-dia')).status).toBe(403);
      const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
      expect((await en(centro, cajero).get(`/cuentas/conciliacion-tarjeta?desde=${hoy}&hasta=${hoy}`)).status).toBe(403);
      expect((await en(centro).get('/cuentas/tarjeta-por-dia')).status).toBe(200);
    });

    it('cómo viene cuadrando cada persona se ve por local', async () => {
      const norte = await otroLocal('00000000-0000-4000-8000-00000000e0e2');
      const cajaNorte = await cuenta(norte, 'Caja norte');
      const turno = await abrir(norte, cajaNorte);
      const cerrado = await en(norte).patch(`/cierre-caja/${turno}/cerrar`).send({ contado: 500 });
      expect(cerrado.status).toBe(200);

      const desdeElCentro = await en(centro).get('/cierre-caja/descuadre-por-persona');
      expect(desdeElCentro.status).toBe(200);
      expect(desdeElCentro.body).toEqual([]);
      expect(((await en(norte).get('/cierre-caja/descuadre-por-persona')).body as unknown[]).length).toBe(1);
      expect(((await en('consolidado').get('/cierre-caja/descuadre-por-persona')).body as unknown[]).length).toBe(1);
    });
  });

  /** Auditoría del 12-11: el turno es de una caja, y de su local. */
  describe('el turno es de una caja y de su local', () => {
    // S17: la cajera abrió turno en la máquina de tarjetas contando $0, la
    // cuenta pasó de $100.000 a $0 y la caja real dio "ya hay un turno abierto".
    it('no se abre turno en una cuenta que no es caja, y su saldo no se toca', async () => {
      const caja = await cuenta(centro, 'Caja centro');
      const r = await en(centro).post('/cuentas').send({ nombre: 'Máquina por cobrar', tipo: 'billetera_digital', saldoInicial: 100000 });
      const maquina = (r.body as { id: string }).id;

      const enLaMaquina = await en(centro).post('/cierre-caja').send({ cuentaId: maquina, contado: 0 });
      expect(enLaMaquina.status).toBe(409);
      expect((enLaMaquina.body as Cuerpo).code).toBe('TURNO_FUERA_DE_UNA_CAJA');
      expect(await saldo(maquina)).toBe(100000);
      // Y la caja de verdad se sigue abriendo.
      await abrir(centro, caja);
    });

    it('el turno de un local no se cierra desde otro', async () => {
      const norte = await otroLocal('00000000-0000-4000-8000-00000000e0e3');
      const turno = await abrir(norte, await cuenta(norte, 'Caja norte'));

      const desdeElCentro = await en(centro).patch(`/cierre-caja/${turno}/cerrar`).send({ contado: 0 });
      expect(desdeElCentro.status).toBe(404);
      const [fila] = await base.query<Array<{ estado: string }>>(`SELECT estado FROM tesoreria_cierres_caja WHERE id = $1`, [turno]);
      expect(fila.estado).toBe('abierto');
      // Desde su local, sí.
      await cerrar(norte, turno);
    });
  });

  /** Cerrado el local, nadie abre turno ahí: la plata de su caja deja de verse. */
  describe('cerrar un local con plata en su caja', () => {
    it('pregunta antes y dice cómo sacarla; confirmado, se cierra', async () => {
      const norte = await otroLocal('00000000-0000-4000-8000-00000000e0e3');
      const caja = await cuenta(norte, 'Caja norte');
      await base.query(`UPDATE tesoreria_cajas SET saldo_actual = 45000 WHERE id = $1`, [caja]);

      const sinConfirmar = await en(centro).patch(`/sucursales/${norte}/cerrar`).send({});
      expect(sinConfirmar.status).toBe(409);
      expect((sinConfirmar.body as Cuerpo).code).toBe('SUCURSAL_CON_PLATA_EN_CAJA');
      expect((sinConfirmar.body as Cuerpo).message).toContain('$45.000');

      expect((await en(centro).patch(`/sucursales/${norte}/cerrar`).send({ aunConPlata: true })).status).toBe(200);
    });
  });

  /** Devolver el abono saca plata: con la clave de un administrador, y una sola vez. */
  describe('devolver el abono de un encargo', () => {
    it('el cajero lo devuelve con la clave de un administrador, y no se anula dos veces', async () => {
      const caja = await cuenta(centro, 'Caja centro');
      await destinos(centro, { efectivo: caja });
      const id = await encargoEn(centro);
      const cajero = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['encargos', 'ventas', 'tesoreria'] });

      const sinClave = await en(centro, cajero).patch(`/encargos/${id}/anular`).send({ devolverAbono: true });
      expect((sinClave.body as Cuerpo).code).toBe('CLAVE_INCORRECTA');
      expect(await estadoDe(id)).toBe('pendiente');
      expect(await saldo(caja)).toBe(10000);

      const conClave = await en(centro, cajero)
        .patch(`/encargos/${id}/anular`)
        .send({ devolverAbono: true, clave: CLAVE_DE_ADMIN_E2E });
      expect(conClave.status).toBe(200);
      expect(await saldo(caja)).toBe(0);

      const otraVez = await en(centro).patch(`/encargos/${id}/anular`).send({ devolverAbono: false });
      expect(otraVez.status).toBe(409);
      expect((otraVez.body as Cuerpo).code).toBe('ENCARGO_YA_ANULADO');
      // El reintento de lo mismo contesta igual, sin sacar otra vez.
      expect((await en(centro).patch(`/encargos/${id}/anular`).send({ devolverAbono: true })).status).toBe(200);
      expect(await saldo(caja)).toBe(0);
    });
  });

  /** El abono con débito pasó por la máquina el día que se dejó, no el día del retiro. */
  describe('el abono con débito en la conciliación de tarjetas', () => {
    it('cuenta como vendido con tarjeta el día del abono, y el retiro solo suma el saldo', async () => {
      const caja = await cuenta(centro, 'Caja centro');
      const maquina = await cuenta(centro, 'Máquina por cobrar', 'billetera_digital');
      await destinos(centro, { efectivo: caja, debito: maquina });
      const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
      const vendido = async () =>
        ((await en(centro).get(`/cuentas/conciliacion-tarjeta?desde=${hoy}&hasta=${hoy}`)).body as { vendido: { debito: number } })
          .vendido.debito;

      const id = await encargoEn(centro, 10000, 'debito');
      expect(await vendido()).toBe(10000);

      const retiro = await en(centro).patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta', medioPago: 'efectivo' });
      expect(retiro.status).toBe(200);
      expect(await vendido()).toBe(10000);
      expect(await saldo(caja)).toBe(25000);
    });
  });
});
