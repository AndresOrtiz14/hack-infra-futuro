import { EscenarioDelCobro, NEGOCIO } from '../infrastructure/en-memoria/escenario-del-cobro';
import { Suscripcion } from '../domain/entities/suscripcion.entity';
import { SuscripcionExterna } from './ports/pasarela-de-cobro.port';

const despuesDelCambio = (suscripcion: Suscripcion | null) => suscripcion?.estado.codigo;

describe('cancelar y cambiar la tarjeta (O3-RF8 y RF9)', () => {
  describe('CancelarSuscripcionUseCase', () => {
    it('cancela en la pasarela al final del período y queda cancelada, sin próximo cobro', async () => {
      const escenario = new EscenarioDelCobro();
      await escenario.pagarConTarjeta('aprobar');
      const cancelar = jest.spyOn(escenario.simulada, 'cancelarAlFinDelPeriodo');

      const vista = await escenario.cancelar.execute({ negocioId: NEGOCIO });

      expect(cancelar).toHaveBeenCalledTimes(1);
      expect(vista).toEqual({
        estado: 'cancelada',
        periodicidad: 'mensual',
        tarjeta: { marca: 'Visa', ultimos4: '4242' },
        proximoCobro: null,
        mesGratisHasta: null,
      });
      expect((await escenario.suscripcionDe())?.estado.codigo).toBe('cancelada');
      // Lo pagado sigue pagado: cancelar no toca los pagos.
      expect(escenario.registro.pagos).toHaveLength(1);
    });

    it('sin suscripción cobrando es SUSCRIPCION_NO_VIGENTE', async () => {
      const escenario = new EscenarioDelCobro();

      await expect(escenario.cancelar.execute({ negocioId: NEGOCIO })).rejects.toMatchObject({
        code: 'SUSCRIPCION_NO_VIGENTE',
      });

      await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' });
      await expect(escenario.cancelar.execute({ negocioId: NEGOCIO })).rejects.toMatchObject({
        code: 'SUSCRIPCION_NO_VIGENTE',
      });
    });

    it('si la pasarela aceptó pero su respuesta no lo refleja, se anota cancelada igual', async () => {
      const escenario = new EscenarioDelCobro();
      await escenario.pagarConTarjeta('aprobar');
      const suscripcionExternaId = (await escenario.suscripcionDe())?.suscripcionExternaId ?? '';
      const sinCambios: SuscripcionExterna = await escenario.simulada.consultarSuscripcion(suscripcionExternaId);
      jest.spyOn(escenario.simulada, 'cancelarAlFinDelPeriodo').mockResolvedValue(sinCambios);

      const vista = await escenario.cancelar.execute({ negocioId: NEGOCIO });

      expect(vista.estado).toBe('cancelada');
    });

    it('la que canceló puede volver a pagar con tarjeta', async () => {
      const escenario = new EscenarioDelCobro();
      await escenario.pagarConTarjeta('aprobar');
      await escenario.cancelar.execute({ negocioId: NEGOCIO });

      const { resultado } = await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio');

      expect(resultado).toBe('ok');
      const suscripcion = await escenario.suscripcionDe();
      expect(suscripcion?.estado.codigo).toBe('activa');
      expect(suscripcion?.plan).toBe('inicio');
      expect(escenario.suscripciones.cantidad).toBe(1);
    });
  });

  describe('CambiarTarjetaUseCase', () => {
    it('manda a inscribir otra tarjeta y la vuelta la anota sin crear otra suscripción', async () => {
      const escenario = new EscenarioDelCobro();
      await escenario.pagarConTarjeta('rechazar');
      const antes = await escenario.suscripcionDe();
      const crear = jest.spyOn(escenario.simulada, 'crearSuscripcion');

      const { url } = await escenario.cambiarTarjeta.execute({ negocioId: NEGOCIO });
      const token = EscenarioDelCobro.tokenDe(url);
      escenario.simulada.resolverInscripcion(token, 'aprobar');
      const { resultado } = await escenario.volver.execute({ suscripcionId: antes?.id.toString() ?? '', token });

      // La tarjeta nueva quedó inscrita: eso es lo que se le contesta. El cobro
      // rechazado lo sigue mostrando mi-plan hasta que la pasarela lo reintente.
      expect(resultado).toBe('ok');
      expect(despuesDelCambio(await escenario.suscripcionDe())).toBe('con_problemas');
      expect(crear).not.toHaveBeenCalled();
      const despues = await escenario.suscripcionDe();
      expect(despues?.suscripcionExternaId).toBe(antes?.suscripcionExternaId);
      expect(despues?.tarjeta).toEqual({ marca: 'Visa', ultimos4: '4242' });
    });

    it('anota el origen desde donde se pidió el cambio: la vuelta va ahí', async () => {
      const escenario = new EscenarioDelCobro();
      await escenario.pagarConTarjeta('aprobar');

      const { url } = await escenario.cambiarTarjeta.execute({
        negocioId: NEGOCIO,
        origenDeVuelta: 'http://localhost:5174',
      });

      expect(url).toMatch(/^http:\/\/localhost:5174\/pago-simulado\?token=/);
      expect((await escenario.suscripcionDe())?.origenDeVuelta).toBe('http://localhost:5174');
    });

    it('sin suscripción cobrando es SUSCRIPCION_NO_VIGENTE', async () => {
      const escenario = new EscenarioDelCobro();
      await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' });

      await expect(escenario.cambiarTarjeta.execute({ negocioId: NEGOCIO })).rejects.toMatchObject({
        code: 'SUSCRIPCION_NO_VIGENTE',
      });
    });
  });
});
