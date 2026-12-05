import { PagoSimuladoController } from '../http/pago-simulado.controller';
import { PasarelaController } from '../http/pasarela.controller';
import { SuscripcionController } from '../http/suscripcion.controller';
import { controladoresDeSuscripciones } from './suscripciones.module';

/**
 * LOS BOTONES DE LA PASARELA SIMULADA SOLO EXISTEN CON LA SIMULADA (O3-RF12).
 *
 * Son públicos y activan un plan sin cobrar. Con Flow o apagada, sus rutas no
 * se registran: no hay guard que olvidar, simplemente no están.
 */
describe('los controllers del cobro con tarjeta', () => {
  it('con la simulada registra los botones de aprobar y rechazar', () => {
    expect(controladoresDeSuscripciones({ PASARELA_MODO: 'simulada' })).toEqual([
      SuscripcionController,
      PasarelaController,
      PagoSimuladoController,
    ]);
  });

  it.each([{ PASARELA_MODO: 'flow' }, { PASARELA_MODO: 'apagada' }, { NODE_ENV: 'production' }])(
    'sin la simulada no los registra (%o)',
    (entorno) => {
      expect(controladoresDeSuscripciones(entorno)).toEqual([SuscripcionController, PasarelaController]);
    },
  );
});
