import { PasarelaApagadaAdapter } from '../infrastructure/apagada/pasarela-apagada.adapter';
import { PasarelaSimuladaAdapter } from '../infrastructure/simulada/pasarela-simulada.adapter';
import { EnlacesDeCobro } from '../infrastructure/configuracion/configuracion-de-pasarela';
import { ComprobarLaPasarelaUseCase } from './comprobar-la-pasarela.use-case';
import { ComprobacionDeLaPasarela, PasarelaDeCobroPort } from './ports/pasarela-de-cobro.port';

/**
 * PROBAR LA PASARELA ES DE SOLO LECTURA: lo que dice es con qué se está
 * cobrando, en qué ambiente y si la firma fue aceptada. Nada más, y sin cobrar.
 */
describe('ComprobarLaPasarelaUseCase', () => {
  it('con la pasarela apagada dice que está apagada y que no hay llaves que comprobar', async () => {
    const salida = await new ComprobarLaPasarelaUseCase(new PasarelaApagadaAdapter()).execute();

    expect(salida.pasarela).toBe('apagada');
    expect(salida.llavesFirman).toBeNull();
    expect(salida.ambiente).toBeNull();
    expect(salida.detalle).not.toBe('');
  });

  it('con la simulada dice que es la simulada: nadie paga de verdad', async () => {
    const simulada = new PasarelaSimuladaAdapter(new EnlacesDeCobro({}));

    const salida = await new ComprobarLaPasarelaUseCase(simulada).execute();

    expect(salida.pasarela).toBe('simulada');
    expect(salida.llavesFirman).toBeNull();
  });

  /** Con Flow, lo que diga el adaptador viaja tal cual, con el nombre de la pasarela al lado. */
  it('con Flow devuelve lo que contestó la pasarela y con qué se está cobrando', async () => {
    const comprobacion: ComprobacionDeLaPasarela = {
      llavesFirman: true,
      ambiente: 'produccion',
      detalle: 'Flow aceptó la firma.',
    };
    const flow = { nombre: 'flow', comprobarLlaves: () => Promise.resolve(comprobacion) } as unknown as PasarelaDeCobroPort;

    await expect(new ComprobarLaPasarelaUseCase(flow).execute()).resolves.toEqual({
      pasarela: 'flow',
      llavesFirman: true,
      ambiente: 'produccion',
      detalle: 'Flow aceptó la firma.',
    });
  });
});
