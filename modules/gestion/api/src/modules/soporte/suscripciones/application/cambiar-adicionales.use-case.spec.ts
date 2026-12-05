import { EscenarioDelCobro, NEGOCIO } from '../infrastructure/en-memoria/escenario-del-cobro';
import { inicioDelDiaChileno } from '@shared/domain/dia-chileno';
import {
  CobroDeAdicionalesRechazadoException,
  PasarelaApagadaException,
  SuscripcionNoVigenteException,
} from '../suscripciones.exceptions';
import { PasarelaApagadaAdapter } from '../infrastructure/apagada/pasarela-apagada.adapter';

/** Solo el reloj: lo demás sigue andando de verdad. */
const soloElReloj = (now: Date) =>
  jest.useFakeTimers({
    now,
    doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'queueMicrotask', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'hrtime', 'performance'],
  });
const NADA = { sucursales: 0, usuarios: 0, packs: 0 };
const UNA_SUCURSAL = { sucursales: 1, usuarios: 0, packs: 0 };

describe('el dueño cambia sus adicionales', () => {
  let e: EscenarioDelCobro;
  const inicio = new Date('2026-11-01T15:00:00Z');
  const dia11 = new Date('2026-11-11T15:00:00Z');

  beforeEach(() => {
    soloElReloj(inicio);
    e = new EscenarioDelCobro();
  });

  afterEach(() => jest.useRealTimers());

  /** La suscripción mensual cobrando, con su primer período del 1 de noviembre al 1 de diciembre. */
  async function pagandoMensual(): Promise<string> {
    await e.pagarConTarjeta();
    const suscripcion = await e.suscripcionDe();
    return suscripcion!.suscripcionExternaId!;
  }

  /** La suscripción anual con el año ya cobrado desde el 1 de diciembre. */
  async function pagandoAnual(): Promise<string> {
    await e.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');
    const suscripcion = await e.suscripcionDe();
    const id = suscripcion!.suscripcionExternaId!;
    e.simulada.cobrarElMesSiguiente(id, 'aprobado', new Date('2026-12-01T15:00:00Z'));
    return id;
  }

  const cantidades = (id: string) =>
    Object.fromEntries(e.simulada.adicionalesDe(id).map((linea) => [linea.tipo, linea.cantidad]));

  describe('sin nada cobrando', () => {
    it('en prueba se guarda sin cobrar y sin llamar a la pasarela', async () => {
      e.adicionales.fijar(NEGOCIO, { enPrueba: true });
      const salida = await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: UNA_SUCURSAL, ahora: dia11 });
      expect(salida).toMatchObject({ adicionales: UNA_SUCURSAL, cobradoAhora: 0, montoMensualDeAdicionales: 19_990 });
      expect(e.adicionales.de(NEGOCIO).vigentes).toEqual(UNA_SUCURSAL);
      expect(e.simulada.cargosCobrados()).toHaveLength(0);
    });

    it('sin prueba y sin suscripción no se puede comprar', async () => {
      await expect(
        e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: UNA_SUCURSAL, ahora: dia11 }),
      ).rejects.toBeInstanceOf(SuscripcionNoVigenteException);
      expect(e.adicionales.de(NEGOCIO).vigentes).toEqual(NADA);
    });
  });

  describe('con plan mensual', () => {
    it('al sumar cobra lo proporcional de lo que queda, deja las cantidades en la suscripción y guarda', async () => {
      const id = await pagandoMensual();
      const salida = await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: UNA_SUCURSAL, ahora: dia11 });

      expect(salida.cobradoAhora).toBe(13_327);
      expect(e.simulada.cargosCobrados()).toEqual([expect.objectContaining({ monto: 13_327, pagado: true })]);
      expect(cantidades(id)).toEqual({ sucursal: 1 });
      expect(e.adicionales.de(NEGOCIO).vigentes).toEqual(UNA_SUCURSAL);
    });

    it('lo cobrado sale en Mis pagos y no se confunde con un pago del plan', async () => {
      await pagandoMensual();
      const pagosDelPlan = e.registro.pagos.length;
      await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: UNA_SUCURSAL, ahora: dia11 });

      expect(e.registro.cargosDeAdicionales).toEqual([
        expect.objectContaining({
          monto: 13_327,
          proveedor: 'simulada',
          periodoDesde: dia11,
          periodoHasta: inicioDelDiaChileno('2026-12-01'),
        }),
      ]);
      expect(e.registro.pagos).toHaveLength(pagosDelPlan);
    });

    it('si no se alcanza a anotar el pago, igual recibe lo que pagó', async () => {
      await pagandoMensual();
      jest.spyOn(e.registro, 'registrarCargoDeAdicionales').mockRejectedValue(new Error('La base no contesta'));
      const salida = await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: UNA_SUCURSAL, ahora: dia11 });
      expect(salida.cobradoAhora).toBe(13_327);
      expect(e.adicionales.de(NEGOCIO).vigentes).toEqual(UNA_SUCURSAL);
    });

    it('si el proporcional no llega al mínimo de la pasarela, no cobra y suma igual', async () => {
      const id = await pagandoMensual();
      const salida = await e.cambiarAdicionales.execute({
        negocioId: NEGOCIO,
        adicionales: { sucursales: 0, usuarios: 1, packs: 0 },
        ahora: new Date('2026-11-30T15:00:00Z'),
      });
      expect(salida.cobradoAhora).toBe(0);
      expect(e.simulada.cargosCobrados()).toHaveLength(0);
      expect(e.registro.cargosDeAdicionales).toHaveLength(0);
      expect(cantidades(id)).toEqual({ usuario: 1 });
    });

    it('si la tarjeta rechaza el cobro, no cambia nada', async () => {
      const id = await pagandoMensual();
      e.simulada.rechazarCargosAlInstante(true);
      await expect(
        e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: UNA_SUCURSAL, ahora: dia11 }),
      ).rejects.toBeInstanceOf(CobroDeAdicionalesRechazadoException);
      expect(e.adicionales.de(NEGOCIO).vigentes).toEqual(NADA);
      expect(cantidades(id)).toEqual({});
    });

    it('al sacar no devuelve nada: baja la suscripción altiro y lo pagado sigue hasta el fin del período', async () => {
      const id = await pagandoMensual();
      await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: { sucursales: 2, usuarios: 0, packs: 0 }, ahora: dia11 });
      const salida = await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: UNA_SUCURSAL, ahora: dia11 });

      const bajanEl = inicioDelDiaChileno('2026-12-01');
      expect(salida).toEqual({
        adicionales: { sucursales: 2, usuarios: 0, packs: 0 },
        adicionalesProximos: UNA_SUCURSAL,
        adicionalesBajanEl: bajanEl.toISOString(),
        montoMensualDeAdicionales: 39_980,
        cobradoAhora: 0,
      });
      expect(e.simulada.cargosCobrados()).toHaveLength(1);
      expect(cantidades(id)).toEqual({ sucursal: 1 });
      const guardado = e.adicionales.de(NEGOCIO);
      expect(guardado).toMatchObject({ vigentes: { sucursales: 2, usuarios: 0, packs: 0 }, proximos: UNA_SUCURSAL, bajanEl });
    });

    it('una compra posterior reemplaza lo programado', async () => {
      const id = await pagandoMensual();
      await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: { sucursales: 2, usuarios: 0, packs: 0 }, ahora: dia11 });
      await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: UNA_SUCURSAL, ahora: dia11 });
      const salida = await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: { sucursales: 2, usuarios: 0, packs: 0 }, ahora: dia11 });

      expect(salida).toMatchObject({ adicionalesProximos: null, adicionalesBajanEl: null, cobradoAhora: 0 });
      expect(cantidades(id)).toEqual({ sucursal: 2 });
      expect(e.adicionales.de(NEGOCIO).proximos).toBeNull();
    });

    it('si sube una cosa y baja otra, manda el monto total', async () => {
      await pagandoMensual();
      await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: UNA_SUCURSAL, ahora: inicio });
      const antes = e.simulada.cargosCobrados().length;

      // Sale la sucursal (19.990) y entran once personas (22.000): sube $2.010.
      const salida = await e.cambiarAdicionales.execute({
        negocioId: NEGOCIO,
        adicionales: { sucursales: 0, usuarios: 11, packs: 0 },
        ahora: dia11,
      });

      expect(salida.cobradoAhora).toBe(1_340);
      expect(salida.adicionalesProximos).toBeNull();
      expect(e.simulada.cargosCobrados()).toHaveLength(antes + 1);
    });
  });

  describe('el que pagó mensual en plena prueba (RN-09b): el primer cobro es el fin de la prueba', () => {
    // 1-12-2026 a las 18:15 en Chile (21:15 UTC), con la prueba hasta el 31-12.
    // El período que se inventaba era del 30-11 al 31-12: 31 días, y se cobraban 30.
    const hoy = new Date('2026-12-01T21:15:00Z');
    const finDeLaPrueba = new Date('2026-12-31T21:15:00Z');

    async function pagandoEnPlenaPrueba(): Promise<string> {
      soloElReloj(hoy);
      e.prueba.fijar(NEGOCIO, finDeLaPrueba);
      e.adicionales.fijar(NEGOCIO, { enPrueba: true });
      await e.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'mensual');
      return (await e.suscripcionDe())!.suscripcionExternaId!;
    }

    it('sumar no cobra los días de prueba: queda en la suscripción y entra en el primer cobro', async () => {
      const id = await pagandoEnPlenaPrueba();

      const salida = await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: UNA_SUCURSAL, ahora: hoy });

      expect(salida).toMatchObject({ adicionales: UNA_SUCURSAL, cobradoAhora: 0, montoMensualDeAdicionales: 19_990 });
      expect(e.simulada.cargosCobrados()).toHaveLength(0);
      expect(e.registro.pagos).toEqual([]);
      expect(cantidades(id)).toEqual({ sucursal: 1 });
      expect(e.adicionales.de(NEGOCIO).vigentes).toEqual(UNA_SUCURSAL);
    });

    it('sacar se aplica altiro: no hay nada pagado que dure hasta el fin del período', async () => {
      const id = await pagandoEnPlenaPrueba();
      await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: UNA_SUCURSAL, ahora: hoy });

      const salida = await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: NADA, ahora: hoy });

      expect(salida).toMatchObject({ adicionales: NADA, adicionalesProximos: null, adicionalesBajanEl: null, cobradoAhora: 0 });
      expect(cantidades(id)).toEqual({});
      expect(e.adicionales.de(NEGOCIO).vigentes).toEqual(NADA);
    });
  });

  describe('con plan anual', () => {
    const dia11Dic = new Date('2026-12-11T15:00:00Z');

    it('no toca la suscripción del año y deja el mes cubierto para que el cron no lo cobre de nuevo', async () => {
      const id = await pagandoAnual();
      const salida = await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: UNA_SUCURSAL, ahora: dia11Dic });

      expect(salida.cobradoAhora).toBe(13_542); // 21 de 31 días
      expect(cantidades(id)).toEqual({});
      expect(e.cobrosDeAdicionales.todas()).toEqual([
        expect.objectContaining({ periodoDesde: '2026-12-01', estado: 'pagada', monto: 13_542 }),
      ]);

      const cron = await e.cobrarAdicionalesDeAnuales.execute({ ahora: dia11Dic });
      expect(cron.cobrados).toBe(0);
      expect(e.simulada.cargosCobrados()).toHaveLength(1);
    });

    it('en el mes gratis se guarda sin cobrar: el primer cobro lo toma el cron', async () => {
      await e.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');
      const salida = await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: UNA_SUCURSAL, ahora: dia11 });
      expect(salida.cobradoAhora).toBe(0);
      expect(e.adicionales.de(NEGOCIO).vigentes).toEqual(UNA_SUCURSAL);
    });

    it('si el cron no alcanzó a cobrar el mes, solo le deja lo que había antes de la compra', async () => {
      await pagandoAnual();
      e.adicionales.fijar(NEGOCIO, { vigentes: UNA_SUCURSAL });
      const dos = { sucursales: 2, usuarios: 0, packs: 0 };
      await e.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: dos, ahora: new Date('2026-12-01T15:00:00Z') });

      expect(e.cobrosDeAdicionales.todas()).toEqual([
        expect.objectContaining({ periodoDesde: '2026-12-01', estado: 'pendiente', monto: 19_990 }),
      ]);
      await e.cobrarAdicionalesDeAnuales.execute({ ahora: new Date('2026-12-01T16:00:00Z') });
      expect(e.simulada.cargosCobrados().map((c) => c.monto).sort()).toEqual([19_990, 19_990]);
    });
  });

  it('con la pasarela apagada lanza el error de siempre', async () => {
    const apagada = new EscenarioDelCobro(new PasarelaApagadaAdapter());
    const conLaSimulada = new EscenarioDelCobro();
    await conLaSimulada.pagarConTarjeta();
    await apagada.suscripciones.guardar((await conLaSimulada.suscripcionDe())!);
    await expect(
      apagada.cambiarAdicionales.execute({ negocioId: NEGOCIO, adicionales: UNA_SUCURSAL, ahora: dia11 }),
    ).rejects.toBeInstanceOf(PasarelaApagadaException);
  });
});
