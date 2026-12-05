import { inicioDelDiaChileno } from '@shared/domain/dia-chileno';
import { CobroDelPlanRechazado } from '../domain/events/cobro-del-plan-rechazado.event';
import { EscenarioDelCobro, NEGOCIO } from '../infrastructure/en-memoria/escenario-del-cobro';
import { PasarelaNoRespondeException } from '../suscripciones.exceptions';

/** Solo el reloj: lo demás sigue andando de verdad. */
const soloElReloj = (now: Date) =>
  jest.useFakeTimers({
    now,
    doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'queueMicrotask', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'hrtime', 'performance'],
  });
const UNA_SUCURSAL = { sucursales: 1, usuarios: 0, packs: 0 };
const dia = (n: number, mes = 12) => new Date(`2026-${mes}-${String(n).padStart(2, '0')}T15:00:00Z`);

describe('el cobro mensual de los adicionales de los anuales', () => {
  let e: EscenarioDelCobro;

  beforeEach(() => {
    soloElReloj(new Date('2026-11-01T15:00:00Z'));
    e = new EscenarioDelCobro();
  });

  afterEach(() => jest.useRealTimers());

  /** El año cobrado el 1 de diciembre, con una sucursal adicional. */
  async function anualConAdicionales(): Promise<void> {
    await e.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');
    e.simulada.cobrarElMesSiguiente((await e.suscripcionDe())!.suscripcionExternaId!, 'aprobado', dia(1));
    e.adicionales.fijar(NEGOCIO, { vigentes: UNA_SUCURSAL });
  }

  const cron = (ahora: Date) => e.cobrarAdicionalesDeAnuales.execute({ ahora });

  it('cobra el mes entero cuando llega, y el resto del mes no cobra de nuevo', async () => {
    await anualConAdicionales();
    expect((await cron(dia(1))).cobrados).toBe(1);
    expect(e.simulada.cargosCobrados()).toEqual([expect.objectContaining({ monto: 19_990 })]);

    await cron(dia(1));
    await cron(dia(20));
    expect(e.simulada.cargosCobrados()).toHaveLength(1);
    expect(e.cobrosDeAdicionales.todas()).toEqual([expect.objectContaining({ estado: 'pagada', intentos: 1 })]);
  });

  it('cada cobro sale una sola vez en Mis pagos, con su mes', async () => {
    await anualConAdicionales();
    await cron(dia(1));
    await cron(dia(2));
    expect(e.registro.cargosDeAdicionales).toEqual([
      expect.objectContaining({
        monto: 19_990,
        periodoDesde: inicioDelDiaChileno('2026-12-01'),
        periodoHasta: inicioDelDiaChileno('2027-01-01'),
      }),
    ]);
  });

  it('si el cobro salió y Mis pagos no lo pudo anotar, al otro día queda anotado sin cobrar de nuevo', async () => {
    await anualConAdicionales();
    jest.spyOn(e.registro, 'registrarCargoDeAdicionales').mockRejectedValueOnce(new Error('La base no contesta'));

    expect((await cron(dia(1))).conError).toBe(1);
    expect(e.cobrosDeAdicionales.todas()).toEqual([expect.objectContaining({ estado: 'pendiente', intentos: 0 })]);

    expect((await cron(dia(2))).cobrados).toBe(1);
    expect(e.simulada.cargosCobrados()).toHaveLength(1);
    expect(e.registro.cargosDeAdicionales).toHaveLength(1);
  });

  describe('un anual cancelado', () => {
    const enUnAnio = new Date('2027-12-05T15:00:00Z');

    it('sigue pagando cada mes mientras dure lo pagado del año', async () => {
      await anualConAdicionales();
      await e.cancelar.execute({ negocioId: NEGOCIO });

      await cron(dia(1));
      await cron(new Date('2027-06-02T15:00:00Z'));

      expect(e.simulada.cargosCobrados()).toHaveLength(2);
    });

    it('terminado lo pagado deja de cobrar y los adicionales bajan a cero', async () => {
      await anualConAdicionales();
      await e.cancelar.execute({ negocioId: NEGOCIO });

      await cron(enUnAnio);

      expect(e.simulada.cargosCobrados()).toHaveLength(0);
      expect(e.adicionales.de(NEGOCIO).vigentes).toEqual({ sucursales: 0, usuarios: 0, packs: 0 });
    });

    it('si la tarjeta falla, rigen los tres intentos', async () => {
      await anualConAdicionales();
      await e.cancelar.execute({ negocioId: NEGOCIO });
      e.simulada.rechazarCargosAlInstante(true);

      await cron(dia(1));
      await cron(dia(2));
      expect(e.adicionales.de(NEGOCIO).vigentes).toEqual(UNA_SUCURSAL);
      await cron(dia(3));
      expect(e.adicionales.de(NEGOCIO).vigentes).toEqual({ sucursales: 0, usuarios: 0, packs: 0 });
    });

    it('si canceló en el mes gratis y sigue probando, no le toca los adicionales', async () => {
      await e.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');
      e.adicionales.fijar(NEGOCIO, { vigentes: UNA_SUCURSAL, enPrueba: true });
      await e.cancelar.execute({ negocioId: NEGOCIO });

      await cron(new Date('2026-11-15T15:00:00Z'));

      expect(e.adicionales.de(NEGOCIO).vigentes).toEqual(UNA_SUCURSAL);
    });
  });

  it('si se cobró y no se alcanzó a anotar, reintenta con la misma referencia y no cobra dos veces', async () => {
    await anualConAdicionales();
    const real = e.cobrosDeAdicionales.guardar.bind(e.cobrosDeAdicionales);
    let llamadas = 0;
    jest.spyOn(e.cobrosDeAdicionales, 'guardar').mockImplementation((cobro) => {
      llamadas += 1;
      return llamadas === 2 ? Promise.reject(new Error('La base no contesta')) : real(cobro);
    });

    expect((await cron(dia(1))).conError).toBe(1);
    expect((await cron(dia(2))).cobrados).toBe(1);

    expect(e.simulada.cargosCobrados()).toHaveLength(1);
    expect(e.cobrosDeAdicionales.todas()).toEqual([expect.objectContaining({ estado: 'pagada' })]);
  });

  it('al mes siguiente es otro cobro, con otra referencia', async () => {
    await anualConAdicionales();
    await cron(dia(1));
    await cron(new Date('2027-01-01T15:00:00Z'));
    const cargos = e.simulada.cargosCobrados();
    expect(cargos).toHaveLength(2);
    expect(new Set(cargos.map((c) => c.referencia)).size).toBe(2);
  });

  it('en el mes gratis no cobra: parte con el primer cobro del plan', async () => {
    await e.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');
    e.adicionales.fijar(NEGOCIO, { vigentes: UNA_SUCURSAL });
    await cron(new Date('2026-11-15T15:00:00Z'));
    expect(e.simulada.cargosCobrados()).toHaveLength(0);
  });

  it('el plan mensual no se cobra acá: sus adicionales van en la suscripción', async () => {
    await e.pagarConTarjeta();
    e.adicionales.fijar(NEGOCIO, { vigentes: UNA_SUCURSAL });
    expect((await cron(dia(20, 11))).intentados).toBe(0);
  });

  it('sin adicionales no pregunta nada ni escribe nada', async () => {
    await anualConAdicionales();
    e.adicionales.fijar(NEGOCIO, { vigentes: { sucursales: 0, usuarios: 0, packs: 0 } });
    await cron(dia(1));
    expect(e.cobrosDeAdicionales.todas()).toHaveLength(0);
  });

  it('cuando llega la baja programada, se cobra lo que queda', async () => {
    await anualConAdicionales();
    e.adicionales.fijar(NEGOCIO, {
      vigentes: { sucursales: 1, usuarios: 2, packs: 0 },
      proximos: { sucursales: 0, usuarios: 2, packs: 0 },
      bajanEl: new Date('2026-12-02T00:00:00Z'),
    });
    await cron(new Date('2026-12-05T15:00:00Z'));
    expect(e.simulada.cargosCobrados()).toEqual([expect.objectContaining({ monto: 4_000 })]);
  });

  it('reintenta una vez al día, y al tercer rechazo deja los adicionales en cero y avisa una vez', async () => {
    await anualConAdicionales();
    e.simulada.rechazarCargosAlInstante(true);
    const cargos = jest.spyOn(e.simulada, 'cobrarAlInstante');

    await cron(dia(1));
    await cron(dia(1)); // la misma pasada del día no cuenta como otro intento
    expect(cargos).toHaveBeenCalledTimes(1);
    expect(e.adicionales.de(NEGOCIO).vigentes).toEqual(UNA_SUCURSAL);

    await cron(dia(2));
    expect(e.adicionales.de(NEGOCIO).vigentes).toEqual(UNA_SUCURSAL);

    const salida = await cron(dia(3));
    expect(salida.rechazados).toBe(1);
    expect(cargos).toHaveBeenCalledTimes(3);
    expect(e.cobrosDeAdicionales.todas()).toEqual([expect.objectContaining({ estado: 'rechazada', intentos: 3 })]);
    expect(e.adicionales.de(NEGOCIO).vigentes).toEqual({ sucursales: 0, usuarios: 0, packs: 0 });

    const avisos = e.eventos.publicados.filter((evento) => evento instanceof CobroDelPlanRechazado);
    expect(avisos).toEqual([expect.objectContaining({ concepto: 'adicionales', monto: 19_990 })]);

    await cron(dia(4));
    expect(cargos).toHaveBeenCalledTimes(3);
  });

  it('si la pasarela no responde no cuenta como intento', async () => {
    await anualConAdicionales();
    const falla = jest
      .spyOn(e.simulada, 'cobrarAlInstante')
      .mockRejectedValueOnce(new PasarelaNoRespondeException('caída'));

    expect((await cron(dia(1))).conError).toBe(1);
    expect(e.cobrosDeAdicionales.todas()).toEqual([expect.objectContaining({ estado: 'pendiente', intentos: 0 })]);
    falla.mockRestore();

    expect((await cron(dia(2))).cobrados).toBe(1);
  });
});
