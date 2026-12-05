import { EscenarioDelCobro, NEGOCIO } from '../infrastructure/en-memoria/escenario-del-cobro';
import { PasarelaNoRespondeException } from '../suscripciones.exceptions';
import { inicioAlTerminarLaPrueba } from './completar-inscripcion';

const MS_POR_DIA = 24 * 60 * 60 * 1000;
const enDias = (dias: number) => new Date(Date.now() + dias * MS_POR_DIA);

/**
 * PAGAR EL PLAN POR AÑO (11-10-2026): diez meses por doce, y la primera vez un
 * mes gratis antes del primer cobro.
 */
describe('pagar el plan por año', () => {
  describe('el que paga mensual en plena prueba (28-11-2026)', () => {
    it('no pierde los días que le quedaban: hoy no se cobra nada y el primer mes parte cuando termina la prueba', async () => {
      const escenario = new EscenarioDelCobro();
      const finDeLaPrueba = enDias(25);
      escenario.prueba.fijar(NEGOCIO, finDeLaPrueba);
      const crear = jest.spyOn(escenario.simulada, 'crearSuscripcion');

      const { resultado } = await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'mensual');

      expect(resultado).toBe('ok');
      expect(crear).toHaveBeenCalledWith(expect.objectContaining({ periodicidad: 'mensual', monto: 39_990, inicio: finDeLaPrueba }));
      expect(escenario.registro.pagos).toEqual([]);
      const suscripcion = await escenario.suscripcionDe();
      expect(suscripcion?.estado.codigo).toBe('activa');
      expect(suscripcion?.mesGratisHasta).toBeNull();
      expect(suscripcion?.proximoCobro?.toISOString()).toBe(finDeLaPrueba.toISOString());
      // Sin mes gratis: la prueba sigue hasta donde iba, ni un día más.
      expect(escenario.prueba.pedidos).toEqual([]);
    });

    it('el día que termina la prueba se cobra el mes, y lo pagado corre desde ahí', async () => {
      const escenario = new EscenarioDelCobro();
      const finDeLaPrueba = enDias(25);
      escenario.prueba.fijar(NEGOCIO, finDeLaPrueba);
      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'mensual');
      const suscripcion = await escenario.suscripcionDe();

      escenario.simulada.cobrarElMesSiguiente(suscripcion?.suscripcionExternaId as string, 'aprobado', finDeLaPrueba);
      await escenario.sincronizar.execute();

      expect(escenario.registro.pagos).toHaveLength(1);
      expect(escenario.registro.pagos[0]).toMatchObject({ monto: 39_990, periodicidad: 'mensual' });
      expect(escenario.registro.pagos[0].periodoDesde.toISOString()).toBe(finDeLaPrueba.toISOString());
    });

    it('con la prueba ya vencida, se cobra el mes al suscribir, como siempre', async () => {
      const escenario = new EscenarioDelCobro();
      escenario.prueba.fijar(NEGOCIO, enDias(-2));

      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'mensual');

      expect(escenario.registro.pagos).toHaveLength(1);
    });
  });

  describe('la primera vez, con un mes gratis', () => {
    it('no cobra nada al suscribir: el primer cobro es 30 días después de que termina la prueba', async () => {
      const escenario = new EscenarioDelCobro();
      const finDeLaPrueba = enDias(10);
      escenario.prueba.fijar(NEGOCIO, finDeLaPrueba);
      const crear = jest.spyOn(escenario.simulada, 'crearSuscripcion');

      const { resultado } = await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');

      const primerCobro = new Date(finDeLaPrueba.getTime() + 30 * MS_POR_DIA);
      expect(resultado).toBe('ok');
      expect(crear).toHaveBeenCalledWith(
        expect.objectContaining({ plan: 'inicio', periodicidad: 'anual', monto: 399_900, inicio: primerCobro }),
      );
      expect(escenario.registro.pagos).toEqual([]);
      const suscripcion = await escenario.suscripcionDe();
      expect(suscripcion?.estado.codigo).toBe('activa');
      expect(suscripcion?.periodicidad).toBe('anual');
      expect(suscripcion?.mesGratisHasta?.toISOString()).toBe(primerCobro.toISOString());
      expect(suscripcion?.proximoCobro?.toISOString()).toBe(primerCobro.toISOString());
    });

    it('hasta el primer cobro el negocio sigue en prueba y vendiendo', async () => {
      const escenario = new EscenarioDelCobro();
      escenario.prueba.fijar(NEGOCIO, enDias(10));

      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');

      const primerCobro = (await escenario.suscripcionDe())?.mesGratisHasta;
      expect(escenario.prueba.hastaDe(NEGOCIO)?.toISOString()).toBe(primerCobro?.toISOString());
    });

    it('con la prueba ya vencida, el mes gratis cuenta desde hoy', async () => {
      const escenario = new EscenarioDelCobro();
      escenario.prueba.fijar(NEGOCIO, enDias(-3));
      const antes = Date.now();

      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');

      const hasta = (await escenario.suscripcionDe())?.mesGratisHasta?.getTime() ?? 0;
      expect(hasta).toBeGreaterThanOrEqual(antes + 30 * MS_POR_DIA);
      expect(hasta).toBeLessThanOrEqual(Date.now() + 30 * MS_POR_DIA);
    });

    it('el día del primer cobro se cobra el año entero, y lo pagado corre doce meses', async () => {
      const escenario = new EscenarioDelCobro();
      escenario.prueba.fijar(NEGOCIO, enDias(10));
      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');
      const suscripcion = await escenario.suscripcionDe();

      const aviso = escenario.simulada.cobrarElMesSiguiente(
        suscripcion?.suscripcionExternaId ?? '',
        'aprobado',
        suscripcion?.mesGratisHasta ?? new Date(),
      );
      await escenario.confirmar.execute({ token: aviso });

      expect(escenario.registro.pagos).toHaveLength(1);
      const [pago] = escenario.registro.pagos;
      expect(pago).toMatchObject({ monto: 399_900, periodicidad: 'anual' });
      expect(pago.periodoDesde.toISOString()).toBe(suscripcion?.mesGratisHasta?.toISOString());
      const unAnioDespues = new Date(pago.periodoDesde.getTime());
      unAnioDespues.setUTCFullYear(unAnioDespues.getUTCFullYear() + 1);
      expect(pago.periodoHasta.toISOString()).toBe(unAnioDespues.toISOString());
    });
  });

  describe('una sola vez', () => {
    it('al que ya pagó alguna vez no le toca: se cobra el año al suscribir', async () => {
      const escenario = new EscenarioDelCobro();
      // Se le venció la prueba, pagó Inicio mensual (se cobra al suscribir), y canceló.
      escenario.prueba.fijar(NEGOCIO, enDias(-1));
      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'mensual');
      await escenario.cancelar.execute({ negocioId: NEGOCIO });
      escenario.registro.pagos[0].periodoHasta = enDias(-1);

      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');

      const suscripcion = await escenario.suscripcionDe();
      expect(suscripcion?.mesGratisHasta).toBeNull();
      expect(escenario.registro.pagos).toHaveLength(2);
      expect(escenario.registro.pagos[1]).toMatchObject({ monto: 399_900, periodicidad: 'anual', plan: 'inicio' });
    });

    it('cancelar en pleno mes gratis y volver al anual no regala otro mes: parte el mismo día de antes', async () => {
      const escenario = new EscenarioDelCobro();
      escenario.prueba.fijar(NEGOCIO, enDias(10));
      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');
      const primerCobro = (await escenario.suscripcionDe())?.mesGratisHasta;
      await escenario.cancelar.execute({ negocioId: NEGOCIO });
      const crear = jest.spyOn(escenario.simulada, 'crearSuscripcion');

      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');

      expect(crear).toHaveBeenCalledWith(expect.objectContaining({ inicio: primerCobro }));
      expect((await escenario.suscripcionDe())?.mesGratisHasta?.toISOString()).toBe(primerCobro?.toISOString());
      expect(escenario.prueba.hastaDe(NEGOCIO)?.toISOString()).toBe(primerCobro?.toISOString());
      expect(escenario.registro.pagos).toEqual([]);
    });

    it('el que canceló el anual en el mes gratis y se pasa al mensual paga el mes al suscribir', async () => {
      const escenario = new EscenarioDelCobro();
      escenario.prueba.fijar(NEGOCIO, enDias(10));
      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');
      await escenario.cancelar.execute({ negocioId: NEGOCIO });

      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'mensual');

      expect(escenario.registro.pagos).toHaveLength(1);
      expect(escenario.registro.pagos[0]).toMatchObject({ monto: 39_990, periodicidad: 'mensual' });
    });
  });

  it('el que paga mensual y se pasa al anual del mismo plan empieza a pagar el año cuando se le acaba el mes', async () => {
    const escenario = new EscenarioDelCobro();
    await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'mensual');
    const finDelMes = escenario.registro.pagos[0].periodoHasta;
    await escenario.cancelar.execute({ negocioId: NEGOCIO });
    const crear = jest.spyOn(escenario.simulada, 'crearSuscripcion');

    await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');

    expect(crear).toHaveBeenCalledWith(expect.objectContaining({ periodicidad: 'anual', inicio: finDelMes }));
    expect(escenario.registro.pagos).toHaveLength(1);
    expect((await escenario.suscripcionDe())?.mesGratisHasta).toBeNull();
  });

  describe('si algo falla en el camino', () => {
    it('la pasarela no contesta al suscribir: el reintento llega a la MISMA fecha, sin sumar otro mes', async () => {
      const escenario = new EscenarioDelCobro();
      escenario.prueba.fijar(NEGOCIO, enDias(10));
      const { url } = await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio', periodicidad: 'anual' });
      const token = EscenarioDelCobro.tokenDe(url);
      const { suscripcionId } = escenario.simulada.resolverInscripcion(token, 'aprobar') ?? { suscripcionId: '' };
      jest
        .spyOn(escenario.simulada, 'crearSuscripcion')
        .mockRejectedValueOnce(new PasarelaNoRespondeException('Flow no contesta'));

      const primera = await escenario.volver.execute({ suscripcionId, token });
      const fechaDeLaPrimera = (await escenario.suscripcionDe())?.mesGratisHasta?.toISOString();
      // La inscripción sigue en curso: la revisión la puede completar.
      expect((await escenario.suscripcionDe())?.inscripcionEnCurso?.token).toBe(token);

      const segunda = await escenario.volver.execute({ suscripcionId, token });

      expect(primera.resultado).toBe('error');
      expect(segunda.resultado).toBe('ok');
      const suscripcion = await escenario.suscripcionDe();
      expect(suscripcion?.mesGratisHasta?.toISOString()).toBe(fechaDeLaPrimera);
      expect(escenario.prueba.hastaDe(NEGOCIO)?.toISOString()).toBe(fechaDeLaPrimera);
      expect(suscripcion?.estado.codigo).toBe('activa');
    });

    it('si no se pudo estirar la prueba, no se crea la suscripción: no queda cobrando un negocio que no puede vender', async () => {
      const escenario = new EscenarioDelCobro();
      escenario.prueba.fijar(NEGOCIO, enDias(10));
      escenario.prueba.falla = true;
      const crear = jest.spyOn(escenario.simulada, 'crearSuscripcion');

      const { resultado } = await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');

      expect(resultado).toBe('error');
      expect(crear).not.toHaveBeenCalled();
      expect((await escenario.suscripcionDe())?.estado.codigo).toBe('pendiente');
    });
  });
  describe('siete días antes de cobrar el año, se le avisa al dueño', () => {
    const avisos = (escenario: EscenarioDelCobro) =>
      escenario.eventos.publicados.filter((e) => e.eventName === 'suscripcion.cobro_anual_por_venir') as unknown as Array<{
        monto: number;
        esElPrimero: boolean;
        cobraEl: Date;
      }>;

    it('el primer año, al acercarse el fin del mes gratis, una sola vez aunque la sincronización corra todos los días', async () => {
      const escenario = new EscenarioDelCobro();
      escenario.prueba.fijar(NEGOCIO, enDias(10));
      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');
      const primerCobro = (await escenario.suscripcionDe())?.mesGratisHasta ?? new Date();

      await escenario.sincronizar.execute({ ahora: new Date(primerCobro.getTime() - 9 * MS_POR_DIA) });
      expect(avisos(escenario)).toHaveLength(0);

      await escenario.sincronizar.execute({ ahora: new Date(primerCobro.getTime() - 6 * MS_POR_DIA) });
      await escenario.sincronizar.execute({ ahora: new Date(primerCobro.getTime() - 5 * MS_POR_DIA) });

      expect(avisos(escenario)).toHaveLength(1);
      expect(avisos(escenario)[0]).toMatchObject({ monto: 399_900, esElPrimero: true });
    });

    it('la renovación del año siguiente se avisa con lo que se cobró el año anterior', async () => {
      const escenario = new EscenarioDelCobro();
      escenario.prueba.fijar(NEGOCIO, enDias(10));
      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');
      const suscripcion = await escenario.suscripcionDe();
      const primerCobro = suscripcion?.mesGratisHasta ?? new Date();
      const aviso = escenario.simulada.cobrarElMesSiguiente(suscripcion?.suscripcionExternaId ?? '', 'aprobado', primerCobro);
      await escenario.confirmar.execute({ token: aviso, ahora: primerCobro });
      const renovacion = (await escenario.suscripcionDe())?.proximoCobro ?? new Date();

      await escenario.sincronizar.execute({ ahora: new Date(renovacion.getTime() - 4 * MS_POR_DIA) });

      const delAnio = avisos(escenario).filter((a) => !a.esElPrimero);
      expect(delAnio).toHaveLength(1);
      expect(delAnio[0].monto).toBe(399_900);
      expect(delAnio[0].cobraEl.toISOString()).toBe(renovacion.toISOString());
    });

    it('al mensual no se le avisa: se cobra todos los meses lo mismo', async () => {
      const escenario = new EscenarioDelCobro();
      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'mensual');
      const proximo = (await escenario.suscripcionDe())?.proximoCobro ?? new Date();

      await escenario.sincronizar.execute({ ahora: new Date(proximo.getTime() - 3 * MS_POR_DIA) });

      expect(avisos(escenario)).toHaveLength(0);
    });
  });
});

describe('inicioAlTerminarLaPrueba', () => {
  const AHORA = new Date('2026-11-05T12:00:00.000Z');
  const FIN = new Date('2026-11-30T03:00:00.000Z');

  it('con días de prueba por delante, el primer cobro es el día que termina', () => {
    expect(inicioAlTerminarLaPrueba({ hasta: FIN }, null, AHORA)).toEqual(FIN);
  });

  it('sin prueba, con la prueba vencida o con el mes gratis del anual ya dado, se cobra al suscribir', () => {
    expect(inicioAlTerminarLaPrueba(null, null, AHORA)).toBeNull();
    expect(inicioAlTerminarLaPrueba({ hasta: null }, null, AHORA)).toBeNull();
    expect(inicioAlTerminarLaPrueba({ hasta: new Date('2026-11-01T03:00:00.000Z') }, null, AHORA)).toBeNull();
    expect(inicioAlTerminarLaPrueba({ hasta: FIN }, FIN, AHORA)).toBeNull();
  });
});
