import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { VerificarRutEnElSiiUseCase } from '../../application/configuracion/verificar-rut-en-el-sii.use-case';
import { RutPorConfirmarQuery } from '../persistence/typeorm/rut-por-confirmar.query';
import { LockDeCron } from '@shared/infrastructure/nest/lock-de-cron';

/** Lunes a las 4 de la mañana: nadie está vendiendo y el SII está tranquilo. */
const CRON_POR_DEFECTO = '0 4 * * 1';

/**
 * Cuántos días se espera antes de volver a preguntarle al SII por el mismo
 * negocio. La autorización de facturación electrónica es un trámite de semanas:
 * preguntar todos los días sería golpear al SII para nada.
 */
const DIAS_ENTRE_CONSULTAS = 7;

/**
 * EL NEGOCIO QUE TODAVÍA NO FIGURA NO SE QUEDA COLGADO.
 *
 * Es el caso más común de todos: alguien que recién parte carga su RUT, le
 * preguntamos al SII y no está, porque todavía no pidió la autorización de
 * facturación electrónica. Ese trámite tarda semanas.
 *
 * Sin esto, el sistema le habría dicho "no figura" una vez y se habría quedado
 * ahí para siempre, esperando que el comerciante se acordara de volver a la
 * pantalla de configuración a apretar un botón. Nadie hace eso.
 *
 * Así que le preguntamos nosotros, una vez por semana, hasta que aparezca. El
 * día que aparece se sella solo y le llega el aviso.
 *
 * Se apaga con `TENANCY_VERIFICAR_RUT_ENABLED=false` (los tests lo apagan).
 */
@Injectable()
export class TenancyCronsService {
  private readonly logger = new Logger(TenancyCronsService.name);
  private verificando = false;

  constructor(
    private readonly verificarRut: VerificarRutEnElSiiUseCase,
    private readonly pendientes: RutPorConfirmarQuery,
    private readonly lock: LockDeCron,
  ) {}

  @Cron(process.env.TENANCY_VERIFICAR_RUT_CRON ?? CRON_POR_DEFECTO, {
    name: 'tenancy-verificar-rut',
  })
  async reconsultarRutsPendientes(): Promise<void> {
    if (process.env.TENANCY_VERIFICAR_RUT_ENABLED === 'false' || this.verificando) return;
    this.verificando = true;
    try {
      await this.lock.ejecutarSolo('tenancy-verificar-rut', async () => {
        const tenants = await this.pendientes.pendientes(new Date(), DIAS_ENTRE_CONSULTAS);
        for (const tenantId of tenants) {
          try {
            const resultado = await TenantContext.run(tenantId, () =>
              this.verificarRut.execute({ tenantId }),
            );
            if (resultado.resultado === 'figura') {
              this.logger.log(`El SII ya reconoce el RUT del tenant ${tenantId}`);
            }
          } catch (error) {
            // Un tenant que falla no puede dejar sin revisar a los demás.
            this.logger.warn(
              `No pudimos reconsultar el RUT del tenant ${tenantId}`,
              error instanceof Error ? error.message : error,
            );
          }
        }
      });
    } catch (error) {
      this.logger.error(
        'La reconsulta de RUT pendientes falló de forma inesperada',
        error instanceof Error ? error.stack : error,
      );
    } finally {
      this.verificando = false;
    }
  }
}
