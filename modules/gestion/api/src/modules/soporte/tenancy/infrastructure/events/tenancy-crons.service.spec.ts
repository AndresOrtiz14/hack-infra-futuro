import { TenantContext } from '@shared/infrastructure/tenant-context';
import { VerificarRutEnElSiiUseCase } from '../../application/configuracion/verificar-rut-en-el-sii.use-case';
import { RutPorConfirmarQuery } from '../persistence/typeorm/rut-por-confirmar.query';
import { TenancyCronsService } from './tenancy-crons.service';
import { LockDeCron } from '@shared/infrastructure/nest/lock-de-cron';

const UNO = 'tenant-uno';
const OTRO = 'tenant-otro';

/**
 * LA RECONSULTA AUTOMÁTICA es la respuesta al caso más común del alta: el
 * negocio que recién parte carga su RUT y el SII todavía no lo tiene porque no
 * pidió la autorización de facturación electrónica. Ese trámite tarda semanas.
 *
 * Sin esto, el sistema le decía "no figura" una vez y se quedaba ahí para
 * siempre, esperando que él se acordara de volver a apretar el botón.
 */
/**
 * Un lock que siempre deja pasar. Lo que se prueba acá es el recorrido de
 * tenants, no la exclusión entre réplicas: eso tiene su propio spec en
 * `@shared/infrastructure/nest/lock-de-cron`.
 */
const lockQueSiempreDejaPasar = () =>
  ({ ejecutarSolo: async (_nombre: string, tarea: () => Promise<void>) => { await tarea(); return true; } }) as unknown as LockDeCron;

describe('TenancyCronsService — reconsulta de los RUT que todavía no figuran', () => {
  const pendientesFalsa = (tenants: string[]) =>
    ({ pendientes: jest.fn().mockResolvedValue(tenants) }) as unknown as RutPorConfirmarQuery;

  const verificadorQueRegistra = (vistos: string[]) =>
    ({
      execute: jest.fn(async () => {
        // Se anota el tenant ACTIVO, no el del argumento: lo que importa probar
        // es que cada consulta corre dentro del scope de su tenant.
        vistos.push(TenantContext.currentTenantId());
        return { resultado: 'no_figura' as const, rut: '1-9', razonSocialSii: null, razonSocialDifiere: false };
      }),
    }) as unknown as VerificarRutEnElSiiUseCase;

  afterEach(() => {
    delete process.env.TENANCY_VERIFICAR_RUT_ENABLED;
  });

  it('revisa a cada tenant pendiente dentro de SU propio scope', async () => {
    const vistos: string[] = [];
    const cron = new TenancyCronsService(verificadorQueRegistra(vistos), pendientesFalsa([UNO, OTRO]), lockQueSiempreDejaPasar());

    await cron.reconsultarRutsPendientes();

    expect(vistos).toEqual([UNO, OTRO]);
  });

  it('un tenant que falla NO deja sin revisar a los demás', async () => {
    const vistos: string[] = [];
    const verificador = {
      execute: jest.fn(async ({ tenantId }: { tenantId: string }) => {
        if (tenantId === UNO) throw new Error('el SII no responde');
        vistos.push(tenantId);
        return { resultado: 'figura' as const, rut: '1-9', razonSocialSii: null, razonSocialDifiere: false };
      }),
    } as unknown as VerificarRutEnElSiiUseCase;
    const cron = new TenancyCronsService(verificador, pendientesFalsa([UNO, OTRO]), lockQueSiempreDejaPasar());

    await expect(cron.reconsultarRutsPendientes()).resolves.toBeUndefined();

    expect(vistos).toEqual([OTRO]);
  });

  it('apagado por configuración, no toca nada', async () => {
    process.env.TENANCY_VERIFICAR_RUT_ENABLED = 'false';
    const vistos: string[] = [];
    const cron = new TenancyCronsService(verificadorQueRegistra(vistos), pendientesFalsa([UNO]), lockQueSiempreDejaPasar());

    await cron.reconsultarRutsPendientes();

    expect(vistos).toEqual([]);
  });
});
