import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { EnviarSobresPendientesUseCase } from '../../application/dte/enviar-sobres-pendientes.use-case';
import { ConsultarVeredictosPendientesUseCase } from '../../application/dte/consultar-veredictos-pendientes.use-case';
import { EvaluarVencimientosUseCase } from '../../application/caf/evaluar-vencimientos.use-case';
import { EvaluarFoliosPorAcabarseUseCase } from '../../application/caf/evaluar-folios-por-acabarse.use-case';
import { RevisarPedidosAutomaticosUseCase } from '../../application/caf/revisar-pedidos-automaticos.use-case';
import { FiscalTenantsPendientesQuery } from '../persistence/typeorm/fiscal-tenants-pendientes.query';
import { EnviarRcofDiarioService } from '../rcof/enviar-rcof-diario.service';

/**
 * Correr seguido los crons de fiscal es GRATIS en llamadas al proveedor: el
 * flush de sobres lo decide la política (ventana/tamaño) dentro del use case,
 * y el pacing de veredictos vive en `proximaConsultaEn` de cada sobre — una
 * corrida sin nada vencido no le pega a SimpleAPI ni una vez. La frecuencia
 * del cron solo define la RESPONSIVIDAD (cuánto tarda en notarse que algo
 * venció), acotada por el plazo legal de boletas (1 h, Res. 74/2020).
 */
const CRON_ENVIAR_POR_DEFECTO = '0 * * * * *'; // cada 1 min
const CRON_VEREDICTOS_POR_DEFECTO = '0 */5 * * * *'; // cada 5 min
const CRON_VENCIMIENTOS_DEFECTO = '0 0 * * *'; // Cada día a la medianoche por defecto
// Cada hora al minuto 15: el reporte es de AYER, así que la primera corrida del
// día ya lo puede mandar, y las siguientes son reintento gratis (el servicio es
// no-op si el día está en vuelo o aceptado). Solo corre si se enciende: ver
// `manejarRcofDiario`.
const CRON_RCOF_POR_DEFECTO = '0 15 * * * *';
// Cada hora al minuto 40. La vuelta solo le habla al SII cuando la regla dice
// pedir (ver `decidirPedidoAutomatico`): correrla cada hora es gratis, y es lo
// que deja ver a tiempo cuando a un negocio se le están acabando los folios.
const CRON_PEDIDO_AUTOMATICO_POR_DEFECTO = '0 40 * * * *';

/**
 * Track G2: los crons que cierran el flujo async del DTE, MULTI-TENANT: cada
 * corrida pregunta primero (query cross-tenant, lectura local) qué tenants
 * tienen trabajo y abre un `TenantContext.run` por cada uno — así cada sobre
 * sale con el certificado/CAF/RUT de SU tenant (el SII exige un solo RUT y
 * una sola firma por sobre). Un tenant que falla no frena a los demás.
 * Mismo patrón que `OutboxSchedulerService` (Track P3): configurable por env,
 * idempotente y re-ejecutable, con guard anti-solape.
 *
 * - `FISCAL_ENVIAR_SOBRES_CRON` / `FISCAL_ENVIAR_SOBRES_ENABLED`
 * - `FISCAL_CONSULTAR_VEREDICTOS_CRON` / `FISCAL_CONSULTAR_VEREDICTOS_ENABLED`
 * - `FISCAL_VENCIMIENTOS_CRON` / `FISCAL_VENCIMIENTOS_ENABLED`
 * - `FISCAL_RCOF_CRON` / `FISCAL_RCOF_ENABLED` (este, al revés: apagado salvo `true`)
 * - `FISCAL_PEDIDO_AUTOMATICO_CRON` / `FISCAL_PEDIDO_AUTOMATICO_ENABLED`
 */
@Injectable()
export class FiscalCronsService {
  private readonly logger = new Logger(FiscalCronsService.name);
  private enviandoSobres = false;
  private consultandoVeredictos = false;
  private evaluandoVencimientos = false;
  private reportandoConsumo = false;
  private pidiendoFolios = false;

  constructor(
    private readonly enviarSobres: EnviarSobresPendientesUseCase,
    private readonly consultarVeredictos: ConsultarVeredictosPendientesUseCase,
    private readonly evaluarVencimientos: EvaluarVencimientosUseCase,
    private readonly tenantsPendientes: FiscalTenantsPendientesQuery,
    private readonly rcofDiario: EnviarRcofDiarioService,
    private readonly evaluarFolios: EvaluarFoliosPorAcabarseUseCase,
    private readonly revisarPedidos: RevisarPedidosAutomaticosUseCase,
  ) {}

  /**
   * EL PEDIDO AUTOMÁTICO DE FOLIOS, en cada negocio que lo tiene activo.
   *
   * Solo con emisión propia: es nuestro código el que le pide los folios al
   * SII con el certificado del negocio. Con `FOLIOS_A_MANO=1` el negocio baja
   * su CAF del sitio del SII y no hay a quién pedirle: correr igual sería
   * juntar tres fallos y un aviso de "dejamos de pedir" que nadie entendería.
   *
   * El guard de esta instancia evita que dos vueltas del mismo proceso se
   * pisen; entre réplicas cuida el candado de cada fila
   * (`PedidoAutomaticoDeFoliosRepository.reclamar`). El reloj se toma por
   * negocio y no una vez por vuelta: con varios negocios hablando con el SII,
   * el último llegaría con la hora vieja al candado.
   */
  @Cron(process.env.FISCAL_PEDIDO_AUTOMATICO_CRON ?? CRON_PEDIDO_AUTOMATICO_POR_DEFECTO, {
    name: 'fiscal-pedido-automatico-de-folios',
  })
  async manejarPedidoAutomaticoDeFolios(): Promise<void> {
    if (
      process.env.FISCAL_MODO !== 'propio' ||
      process.env.FOLIOS_A_MANO === '1' ||
      process.env.FISCAL_PEDIDO_AUTOMATICO_ENABLED === 'false' ||
      this.pidiendoFolios
    ) {
      return;
    }
    this.pidiendoFolios = true;
    try {
      const tenants = await this.tenantsPendientes.conPedidoAutomaticoActivo();
      for (const tenantId of tenants) {
        try {
          const vuelta = await TenantContext.run(tenantId, () => this.revisarPedidos.execute(new Date()));
          for (const tipo of vuelta) {
            if (tipo.resultado === 'pedido' || tipo.resultado === 'pospuesto') {
              this.logger.log(`Pedido automático de folios [${tenantId}]: tipo ${tipo.tipoDte} ${tipo.resultado}`);
            } else {
              this.logger.warn(
                `Pedido automático de folios [${tenantId}]: tipo ${tipo.tipoDte} ${tipo.resultado}: ${tipo.detalle ?? ''}`,
              );
            }
          }
        } catch (error) {
          this.logger.error(
            `Corrida del pedido automático de folios falló para el tenant ${tenantId}`,
            error instanceof Error ? error.stack : error,
          );
        }
      }
    } catch (error) {
      this.logger.error(
        'Corrida del pedido automático de folios falló de forma inesperada',
        error instanceof Error ? error.stack : error,
      );
    } finally {
      this.pidiendoFolios = false;
    }
  }

  /**
   * El resumen de ventas diarias (RCOF), SOLO en emisión propia y SOLO si se
   * enciende a propósito con `FISCAL_RCOF_ENABLED=true`.
   *
   * APAGADO POR DEFECTO porque el SII ya no lo exige: la Res. Ex. SII N° 53 de
   * 2022 eliminó la obligación desde el 1 de agosto de 2022, y el registro de
   * ventas se arma con las boletas que el SII recibe (ver el ítem 26 de
   * `docs/arquitectura.md`). Encendido por defecto, el primer negocio real en
   * emisión propia lo mandó cada hora con su certificado, el SII lo rechazó
   * cada vez y el lazo lo volvía a mandar. El código queda para quien lo
   * necesite a propósito.
   *
   * En emisión propia el reporte es nuestro problema. Con SimpleAPI lo cubre su producto de RCV
   * (pendiente de cablear el día que un cliente emita por ahí), y en simulado
   * no hay nada que reportarle a nadie.
   *
   * El orden adentro importa: primero los veredictos y después el envío, así
   * un rechazo recién resuelto se reenvía corregido EN LA MISMA corrida con la
   * secuencia siguiente, en vez de esperar una hora más.
   */
  @Cron(process.env.FISCAL_RCOF_CRON ?? CRON_RCOF_POR_DEFECTO, { name: 'fiscal-rcof-diario' })
  async manejarRcofDiario(): Promise<void> {
    if (
      process.env.FISCAL_MODO !== 'propio' ||
      process.env.FISCAL_RCOF_ENABLED !== 'true' ||
      this.reportandoConsumo
    ) {
      return;
    }
    this.reportandoConsumo = true;
    try {
      const tenants = await this.tenantsPendientes.queDebenReportarConsumo();
      for (const tenantId of tenants) {
        try {
          await TenantContext.run(tenantId, async () => {
            const resueltos = await this.rcofDiario.consultarVeredictos();
            const envio = await this.rcofDiario.enviarElDiaPendiente();
            if (resueltos > 0 || envio.resultado === 'enviado') {
              this.logger.log(`RCOF [${tenantId}]: veredictos=${resueltos} dia=${envio.dia} ${envio.resultado}`);
            }
          });
        } catch (error) {
          this.logger.error(
            `Corrida del RCOF falló para el tenant ${tenantId}`,
            error instanceof Error ? error.stack : error,
          );
        }
      }
    } catch (error) {
      this.logger.error('Corrida del RCOF falló de forma inesperada', error instanceof Error ? error.stack : error);
    } finally {
      this.reportandoConsumo = false;
    }
  }

  @Cron(process.env.FISCAL_ENVIAR_SOBRES_CRON ?? CRON_ENVIAR_POR_DEFECTO, { name: 'fiscal-enviar-sobres' })
  async manejarEnvioDeSobres(): Promise<void> {
    if (process.env.FISCAL_ENVIAR_SOBRES_ENABLED === 'false' || this.enviandoSobres) {
      return;
    }
    this.enviandoSobres = true;
    try {
      const tenants = await this.tenantsPendientes.conEnviosPendientes();
      for (const tenantId of tenants) {
        try {
          const resultado = await TenantContext.run(tenantId, () => this.enviarSobres.execute());
          // `retenidos` entra en la línea: son folios que NO se reenvían solos
          // porque su sobre quedó en duda, y quien mire el log tiene que
          // verlos ahí y no solo en la alerta del use case.
          if (resultado.procesados > 0 || resultado.retenidos > 0) {
            this.logger.log(
              `Sobres [${tenantId}]: sobres=${resultado.sobres} procesados=${resultado.procesados} enviados=${resultado.enviados} fallidos=${resultado.fallidos} retenidos=${resultado.retenidos}`,
            );
          }
        } catch (error) {
          this.logger.error(
            `Corrida de envío de sobres falló para el tenant ${tenantId}`,
            error instanceof Error ? error.stack : error,
          );
        }
      }
    } catch (error) {
      this.logger.error('Corrida de envío de sobres falló de forma inesperada', error instanceof Error ? error.stack : error);
    } finally {
      this.enviandoSobres = false;
    }
  }

  @Cron(process.env.FISCAL_CONSULTAR_VEREDICTOS_CRON ?? CRON_VEREDICTOS_POR_DEFECTO, { name: 'fiscal-consultar-veredictos' })
  async manejarConsultaDeVeredictos(): Promise<void> {
    if (process.env.FISCAL_CONSULTAR_VEREDICTOS_ENABLED === 'false' || this.consultandoVeredictos) {
      return;
    }
    this.consultandoVeredictos = true;
    try {
      const tenants = await this.tenantsPendientes.conConsultasPendientes(new Date());
      for (const tenantId of tenants) {
        try {
          const resueltos = await TenantContext.run(tenantId, () => this.consultarVeredictos.execute());
          if (resueltos > 0) {
            this.logger.log(`Veredictos [${tenantId}]: resueltos=${resueltos}`);
          }
        } catch (error) {
          this.logger.error(
            `Corrida de consulta de veredictos falló para el tenant ${tenantId}`,
            error instanceof Error ? error.stack : error,
          );
        }
      }
    } catch (error) {
      this.logger.error('Corrida de consulta de veredictos falló de forma inesperada', error instanceof Error ? error.stack : error);
    } finally {
      this.consultandoVeredictos = false;
    }
  }

  @Cron(process.env.FISCAL_VENCIMIENTOS_CRON ?? CRON_VENCIMIENTOS_DEFECTO, { name: 'fiscal-vencimientos' })
  async manejarVencimientos(): Promise<void> {
    if (process.env.FISCAL_VENCIMIENTOS_ENABLED === 'false' || this.evaluandoVencimientos) {
      return;
    }
    this.evaluandoVencimientos = true;
    try {
      // Mismo loop por tenant que sus dos hermanos de arriba. Le faltaba: al
      // correr fuera de todo scope, `cafs.listar()` filtraba por `__default__`
      // y devolvía siempre vacío, así que NINGÚN tenant recibió nunca el aviso
      // de CAF ni de certificado por vencer (RN-11 muerta en silencio).
      const ahora = new Date();
      const tenants = await this.tenantsPendientes.conVigenciasPorVencer();
      for (const tenantId of tenants) {
        try {
          await TenantContext.run(tenantId, () => this.evaluarVencimientos.execute(ahora));
        } catch (error) {
          this.logger.error(
            `Corrida de evaluación de vencimientos falló para el tenant ${tenantId}`,
            error instanceof Error ? error.stack : error,
          );
        }
        // Los folios por acabarse (O5-RF3), en la misma revisión diaria y con su
        // propio try: que falle el aviso de folios no se lleva los vencimientos.
        try {
          await TenantContext.run(tenantId, () => this.evaluarFolios.execute(ahora));
        } catch (error) {
          this.logger.error(
            `Corrida del aviso de folios por acabarse falló para el tenant ${tenantId}`,
            error instanceof Error ? error.stack : error,
          );
        }
      }
      if (tenants.length > 0) {
        this.logger.log(`Vencimientos evaluados en ${tenants.length} tenant(s).`);
      }
    } catch (error) {
      this.logger.error('Corrida de evaluación de vencimientos falló de forma inesperada', error instanceof Error ? error.stack : error);
    } finally {
      this.evaluandoVencimientos = false;
    }
  }
}
