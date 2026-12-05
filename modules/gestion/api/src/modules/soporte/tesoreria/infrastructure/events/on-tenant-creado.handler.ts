import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { SucursalRepository } from '@modules/tenancy/domain/repositories/sucursal.repository';
import { SembrarCuentasPorDefectoUseCase } from '../../application/cuenta/sembrar-cuentas-por-defecto.use-case';

/**
 * Un negocio nuevo nace con sus tres cuentas y el mapa de medios listo (ver
 * `SembrarCuentasPorDefectoUseCase`). Mismo patrón que el Consumidor Final de
 * clientes: escucha `tenant.creado`, abre el scope del tenant, corre un caso
 * de uso idempotente.
 *
 * El sembrado corre EN LA CASA MATRIZ: la caja de efectivo es del local, y sin
 * un local activo el repo de cuentas lanza (`SucursalContext.paraEscribir`).
 * Por eso se la busca y se abre su scope a mano.
 *
 * SIN CASA MATRIZ SE LANZA, NO SE AVISA Y SE SIGUE (revisión adversaria del
 * 25-08). El docstring viejo decía "la casa matriz ya existe cuando se publica
 * el evento", y para el camino rápido era cierto: `registrar-tenant` la guarda
 * antes de publicar. El buzón lo volvió falso. El alta NO es una transacción:
 * la fila del tenant y su `tenant.creado` commitean juntos (commit A), la
 * configuración después (B) y la casa matriz después (C). Si el proceso muere
 * o la base hipa entre A y C, queda una fila `tenant.creado` pendiente de un
 * negocio SIN local — algo que antes del buzón no podía pasar, porque el
 * evento no se escribía en ninguna parte.
 *
 * Con el `logger.warn` + `return` de antes, ese retorno era NORMAL: el poller
 * estampaba `published_at` y el evento durable que existe justamente para que
 * el negocio no nazca a medias se consumía en una línea de log que nadie lee.
 * Sin reintento, sin fracaso y sin campana: un éxito mentiroso, la misma forma
 * del incidente del 23-08. Lanzando, el poller reintenta con backoff (el
 * estado puede ser transitorio: la casa matriz puede estar por commitear) y,
 * si el alta de verdad quedó trunca, a los 10 intentos la fila fracasa, suena
 * la campana y aparece en la bandeja de fracasados. Que es el contrato P6.
 */
@Injectable()
export class OnTenantCreadoSembrarCuentasHandler implements OnModuleInit {
  private readonly logger = new Logger(OnTenantCreadoSembrarCuentasHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly sembrar: SembrarCuentasPorDefectoUseCase,
    private readonly sucursales: SucursalRepository,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('tenant.creado', (evento) => this.manejar(evento));
  }

  private async manejar(evento: DomainEvent): Promise<void> {
    await TenantContext.run(evento.aggregateId, async () => {
      const locales = await this.sucursales.listar();
      const casaMatriz = locales.find((s) => s.esCasaMatriz) ?? locales[0];
      if (casaMatriz === undefined) {
        // Ver el docstring: esto NO se omite. Se lanza para que el buzón lo
        // reintente y, si no hay arreglo, lo fracase y avise.
        throw new Error(
          `El negocio ${evento.aggregateId} no tiene ningún local: no se le pueden sembrar las ` +
            'cuentas por defecto (la caja de efectivo es del local). El alta quedó a medias.',
        );
      }
      const { creado } = await SucursalContext.runEn(casaMatriz.id.toString(), () =>
        this.sembrar.execute({ esCasaMatriz: true }),
      );
      if (creado) {
        this.logger.log(`Cuentas por defecto sembradas para el tenant ${evento.aggregateId}`);
      }
    });
  }
}
