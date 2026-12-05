import { ListarCierresUseCase } from '../../application/cierre-caja/listar-cierres.use-case';
import { FiltrosDelHistorial } from '../../application/ports/historial-de-cierres.port';
import { CierreCajaController } from './cierre-caja.controller';

// El controller solo traduce HTTP -> caso de uso: alcanza con espiar el que
// usa el historial. Los demás no se llaman en este test.
const sinUso = undefined as never;

describe('CierreCajaController', () => {
  describe('historial', () => {
    it('lee desde/hasta como días chilenos, no como días de la zona del servidor', async () => {
      let filtros: FiltrosDelHistorial | undefined;
      const listar = {
        execute: jest.fn((recibidos: FiltrosDelHistorial) => {
          filtros = recibidos;
          return Promise.resolve([]);
        }),
      };
      const controller = new CierreCajaController(
        sinUso,
        sinUso,
        sinUso,
        sinUso,
        listar as unknown as ListarCierresUseCase,
        sinUso,
        sinUso,
        sinUso,
        sinUso,
        sinUso,
        sinUso,
      );

      await controller.historial(undefined, '2026-08-17', '2026-08-17');

      // El 17 en Chile (UTC−4) va de las 04:00 UTC del 17 a las 03:59 UTC del
      // 18. Un cierre hecho a las 21:00 del 17 tiene que entrar.
      expect(filtros?.desde?.toISOString()).toBe('2026-08-17T04:00:00.000Z');
      expect(filtros?.hasta?.toISOString()).toBe('2026-08-18T03:59:59.999Z');
    });
  });
});
