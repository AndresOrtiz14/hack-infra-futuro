import { FiscalCronsService } from './fiscal-crons.service';
import { EnviarSobresPendientesUseCase } from '../../application/dte/enviar-sobres-pendientes.use-case';
import { ConsultarVeredictosPendientesUseCase } from '../../application/dte/consultar-veredictos-pendientes.use-case';
import { EvaluarVencimientosUseCase } from '../../application/caf/evaluar-vencimientos.use-case';
import { FiscalTenantsPendientesQuery } from '../persistence/typeorm/fiscal-tenants-pendientes.query';
import { EnviarRcofDiarioService } from '../rcof/enviar-rcof-diario.service';
import { EvaluarFoliosPorAcabarseUseCase } from '../../application/caf/evaluar-folios-por-acabarse.use-case';
import { RevisarPedidosAutomaticosUseCase } from '../../application/caf/revisar-pedidos-automaticos.use-case';

/**
 * EL REPORTE DIARIO DE BOLETAS NO SALE SOLO.
 *
 * El SII dejó de exigirlo el 1 de agosto de 2022 (Res. Ex. 53/2022). Corría
 * por defecto en emisión propia, y el primer negocio real lo mandó cada hora
 * con su certificado, rechazado cada vez. Ahora solo corre si se enciende.
 */
describe('FiscalCronsService · el reporte diario de boletas', () => {
  const variables = ['FISCAL_MODO', 'FISCAL_RCOF_ENABLED'] as const;
  const antes: Partial<Record<(typeof variables)[number], string>> = {};

  beforeEach(() => {
    for (const nombre of variables) antes[nombre] = process.env[nombre];
    process.env.FISCAL_MODO = 'propio';
  });

  afterEach(() => {
    for (const nombre of variables) {
      if (antes[nombre] === undefined) delete process.env[nombre];
      else process.env[nombre] = antes[nombre];
    }
  });

  function armar() {
    const queDebenReportarConsumo = jest.fn().mockResolvedValue([]);
    const tenants = { queDebenReportarConsumo } as unknown as FiscalTenantsPendientesQuery;
    const crons = new FiscalCronsService(
      {} as EnviarSobresPendientesUseCase,
      {} as ConsultarVeredictosPendientesUseCase,
      {} as EvaluarVencimientosUseCase,
      tenants,
      {} as EnviarRcofDiarioService,
      {} as EvaluarFoliosPorAcabarseUseCase,
      {} as RevisarPedidosAutomaticosUseCase,
    );
    return { crons, queDebenReportarConsumo };
  }

  it('apagado por defecto, aunque el negocio emita en modo propio', async () => {
    delete process.env.FISCAL_RCOF_ENABLED;
    const { crons, queDebenReportarConsumo } = armar();

    await crons.manejarRcofDiario();

    expect(queDebenReportarConsumo).not.toHaveBeenCalled();
  });

  it('corre solo si se enciende a propósito con true', async () => {
    process.env.FISCAL_RCOF_ENABLED = 'true';
    const { crons, queDebenReportarConsumo } = armar();

    await crons.manejarRcofDiario();

    expect(queDebenReportarConsumo).toHaveBeenCalledTimes(1);
  });
});

/**
 * LA REVISIÓN DIARIA TAMBIÉN MIRA LOS FOLIOS (O5-RF3), y cada cosa con su propio
 * try: que falle una no se lleva la otra.
 */
describe('FiscalCronsService · la revisión diaria de vencimientos y folios', () => {
  const antes = process.env.FISCAL_VENCIMIENTOS_ENABLED;

  afterEach(() => {
    if (antes === undefined) delete process.env.FISCAL_VENCIMIENTOS_ENABLED;
    else process.env.FISCAL_VENCIMIENTOS_ENABLED = antes;
  });

  function armar(vencimientos: jest.Mock, folios: jest.Mock) {
    const tenants = { conVigenciasPorVencer: jest.fn().mockResolvedValue(['negocio-1', 'negocio-2']) };
    return new FiscalCronsService(
      {} as EnviarSobresPendientesUseCase,
      {} as ConsultarVeredictosPendientesUseCase,
      { execute: vencimientos } as unknown as EvaluarVencimientosUseCase,
      tenants as unknown as FiscalTenantsPendientesQuery,
      {} as EnviarRcofDiarioService,
      { execute: folios } as unknown as EvaluarFoliosPorAcabarseUseCase,
      {} as RevisarPedidosAutomaticosUseCase,
    );
  }

  it('evalúa los folios de cada negocio, aunque sus vencimientos fallen', async () => {
    delete process.env.FISCAL_VENCIMIENTOS_ENABLED;
    const vencimientos = jest.fn().mockRejectedValue(new Error('se cayó la base'));
    const folios = jest.fn().mockResolvedValue(undefined);

    await armar(vencimientos, folios).manejarVencimientos();

    expect(folios).toHaveBeenCalledTimes(2);
  });

  it('se apaga con el mismo interruptor que los vencimientos', async () => {
    process.env.FISCAL_VENCIMIENTOS_ENABLED = 'false';
    const folios = jest.fn();

    await armar(jest.fn(), folios).manejarVencimientos();

    expect(folios).not.toHaveBeenCalled();
  });
});

/**
 * EL PEDIDO AUTOMÁTICO DE FOLIOS CORRE SOLO CON EMISIÓN PROPIA, negocio por
 * negocio, y uno que falla no frena a los demás.
 */
describe('FiscalCronsService · el pedido automático de folios', () => {
  const variables = ['FISCAL_MODO', 'FOLIOS_A_MANO', 'FISCAL_PEDIDO_AUTOMATICO_ENABLED'] as const;
  const antes: Partial<Record<(typeof variables)[number], string>> = {};

  beforeEach(() => {
    for (const nombre of variables) antes[nombre] = process.env[nombre];
    process.env.FISCAL_MODO = 'propio';
    delete process.env.FOLIOS_A_MANO;
    delete process.env.FISCAL_PEDIDO_AUTOMATICO_ENABLED;
  });

  afterEach(() => {
    for (const nombre of variables) {
      if (antes[nombre] === undefined) delete process.env[nombre];
      else process.env[nombre] = antes[nombre];
    }
  });

  function armar(revisar: jest.Mock) {
    const conPedidoAutomaticoActivo = jest.fn().mockResolvedValue(['negocio-1', 'negocio-2']);
    const crons = new FiscalCronsService(
      {} as EnviarSobresPendientesUseCase,
      {} as ConsultarVeredictosPendientesUseCase,
      {} as EvaluarVencimientosUseCase,
      { conPedidoAutomaticoActivo } as unknown as FiscalTenantsPendientesQuery,
      {} as EnviarRcofDiarioService,
      {} as EvaluarFoliosPorAcabarseUseCase,
      { execute: revisar } as unknown as RevisarPedidosAutomaticosUseCase,
    );
    return { crons, conPedidoAutomaticoActivo };
  }

  it('revisa cada negocio, aunque el primero falle', async () => {
    const revisar = jest.fn().mockRejectedValueOnce(new Error('se cayó la base')).mockResolvedValue([]);

    await armar(revisar).crons.manejarPedidoAutomaticoDeFolios();

    expect(revisar).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['en modo simulado', { FISCAL_MODO: 'simulado' }],
    ['con SimpleAPI', { FISCAL_MODO: 'simpleapi' }],
    ['si los folios se cargan a mano', { FOLIOS_A_MANO: '1' }],
    ['si se apaga con su interruptor', { FISCAL_PEDIDO_AUTOMATICO_ENABLED: 'false' }],
  ])('no corre %s', async (_caso, entorno) => {
    Object.assign(process.env, entorno);
    const { crons, conPedidoAutomaticoActivo } = armar(jest.fn());

    await crons.manejarPedidoAutomaticoDeFolios();

    expect(conPedidoAutomaticoActivo).not.toHaveBeenCalled();
  });
});
