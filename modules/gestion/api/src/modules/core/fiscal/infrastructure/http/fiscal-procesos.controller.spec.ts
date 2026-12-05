import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { FiscalProcesosController } from './fiscal-procesos.controller';

/**
 * EVALUAR VENCIMIENTOS A MANO (hallazgo F1.8 del ciclo fiscal del 01-12).
 * Antes tomaba la fecha del cuerpo: con una fecha futura marcaba como avisados
 * los vencimientos de verdad y le mandaba al dueño correos falsos.
 */
describe('POST /fiscal/procesos/evaluar-vencimientos', () => {
  const evaluar = { execute: jest.fn().mockResolvedValue(undefined) };
  const controller = new FiscalProcesosController(
    {} as never,
    {} as never,
    evaluar as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );

  it('usa la hora del servidor: la fecha que manda quien llama se ignora', async () => {
    // Así llamaba Nest al método antes del arreglo: con el `hoy` del cuerpo.
    const conCuerpo = controller.vencimientos.bind(controller) as (hoy?: string) => Promise<unknown>;
    const antes = Date.now();

    await conCuerpo('2030-01-01');

    const [hoy] = evaluar.execute.mock.calls[0] as [Date];
    expect(hoy.getTime()).toBeGreaterThanOrEqual(antes);
    expect(hoy.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('solo un administrador', () => {
    const metodo = Object.getOwnPropertyDescriptor(FiscalProcesosController.prototype, 'vencimientos')
      ?.value as object;
    const guardas = Reflect.getMetadata(GUARDS_METADATA, metodo) as unknown[] | undefined;
    expect(guardas).toContain(AdminGuard);
  });
});
