import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventPublisher } from '@shared/application/event-publisher';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CafRepository } from '../../domain/repositories/caf.repository';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { SobreEnvioRepository } from '../../domain/repositories/sobre-envio.repository';
import { EmisorDtePort } from '../../domain/ports/emisor-dte.port';
import { ProveedorFoliosPort } from '../../domain/ports/proveedor-folios.port';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { LocalActivoPort } from '../../domain/ports/local-activo.port';
import { EmisorConLocalAdapter } from '../sii/emisor-con-local.adapter';
import { TenancyLocalActivoAdapter } from '../adapters/tenancy-local-activo.adapter';
import { TenancyModule } from '@modules/tenancy/infrastructure/nest/tenancy.module';
import { AlmacenFirmaPort } from '../../domain/ports/almacen-firma.port';

// in-memory: quedan disponibles para tests (los specs los instancian directo con
// `new`); el módulo Nest real usa los adapters TypeORM (Track F3).
import { CafOrmEntity } from '../persistence/typeorm/caf.orm-entity';
import { DocumentoTributarioOrmEntity } from '../persistence/typeorm/documento-tributario.orm-entity';
import { CertificadoDigitalOrmEntity } from '../persistence/typeorm/certificado-digital.orm-entity';
import { SobreEnvioOrmEntity } from '../persistence/typeorm/sobre-envio.orm-entity';
import { RcofEnvioOrmEntity } from '../persistence/typeorm/rcof-envio.orm-entity';
import { RcofEnvioRepository } from '../../domain/repositories/rcof-envio.repository';
import { TypeOrmRcofEnvioRepository } from '../persistence/typeorm/typeorm-rcof-envio.repository';
import { DteRecibidoOrmEntity } from '../persistence/typeorm/dte-recibido.orm-entity';
import { DteRecibidoRepository } from '../../domain/repositories/dte-recibido.repository';
import { TypeOrmDteRecibidoRepository } from '../persistence/typeorm/typeorm-dte-recibido.repository';
import { CasillaDeIntercambioPort } from '../../domain/ports/casilla-de-intercambio.port';
import { CasillaImapAdapter } from '../sii/casilla-imap.adapter';
import { ResponderIntercambioService } from '../intercambio/responder-intercambio.service';
import { DecidirDteRecibidoService } from '../intercambio/decidir-dte-recibido.service';
import { FiscalIntercambioController } from '../http/fiscal-intercambio.controller';
import { EnviarRcofDiarioService } from '../rcof/enviar-rcof-diario.service';
import { FolioAnuladoOrmEntity } from '../persistence/typeorm/folio-anulado.orm-entity';
import { FolioAnuladoRepository } from '../../domain/repositories/folio-anulado.repository';
import { TypeOrmFolioAnuladoRepository } from '../persistence/typeorm/typeorm-folio-anulado.repository';
import { ReemitirDteUseCase } from '../../application/dte/reemitir-dte.use-case';
import { TypeOrmCafRepository } from '../persistence/typeorm/typeorm-caf.repository';
import { TypeOrmDocumentoTributarioRepository } from '../persistence/typeorm/typeorm-documento-tributario.repository';
import { TypeOrmCertificadoRepository } from '../persistence/typeorm/typeorm-certificado.repository';
import { TypeOrmSobreEnvioRepository } from '../persistence/typeorm/typeorm-sobre-envio.repository';
import { FiscalTenantsPendientesQuery } from '../persistence/typeorm/fiscal-tenants-pendientes.query';
import { BoletaPublicaQuery } from '../persistence/typeorm/boleta-publica.query';
import { FoliosPorOrigenQuery } from '../persistence/typeorm/folios-por-origen.query';
import { EstadoDeLasBoletasQuery } from '../persistence/typeorm/estado-de-las-boletas.query';
import { VentasSinBoletaPort } from '../../domain/ports/ventas-sin-boleta.port';
import { BuzonVentasSinBoletaAdapter } from '../adapters/buzon-ventas-sin-boleta.adapter';
import { EmitirVentasSinBoletaUseCase } from '../../application/dte/emitir-ventas-sin-boleta.use-case';
import { BoletasDelNegocioController } from '../http/boletas-del-negocio.controller';
import { BoletaPublicaController } from '../http/boleta-publica.controller';

import { SimpleApiConfig } from '../sii/simple-api.config';
import { SimpleApiDteAdapter } from '../sii/simple-api-dte.adapter';
import { SimpleApiFoliosAdapter } from '../sii/simple-api-folios.adapter';
import { EmisorEnvAdapter } from '../sii/emisor-env.adapter';
import { EmisorPropioDteAdapter } from '../sii/emisor-propio-dte.adapter';
import { FoliosManualesAdapter } from '../sii/folios-manuales.adapter';
import { FoliosPropiosAdapter } from '../sii/folios-propios.adapter';

import { MockSimpleApiEmisorDteAdapter } from '../sii/mock-simple-api-emisor-dte.adapter';
import { SimuladorFoliosAdapter } from '../sii/simulador-folios.adapter';
import { EmisorFijoAdapter } from '../sii/emisor-fijo.adapter';
import { AlmacenFirmaSimuladoAdapter } from '../sii/almacen-firma-simulado.adapter';
import { AlmacenFirmaBovedaAdapter } from '../sii/almacen-firma-boveda.adapter';
import { BovedaDeFirmaPort } from '../../domain/ports/boveda-de-firma.port';
import { TypeOrmBovedaDeFirmaRepository } from '../persistence/typeorm/typeorm-boveda-de-firma.repository';

import { EmitirDteParaVentaUseCase } from '../../application/dte/emitir-dte-para-venta.use-case';
import { FoliosDeLaCajaRepository } from '../../domain/repositories/folios-de-la-caja.repository';
import { TypeOrmFoliosDeLaCajaRepository } from '../persistence/typeorm/typeorm-folios-de-la-caja.repository';
import { FolioDeLaCajaOrmEntity } from '../persistence/typeorm/folio-de-la-caja.orm-entity';
import { ApartarFoliosParaLaCajaUseCase } from '../../application/caf/apartar-folios-para-la-caja.use-case';
import { VerFoliosDeLaCajaUseCase } from '../../application/caf/ver-folios-de-la-caja.use-case';
import { AnotarFolioDeLaCajaUseCase } from '../../application/caf/anotar-folio-de-la-caja.use-case';
import { FoliosDeLaCajaController } from '../http/folios-de-la-caja.controller';
import { CajasInstaladasController } from '../http/cajas-instaladas.controller';
import { VerCajasInstaladasUseCase } from '../../application/caf/ver-cajas-instaladas.use-case';
import { AnularFoliosDeLaCajaUseCase } from '../../application/caf/anular-folios-de-la-caja.use-case';
import { ClaveDeAdminPort } from '../../domain/ports/clave-de-admin.port';
import { IdentidadClaveDeAdminAdapter } from '../adapters/identidad-clave-de-admin.adapter';
import { VerificarClaveDeAdminUseCase } from '@modules/identidad/application/usuario/verificar-clave-de-admin.use-case';
import { ReconsultarSobreUseCase } from '../../application/dte/reconsultar-sobre.use-case';
import { ResolverSobreEnDudaUseCase } from '../../application/dte/resolver-sobre-en-duda.use-case';
import { ConsultarDtePorOrigenUseCase } from '../../application/dte/consultar-dte-por-origen.use-case';
import { SolicitarCafUseCase } from '../../application/caf/solicitar-caf.use-case';
import { RegistrarCertificadoUseCase } from '../../application/certificado/registrar-certificado.use-case';
import { ConsultarFoliosUseCase } from '../../application/caf/consultar-folios.use-case';
import { ConsultarVeredictosPendientesUseCase, politicaConsultaDesdeEnv } from '../../application/dte/consultar-veredictos-pendientes.use-case';
import { EnviarSobresPendientesUseCase, politicaSobresDesdeEnv } from '../../application/dte/enviar-sobres-pendientes.use-case';
import { EvaluarVencimientosUseCase } from '../../application/caf/evaluar-vencimientos.use-case';
import { ObtenerXmlDteUseCase } from '../../application/dte/obtener-xml-dte.use-case';
import { ObtenerPdfDteUseCase } from '../../application/dte/obtener-pdf-dte.use-case';
import { ObtenerTimbreDteUseCase } from '../../application/dte/obtener-timbre-dte.use-case';
import { CargarCafManualUseCase } from '../../application/caf/cargar-caf-manual.use-case';
import { FirmaDelSiiEnLosFolios } from '../sii/firma-del-sii-en-los-folios';
import { IdentidadDelNegocioPort } from '../../domain/ports/identidad-del-negocio.port';
import { IdentidadTenancyAdapter } from '../sii/identidad-tenancy.adapter';
import { RegistrarCertificadoDesdeArchivoUseCase } from '../../application/certificado/registrar-certificado-desde-archivo.use-case';
import { ConsultarCertificadoUseCase } from '../../application/certificado/consultar-certificado.use-case';

import { ComprobanteEmitidoHandler } from '../events/comprobante-emitido.handler';
import { GuiaDeDespachoHandler } from '../events/guia-de-despacho.handler';
import { GuiaDeDespachoController } from '../http/guia-de-despacho.controller';
import { LibroDeGuiasController } from '../http/libro-de-guias.controller';
import { ArmarLibroDeGuiasUseCase } from '../../application/dte/armar-libro-de-guias.use-case';
import { GuiasDelPeriodoPort } from '../../domain/ports/guias-del-periodo.port';
import { GuiasDelPeriodoQuery } from '../persistence/typeorm/guias-del-periodo.query';
import { ArchivoDelLibroDeGuiasPort } from '../../domain/ports/archivo-del-libro-de-guias.port';
import { ArchivoDelLibroDeGuiasAdapter } from '../sii/archivo-del-libro-de-guias.adapter';
import { EmitirGuiaDeDespachoUseCase } from '../../application/dte/emitir-guia-de-despacho.use-case';
import { ConsultarGuiaElectronicaUseCase } from '../../application/dte/consultar-guia-electronica.use-case';
import { ReceptorDeLaGuiaPort } from '../../domain/ports/receptor-de-la-guia.port';
import { ClientesReceptorDeLaGuiaAdapter } from '../adapters/clientes-receptor-de-la-guia.adapter';
import { ExencionDeLosProductosPort } from '../../domain/ports/exencion-de-los-productos.port';
import { CatalogoExencionDeLosProductosAdapter } from '../adapters/catalogo-exencion-de-los-productos.adapter';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { CatalogoModule } from '@modules/catalogo/infrastructure/nest/catalogo.module';
import { ConsultarDatosFiscalesClienteUseCase } from '@modules/clientes/application/consultar-datos-fiscales-cliente.use-case';
import { VentaAnuladaHandler } from '../events/venta-anulada.handler';
import { EmisionDelNegocioPort } from '../../domain/ports/emision-del-negocio.port';
import { TenancyEmisionDelNegocioAdapter } from '../adapters/tenancy-emision-del-negocio.adapter';
import { DteController } from '../http/dte.controller';
import { EmisorController } from '../http/emisor.controller';
import { EmisorRepository } from '../../domain/repositories/emisor.repository';
import { TypeOrmEmisorRepository } from '../persistence/typeorm/typeorm-emisor.repository';
import { EmisorFiscalOrmEntity } from '../persistence/typeorm/emisor-fiscal.orm-entity';
import { EmisorTenantAdapter } from '../sii/emisor-tenant.adapter';
import { ConsultarEmisorUseCase } from '../../application/emisor/consultar-emisor.use-case';
import { GuardarEmisorUseCase } from '../../application/emisor/guardar-emisor.use-case';
import { FiscalAdminController } from '../http/fiscal-admin.controller';
import { FiscalProcesosController } from '../http/fiscal-procesos.controller';
import { FiscalCronsService } from '../events/fiscal-crons.service';
import { AmbienteDeEmisionPort } from '../../domain/ports/ambiente-de-emision.port';
import { AmbienteDeEmisionAdapter } from '../sii/ambiente-de-emision.adapter';
import { DataSource } from 'typeorm';
import { getDataSourceToken } from '@nestjs/typeorm';
import { ConsultarPreparacionFiscalUseCase } from '../../application/preparacion/consultar-preparacion-fiscal.use-case';
import { PreparacionFiscalController } from '../http/preparacion-fiscal.controller';
import { CertificacionDeBoletaRepository } from '../../domain/repositories/certificacion-de-boleta.repository';
import { TypeOrmCertificacionDeBoletaRepository } from '../persistence/typeorm/typeorm-certificacion-de-boleta.repository';
import { SetDePruebasPort } from '../../domain/ports/set-de-pruebas.port';
import { SetDePruebasBoletaAdapter } from '../sii/propio/set-de-pruebas-boleta.adapter';
import { SetDePruebasSimuladoAdapter } from '../sii/set-de-pruebas-simulado.adapter';
import {
  ConsultarCertificacionUseCase,
  ListarCertificacionesUseCase,
  PreparacionParaElSet,
} from '../../application/certificacion/consultar-certificacion.use-case';
import {
  DesmarcarPasoDeCertificacionUseCase,
  MarcarPasoDeCertificacionUseCase,
  ResponderSistemaGratuitoUseCase,
} from '../../application/certificacion/marcar-pasos.use-case';
import {
  CargarFoliosDePruebaUseCase,
  ConsultarEstadoDelSetUseCase,
  EmitirSetDePruebasUseCase,
  EnviarReporteDelSetUseCase,
} from '../../application/certificacion/set-de-pruebas.use-case';
import { CertificacionController } from '../http/certificacion.controller';
import { CertificacionesPlataformaController } from '../http/certificaciones-plataforma.controller';
import { PreparacionFiscalPort } from '@modules/tenancy/domain/ports/preparacion-fiscal.port';
import { TenancyPreparacionFiscalAdapter } from '../adapters/tenancy-preparacion-fiscal.adapter';
import { AvisoDeFoliosOrmEntity } from '../persistence/typeorm/aviso-de-folios.orm-entity';
import { AvisoDeFoliosRepository } from '../../domain/repositories/aviso-de-folios.repository';
import { TypeOrmAvisoDeFoliosRepository } from '../persistence/typeorm/typeorm-aviso-de-folios.repository';
import { ConsumoDeFoliosPort } from '../../domain/ports/consumo-de-folios.port';
import { ConsumoDeFoliosQuery } from '../persistence/typeorm/consumo-de-folios.query';
import { EvaluarFoliosPorAcabarseUseCase } from '../../application/caf/evaluar-folios-por-acabarse.use-case';
import { PedidoAutomaticoDeFoliosOrmEntity } from '../persistence/typeorm/pedido-automatico-de-folios.orm-entity';
import { PedidoAutomaticoDeFoliosRepository } from '../../domain/repositories/pedido-automatico-de-folios.repository';
import { TypeOrmPedidoAutomaticoDeFoliosRepository } from '../persistence/typeorm/typeorm-pedido-automatico-de-folios.repository';
import { ConfigurarPedidoAutomaticoUseCase } from '../../application/caf/configurar-pedido-automatico.use-case';
import { VerPedidosAutomaticosUseCase } from '../../application/caf/ver-pedidos-automaticos.use-case';
import { RevisarPedidosAutomaticosUseCase } from '../../application/caf/revisar-pedidos-automaticos.use-case';
import { PedidoAutomaticoController } from '../http/pedido-automatico.controller';
import { CorreoPort } from '@shared/application/correo.port';
import { IdentidadModule } from '@modules/identidad/infrastructure/nest/identidad.module';
import { ClientesModule } from '@modules/clientes/infrastructure/nest/clientes.module';
import { ClienteRepository } from '@modules/clientes/domain/repositories/cliente.repository';
import { EnvioAlReceptorOrmEntity } from '../persistence/typeorm/envio-al-receptor.orm-entity';
import { EnvioAlReceptorRepository } from '../../domain/repositories/envio-al-receptor.repository';
import { TypeOrmEnvioAlReceptorRepository } from '../persistence/typeorm/typeorm-envio-al-receptor.repository';
import { CorreoDelReceptorPort } from '../../domain/ports/correo-del-receptor.port';
import { ClientesCorreoDelReceptorAdapter } from '../adapters/clientes-correo-del-receptor.adapter';
import { PaqueteParaElReceptorPort } from '../../domain/ports/paquete-para-el-receptor.port';
import {
  PaqueteParaElReceptorAdapter,
  PaqueteParaElReceptorSimulado,
} from '../sii/paquete-para-el-receptor.adapter';
import { EnviarDteAlReceptorUseCase } from '../../application/dte/enviar-dte-al-receptor.use-case';
import { DteAceptadoAlClienteHandler } from '../events/dte-aceptado-al-cliente.handler';

@Module({
  imports: [
    TypeOrmModule.forFeature([CafOrmEntity, DocumentoTributarioOrmEntity, CertificadoDigitalOrmEntity, SobreEnvioOrmEntity, EmisorFiscalOrmEntity, RcofEnvioOrmEntity, FolioAnuladoOrmEntity, AvisoDeFoliosOrmEntity, DteRecibidoOrmEntity, PedidoAutomaticoDeFoliosOrmEntity, EnvioAlReceptorOrmEntity, FolioDeLaCajaOrmEntity]),
    // Para el código de sucursal del SII del local desde el que se emite. Con
    // referencia diferida porque tenancy también le pregunta a fiscal si hay
    // con qué emitir antes de encender la emisión (`PreparacionFiscalPort`).
    forwardRef(() => TenancyModule),
    // Para mandarle al cliente su factura: el correo lo cablea identidad, y la
    // casilla del cliente sale de su ficha en clientes.
    IdentidadModule,
    ClientesModule,
    // Para saber qué productos de una guía de despacho van sin IVA.
    CatalogoModule,
  ],
  controllers: [DteController, EmisorController, FiscalAdminController, FiscalProcesosController, BoletaPublicaController, PreparacionFiscalController, CertificacionController, CertificacionesPlataformaController, PedidoAutomaticoController, BoletasDelNegocioController, GuiaDeDespachoController, LibroDeGuiasController, FoliosDeLaCajaController, CajasInstaladasController, FiscalIntercambioController],
  providers: [
    SimpleApiConfig,
    { provide: LocalActivoPort, useClass: TenancyLocalActivoAdapter },
    { provide: AmbienteDeEmisionPort, useClass: AmbienteDeEmisionAdapter },
    {
      provide: CafRepository,
      useFactory: (ds: DataSource, a: AmbienteDeEmisionPort) => new TypeOrmCafRepository(ds, a),
      inject: [getDataSourceToken(), AmbienteDeEmisionPort],
    },
    { provide: DocumentoTributarioRepository, useClass: TypeOrmDocumentoTributarioRepository },
    // --- Los folios que se aparta la caja instalada para vender sin internet ---
    { provide: FoliosDeLaCajaRepository, useClass: TypeOrmFoliosDeLaCajaRepository },
    {
      provide: ApartarFoliosParaLaCajaUseCase,
      useFactory: (f: FoliosDeLaCajaRepository, e: EmisionDelNegocioPort, em: DatosEmisorPort) =>
        new ApartarFoliosParaLaCajaUseCase(f, e, em),
      inject: [FoliosDeLaCajaRepository, EmisionDelNegocioPort, DatosEmisorPort],
    },
    {
      provide: VerFoliosDeLaCajaUseCase,
      useFactory: (f: FoliosDeLaCajaRepository) => new VerFoliosDeLaCajaUseCase(f),
      inject: [FoliosDeLaCajaRepository],
    },
    {
      provide: ClaveDeAdminPort,
      useFactory: (v: VerificarClaveDeAdminUseCase) => new IdentidadClaveDeAdminAdapter(v),
      inject: [VerificarClaveDeAdminUseCase],
    },
    {
      provide: VerCajasInstaladasUseCase,
      useFactory: (f: FoliosDeLaCajaRepository) => new VerCajasInstaladasUseCase(f),
      inject: [FoliosDeLaCajaRepository],
    },
    {
      provide: AnularFoliosDeLaCajaUseCase,
      useFactory: (f: FoliosDeLaCajaRepository, c: ClaveDeAdminPort) => new AnularFoliosDeLaCajaUseCase(f, c),
      inject: [FoliosDeLaCajaRepository, ClaveDeAdminPort],
    },
    {
      provide: AnotarFolioDeLaCajaUseCase,
      useFactory: (f: FoliosDeLaCajaRepository, d: DocumentoTributarioRepository) => new AnotarFolioDeLaCajaUseCase(f, d),
      inject: [FoliosDeLaCajaRepository, DocumentoTributarioRepository],
    },
    { provide: CertificadoRepository, useClass: TypeOrmCertificadoRepository },
    { provide: EmisorRepository, useClass: TypeOrmEmisorRepository },
    { provide: SobreEnvioRepository, useClass: TypeOrmSobreEnvioRepository },
    FiscalTenantsPendientesQuery,
    BoletaPublicaQuery,
    FoliosPorOrigenQuery,
    EstadoDeLasBoletasQuery,
    { provide: VentasSinBoletaPort, useClass: BuzonVentasSinBoletaAdapter },
    {
      provide: EmitirVentasSinBoletaUseCase,
      useFactory: (v: VentasSinBoletaPort, c: CafRepository) => new EmitirVentasSinBoletaUseCase(v, c),
      inject: [VentasSinBoletaPort, CafRepository],
    },

    {
      // Tres modos, tres canales: `simpleapi` emite por el intermediario,
      // `propio` habla directo con el SII con las piezas de `sii/propio`, y
      // cualquier otro valor es SIMULADO (nada sale a la red; lo usan los tests
      // y toda instalación que todavía no emite).
      provide: EmisorDtePort,
      useFactory: (config: SimpleApiConfig, ambiente: AmbienteDeEmisionPort) => {
        if (process.env.FISCAL_MODO === 'simpleapi') return new SimpleApiDteAdapter(config);
        if (process.env.FISCAL_MODO === 'propio') return new EmisorPropioDteAdapter(ambiente);
        return new MockSimpleApiEmisorDteAdapter();
      },
      inject: [SimpleApiConfig, AmbienteDeEmisionPort],
    },
    {
      provide: ProveedorFoliosPort,
      useFactory: (
        config: SimpleApiConfig,
        af: AlmacenFirmaPort,
        de: DatosEmisorPort,
        ce: CertificadoRepository,
        ae: AmbienteDeEmisionPort,
      ) => {
        if (process.env.FISCAL_MODO === 'simpleapi') return new SimpleApiFoliosAdapter(config, af, de, ce);
        // En propio los folios se le piden al SII con el certificado del
        // contribuyente, que es lo mismo que hace el proveedor que cobra por
        // hacerlo. Queda la carga a mano para quien prefiera bajar el CAF del
        // sitio del SII, con `FOLIOS_A_MANO=1`.
        //
        // El simulador acá sería un desastre silencioso: inventa folios que el
        // SII no reconoce, y eso en emisión real es un problema tributario
        // del cliente, no un bug nuestro.
        if (process.env.FISCAL_MODO === 'propio') {
          return process.env.FOLIOS_A_MANO === '1'
            ? new FoliosManualesAdapter()
            : new FoliosPropiosAdapter(af, de, ce, ae);
        }
        return new SimuladorFoliosAdapter();
      },
      inject: [
        SimpleApiConfig,
        AlmacenFirmaPort,
        DatosEmisorPort,
        CertificadoRepository,
        AmbienteDeEmisionPort,
      ],
    },
    {
      // §9.2: el emisor sale de los datos del TENANT. Si el tenant todavía no
      // los cargó, cae al comportamiento anterior (env en simpleapi, fijo en
      // simulado) para no dejar sin emitir a las instalaciones de un solo
      // contribuyente que ya venían andando.
      // Encima va el local: quién emite (RUT de la empresa) y desde dónde
      // (código de sucursal del SII) son dos preguntas distintas.
      provide: DatosEmisorPort,
      useFactory: (emisores: EmisorRepository, local: LocalActivoPort) =>
        new EmisorConLocalAdapter(
          new EmisorTenantAdapter(
            emisores,
            // En los dos modos REALES el fallback son los datos del env (la
            // instalación de un solo contribuyente); el fijo es solo para el
            // simulado, porque sus datos son de mentira.
            process.env.FISCAL_MODO === 'simpleapi' || process.env.FISCAL_MODO === 'propio'
              ? new EmisorEnvAdapter()
              : new EmisorFijoAdapter(),
          ),
          local,
        ),
      inject: [EmisorRepository, LocalActivoPort],
    },
    {
      provide: ConsultarEmisorUseCase,
      useFactory: (e: EmisorRepository) => new ConsultarEmisorUseCase(e),
      inject: [EmisorRepository],
    },
    {
      provide: GuardarEmisorUseCase,
      useFactory: (e: EmisorRepository, a: AmbienteDeEmisionPort, n: EmisionDelNegocioPort) =>
        new GuardarEmisorUseCase(e, a, n),
      inject: [EmisorRepository, AmbienteDeEmisionPort, EmisionDelNegocioPort],
    },
    {
      /**
       * LA BÓVEDA DEL NEGOCIO: el certificado de cada uno, cifrado, en su fila.
       *
       * La de memoria (`InMemoryBovedaDeFirmaRepository`) queda para los specs,
       * igual que el resto de los repositorios in-memory de este módulo.
       */
      provide: BovedaDeFirmaPort,
      useClass: TypeOrmBovedaDeFirmaRepository,
    },
    {
      /**
       * De dónde sale la firma al emitir: de la bóveda del negocio que emite, y
       * de ningún otro lado. Antes salía de una variable del servidor, que es
       * una sola: con más de un cliente les habría firmado a todos con el
       * certificado de uno.
       */
      provide: AlmacenFirmaPort,
      useFactory: (b: BovedaDeFirmaPort) =>
        process.env.FISCAL_MODO === 'simpleapi' || process.env.FISCAL_MODO === 'propio'
          ? new AlmacenFirmaBovedaAdapter(b)
          : new AlmacenFirmaSimuladoAdapter(),
      inject: [BovedaDeFirmaPort],
    },

    {
      provide: EmitirDteParaVentaUseCase,
      useFactory: (
        c: CafRepository,
        d: DocumentoTributarioRepository,
        p: EventPublisher,
        em: DatosEmisorPort,
        fc: FoliosDeLaCajaRepository,
      ) => new EmitirDteParaVentaUseCase(c, d, p, em, fc),
      inject: [CafRepository, DocumentoTributarioRepository, EventPublisher, DatosEmisorPort, FoliosDeLaCajaRepository],
    },
    // LA GUÍA DE DESPACHO ELECTRÓNICA (24-10-2026): del despacho y del traspaso,
    // con el mismo folio, timbre, firma y envío que la factura.
    {
      provide: ReceptorDeLaGuiaPort,
      useFactory: (c: ConsultarDatosFiscalesClienteUseCase) => new ClientesReceptorDeLaGuiaAdapter(c),
      inject: [ConsultarDatosFiscalesClienteUseCase],
    },
    {
      provide: ExencionDeLosProductosPort,
      useFactory: (p: ProductoRepository) => new CatalogoExencionDeLosProductosAdapter(p),
      inject: [ProductoRepository],
    },
    {
      provide: EmitirGuiaDeDespachoUseCase,
      useFactory: (
        e: EmitirDteParaVentaUseCase,
        c: CafRepository,
        em: DatosEmisorPort,
        r: ReceptorDeLaGuiaPort,
        n: EmisionDelNegocioPort,
        x: ExencionDeLosProductosPort,
      ) => new EmitirGuiaDeDespachoUseCase(e, c, em, r, n, x),
      inject: [EmitirDteParaVentaUseCase, CafRepository, DatosEmisorPort, ReceptorDeLaGuiaPort, EmisionDelNegocioPort, ExencionDeLosProductosPort],
    },
    {
      provide: ConsultarGuiaElectronicaUseCase,
      useFactory: (c: CafRepository, n: EmisionDelNegocioPort) => new ConsultarGuiaElectronicaUseCase(c, n),
      inject: [CafRepository, EmisionDelNegocioPort],
    },
    // EL LIBRO DE GUÍAS del mes, para entregarlo al SII cuando lo pida.
    { provide: GuiasDelPeriodoPort, useClass: GuiasDelPeriodoQuery },
    {
      provide: ArchivoDelLibroDeGuiasPort,
      useFactory: (c: CertificadoRepository, a: AlmacenFirmaPort) =>
        new ArchivoDelLibroDeGuiasAdapter(
          c,
          a,
          process.env.FISCAL_MODO === 'simpleapi' || process.env.FISCAL_MODO === 'propio',
        ),
      inject: [CertificadoRepository, AlmacenFirmaPort],
    },
    {
      provide: ArmarLibroDeGuiasUseCase,
      useFactory: (e: DatosEmisorPort, g: GuiasDelPeriodoPort, a: ArchivoDelLibroDeGuiasPort) =>
        new ArmarLibroDeGuiasUseCase(e, g, a),
      inject: [DatosEmisorPort, GuiasDelPeriodoPort, ArchivoDelLibroDeGuiasPort],
    },
    {
      provide: GuiaDeDespachoHandler,
      useFactory: (b: DomainEventBus, g: EmitirGuiaDeDespachoUseCase) => new GuiaDeDespachoHandler(b, g),
      inject: [DomainEventBus, EmitirGuiaDeDespachoUseCase],
    },
    {
      provide: EnviarSobresPendientesUseCase,
      useFactory: (
        d: DocumentoTributarioRepository,
        s: SobreEnvioRepository,
        c: CafRepository,
        ce: CertificadoRepository,
        af: AlmacenFirmaPort,
        e: EmisorDtePort,
        p: EventPublisher,
      ) => new EnviarSobresPendientesUseCase(d, s, c, ce, af, e, p, politicaSobresDesdeEnv()),
      inject: [DocumentoTributarioRepository, SobreEnvioRepository, CafRepository, CertificadoRepository, AlmacenFirmaPort, EmisorDtePort, EventPublisher],
    },
    {
      provide: ConsultarDtePorOrigenUseCase,
      useFactory: (d: DocumentoTributarioRepository, a: FolioAnuladoRepository) => new ConsultarDtePorOrigenUseCase(d, a),
      inject: [DocumentoTributarioRepository, FolioAnuladoRepository],
    },
    {
      provide: SolicitarCafUseCase,
      useFactory: (p: ProveedorFoliosPort, c: CafRepository) => new SolicitarCafUseCase(p, c),
      inject: [ProveedorFoliosPort, CafRepository],
    },
    {
      provide: RegistrarCertificadoUseCase,
      useFactory: (c: CertificadoRepository) => new RegistrarCertificadoUseCase(c),
      inject: [CertificadoRepository],
    },
    {
      provide: ConsultarFoliosUseCase,
      useFactory: (c: CafRepository) => new ConsultarFoliosUseCase(c),
      inject: [CafRepository],
    },
    {
      provide: ConsultarVeredictosPendientesUseCase,
      useFactory: (s: SobreEnvioRepository, d: DocumentoTributarioRepository, e: EmisorDtePort, p: EventPublisher, ce: CertificadoRepository, af: AlmacenFirmaPort) =>
        new ConsultarVeredictosPendientesUseCase(s, d, e, p, ce, af, politicaConsultaDesdeEnv()),
      inject: [SobreEnvioRepository, DocumentoTributarioRepository, EmisorDtePort, EventPublisher, CertificadoRepository, AlmacenFirmaPort],
    },
    {
      provide: ReconsultarSobreUseCase,
      useFactory: (s: SobreEnvioRepository) => new ReconsultarSobreUseCase(s),
      inject: [SobreEnvioRepository],
    },
    {
      // La salida humana del sobre que quedó en duda: alguien le pregunta al
      // SII y dice si llegó o no. El sistema no lo resuelve solo a propósito.
      provide: ResolverSobreEnDudaUseCase,
      useFactory: (s: SobreEnvioRepository, d: DocumentoTributarioRepository, p: EventPublisher) =>
        new ResolverSobreEnDudaUseCase(s, d, p),
      inject: [SobreEnvioRepository, DocumentoTributarioRepository, EventPublisher],
    },
    {
      provide: EvaluarVencimientosUseCase,
      useFactory: (
        c: CafRepository,
        ce: CertificadoRepository,
        p: EventPublisher,
        n: EmisionDelNegocioPort,
        b: BovedaDeFirmaPort,
      ) => new EvaluarVencimientosUseCase(c, ce, p, n, b),
      inject: [CafRepository, CertificadoRepository, EventPublisher, EmisionDelNegocioPort, BovedaDeFirmaPort],
    },
    // O5-RF3: el aviso de folios por acabarse. Lee los CAF y lo avisado va a su
    // propia tabla: nunca escribe `cafs`.
    { provide: AvisoDeFoliosRepository, useClass: TypeOrmAvisoDeFoliosRepository },
    { provide: ConsumoDeFoliosPort, useClass: ConsumoDeFoliosQuery },
    {
      provide: EvaluarFoliosPorAcabarseUseCase,
      useFactory: (c: CafRepository, co: ConsumoDeFoliosPort, a: AvisoDeFoliosRepository, p: EventPublisher) =>
        new EvaluarFoliosPorAcabarseUseCase(c, co, a, p),
      inject: [CafRepository, ConsumoDeFoliosPort, AvisoDeFoliosRepository, EventPublisher],
    },
    // El pedido automático de folios: el sistema le pide folios al SII solo,
    // con la cantidad y la frecuencia que eligió el dueño. Pide por el mismo
    // camino que el botón (`SolicitarCafUseCase`).
    { provide: PedidoAutomaticoDeFoliosRepository, useClass: TypeOrmPedidoAutomaticoDeFoliosRepository },
    {
      provide: ConfigurarPedidoAutomaticoUseCase,
      useFactory: (p: PedidoAutomaticoDeFoliosRepository) => new ConfigurarPedidoAutomaticoUseCase(p),
      inject: [PedidoAutomaticoDeFoliosRepository],
    },
    {
      provide: VerPedidosAutomaticosUseCase,
      useFactory: (p: PedidoAutomaticoDeFoliosRepository, c: CafRepository, co: ConsumoDeFoliosPort) =>
        new VerPedidosAutomaticosUseCase(p, c, co),
      inject: [PedidoAutomaticoDeFoliosRepository, CafRepository, ConsumoDeFoliosPort],
    },
    {
      provide: RevisarPedidosAutomaticosUseCase,
      useFactory: (
        p: PedidoAutomaticoDeFoliosRepository,
        c: CafRepository,
        co: ConsumoDeFoliosPort,
        e: EmisionDelNegocioPort,
        ce: CertificadoRepository,
        s: SolicitarCafUseCase,
        pu: EventPublisher,
      ) => new RevisarPedidosAutomaticosUseCase(p, c, co, e, ce, s, pu),
      inject: [
        PedidoAutomaticoDeFoliosRepository,
        CafRepository,
        ConsumoDeFoliosPort,
        EmisionDelNegocioPort,
        CertificadoRepository,
        SolicitarCafUseCase,
        EventPublisher,
      ],
    },
    {
      provide: ObtenerXmlDteUseCase,
      useFactory: (d: DocumentoTributarioRepository) => new ObtenerXmlDteUseCase(d),
      inject: [DocumentoTributarioRepository],
    },
    {
      provide: ObtenerTimbreDteUseCase,
      useFactory: (d: DocumentoTributarioRepository) => new ObtenerTimbreDteUseCase(d),
      inject: [DocumentoTributarioRepository],
    },
    {
      provide: ObtenerPdfDteUseCase,
      useFactory: (d: DocumentoTributarioRepository, e: EmisorDtePort, ce: CertificadoRepository, af: AlmacenFirmaPort) => 
        new ObtenerPdfDteUseCase(d, e, ce, af),
      inject: [DocumentoTributarioRepository, EmisorDtePort, CertificadoRepository, AlmacenFirmaPort],
    },
    // El CAF viene firmado por el SII y dice de qué RUT son los folios: al
    // subirlo, ese dato confirma la identidad del negocio.
    { provide: IdentidadDelNegocioPort, useClass: IdentidadTenancyAdapter },
    // El certificado se lee del archivo: el comerciante ya no copia a mano su
    // número de serie ni su fecha de vencimiento.
    {
      provide: RegistrarCertificadoDesdeArchivoUseCase,
      // Con los pedidos: cargar el certificado enciende el pedido automático
      // de boletas del negocio que no lo tenía decidido.
      useFactory: (
        c: CertificadoRepository,
        i: IdentidadDelNegocioPort,
        b: BovedaDeFirmaPort,
        p: PedidoAutomaticoDeFoliosRepository,
      ) => new RegistrarCertificadoDesdeArchivoUseCase(c, i, b, p),
      inject: [CertificadoRepository, IdentidadDelNegocioPort, BovedaDeFirmaPort, PedidoAutomaticoDeFoliosRepository],
    },
    // Y para poder mostrarlo después, que es lo que faltaba: la pantalla solo
    // sabía subir el certificado, nunca preguntar por el que ya estaba.
    {
      provide: ConsultarCertificadoUseCase,
      useFactory: (c: CertificadoRepository, b: BovedaDeFirmaPort) => new ConsultarCertificadoUseCase(c, b),
      inject: [CertificadoRepository, BovedaDeFirmaPort],
    },
    {
      provide: CargarCafManualUseCase,
      useFactory: (
        c: CafRepository,
        a: AmbienteDeEmisionPort,
        e: DatosEmisorPort,
        i: IdentidadDelNegocioPort,
        d: DocumentoTributarioRepository,
      ) =>
        new CargarCafManualUseCase(
          c,
          a,
          e,
          i,
          d,
          // LA FIRMA DEL SII SE REVISA SOLO EMITIENDO DE VERDAD. En simulado los
          // folios nunca llegan al SII, y la demo y las pruebas cargan archivos
          // armados acá que el SII no firmó.
          process.env.FISCAL_MODO === 'simpleapi' || process.env.FISCAL_MODO === 'propio'
            ? new FirmaDelSiiEnLosFolios()
            : undefined,
        ),
      inject: [CafRepository, AmbienteDeEmisionPort, DatosEmisorPort, IdentidadDelNegocioPort, DocumentoTributarioRepository],
    },
    { provide: RcofEnvioRepository, useClass: TypeOrmRcofEnvioRepository },
    { provide: DteRecibidoRepository, useClass: TypeOrmDteRecibidoRepository },
    { provide: CasillaDeIntercambioPort, useClass: CasillaImapAdapter },
    {
      provide: ResponderIntercambioService,
      useFactory: (
        c: CasillaDeIntercambioPort,
        r: DteRecibidoRepository,
        af: AlmacenFirmaPort,
        de: DatosEmisorPort,
        ce: CertificadoRepository,
      ) => new ResponderIntercambioService(c, r, af, de, ce),
      inject: [
        CasillaDeIntercambioPort,
        DteRecibidoRepository,
        AlmacenFirmaPort,
        DatosEmisorPort,
        CertificadoRepository,
      ],
    },
    {
      // F5.6: aceptar o reclamar la factura que llegó lo decide un administrador.
      provide: DecidirDteRecibidoService,
      useFactory: (
        c: CasillaDeIntercambioPort,
        r: DteRecibidoRepository,
        af: AlmacenFirmaPort,
        de: DatosEmisorPort,
        ce: CertificadoRepository,
      ) => new DecidirDteRecibidoService(c, r, af, de, ce),
      inject: [
        CasillaDeIntercambioPort,
        DteRecibidoRepository,
        AlmacenFirmaPort,
        DatosEmisorPort,
        CertificadoRepository,
      ],
    },
    { provide: FolioAnuladoRepository, useClass: TypeOrmFolioAnuladoRepository },
    {
      // Saltar folio y reemitir (6.3): acción humana del controller de
      // procesos, nunca de un cron.
      provide: ReemitirDteUseCase,
      // Con el emisor: el reenvío sale con los datos del negocio de hoy.
      useFactory: (d: DocumentoTributarioRepository, p: EventPublisher, e: DatosEmisorPort) =>
        new ReemitirDteUseCase(d, p, undefined, e),
      inject: [DocumentoTributarioRepository, EventPublisher, DatosEmisorPort],
    },
    {
      // El lazo diario del resumen de ventas (RCOF), del canal propio. El canal
      // real y el reloj son los defaults del servicio; los specs inyectan dobles.
      provide: EnviarRcofDiarioService,
      useFactory: (
        d: DocumentoTributarioRepository,
        r: RcofEnvioRepository,
        ce: CertificadoRepository,
        af: AlmacenFirmaPort,
        em: DatosEmisorPort,
        am: AmbienteDeEmisionPort,
        fa: FolioAnuladoRepository,
      ) => new EnviarRcofDiarioService(d, r, ce, af, em, am, fa),
      inject: [DocumentoTributarioRepository, RcofEnvioRepository, CertificadoRepository, AlmacenFirmaPort, DatosEmisorPort, AmbienteDeEmisionPort, FolioAnuladoRepository],
    },
    { provide: EmisionDelNegocioPort, useClass: TenancyEmisionDelNegocioAdapter },
    // La venta rechazada que se anula deja su folio como anulado (punto 2).
    {
      provide: VentaAnuladaHandler,
      useFactory: (b: DomainEventBus, d: DocumentoTributarioRepository, a: FolioAnuladoRepository) =>
        new VentaAnuladaHandler(b, d, a),
      inject: [DomainEventBus, DocumentoTributarioRepository, FolioAnuladoRepository],
    },
    {
      /**
       * HACEN FALTA LAS DOS LLAVES PARA EMITIR: que la plataforma tenga
       * servicio contratado (`FISCAL_MODO`) y que ESTE negocio lo tenga
       * encendido. Ver `EmisionDelNegocioPort`.
       */
      provide: ComprobanteEmitidoHandler,
      useFactory: (b: DomainEventBus, e: EmitirDteParaVentaUseCase, n: EmisionDelNegocioPort) =>
        new ComprobanteEmitidoHandler(b, e, n),
      inject: [DomainEventBus, EmitirDteParaVentaUseCase, EmisionDelNegocioPort],
    },
    FiscalCronsService,
    // La factura que se le manda al cliente por correo (XML de intercambio y PDF).
    { provide: EnvioAlReceptorRepository, useClass: TypeOrmEnvioAlReceptorRepository },
    {
      provide: CorreoDelReceptorPort,
      useFactory: (c: ClienteRepository) => new ClientesCorreoDelReceptorAdapter(c),
      inject: [ClienteRepository],
    },
    {
      // En modo simulado el documento es de mentira: al cliente no le sale nada.
      provide: PaqueteParaElReceptorPort,
      useFactory: (ce: CertificadoRepository, af: AlmacenFirmaPort) =>
        process.env.FISCAL_MODO === 'simpleapi' || process.env.FISCAL_MODO === 'propio'
          ? new PaqueteParaElReceptorAdapter(ce, af)
          : new PaqueteParaElReceptorSimulado(),
      inject: [CertificadoRepository, AlmacenFirmaPort],
    },
    {
      provide: EnviarDteAlReceptorUseCase,
      useFactory: (
        d: DocumentoTributarioRepository,
        e: EnvioAlReceptorRepository,
        c: CorreoDelReceptorPort,
        p: PaqueteParaElReceptorPort,
        co: CorreoPort,
        pu: EventPublisher,
      ) => new EnviarDteAlReceptorUseCase(d, e, c, p, co, pu),
      inject: [
        DocumentoTributarioRepository,
        EnvioAlReceptorRepository,
        CorreoDelReceptorPort,
        PaqueteParaElReceptorPort,
        CorreoPort,
        EventPublisher,
      ],
    },
    {
      // Sola al aceptarla el SII, pero solo con SII de verdad: en simulado no
      // se intenta nada (la venta igual ofrece mandarla a mano y dice por qué no).
      provide: DteAceptadoAlClienteHandler,
      useFactory: (b: DomainEventBus, u: EnviarDteAlReceptorUseCase) => {
        const handler = new DteAceptadoAlClienteHandler(b, u);
        return process.env.FISCAL_MODO === 'simpleapi' || process.env.FISCAL_MODO === 'propio'
          ? handler
          : { onModuleInit: () => undefined };
      },
      inject: [DomainEventBus, EnviarDteAlReceptorUseCase],
    },
    // Qué le falta al negocio para emitir. Lo ve la pantalla y lo pregunta
    // tenancy antes de encender la emisión: la misma respuesta para los dos.
    {
      provide: ConsultarPreparacionFiscalUseCase,
      useFactory: (
        e: EmisorRepository,
        c: ConsultarCertificadoUseCase,
        cafs: CafRepository,
        a: AmbienteDeEmisionPort,
      ) => new ConsultarPreparacionFiscalUseCase(e, c, cafs, a),
      inject: [EmisorRepository, ConsultarCertificadoUseCase, CafRepository, AmbienteDeEmisionPort],
    },
    { provide: PreparacionFiscalPort, useClass: TenancyPreparacionFiscalAdapter },

    // ── La certificación guiada de boleta (PRD de la certificación guiada) ──
    { provide: CertificacionDeBoletaRepository, useClass: TypeOrmCertificacionDeBoletaRepository },
    {
      // Igual que la firma: con el canal propio (o SimpleAPI) el set va al
      // ambiente de pruebas del SII de verdad; en modo simulado, a un SII de
      // mentira que acepta todo. El adapter real manda SIEMPRE a certificación.
      provide: SetDePruebasPort,
      useFactory: () =>
        process.env.FISCAL_MODO === 'propio' || process.env.FISCAL_MODO === 'simpleapi'
          ? new SetDePruebasBoletaAdapter()
          : new SetDePruebasSimuladoAdapter(),
    },
    {
      provide: PreparacionParaElSet,
      useFactory: (c: CafRepository, e: EmisorRepository, ce: CertificadoRepository) => new PreparacionParaElSet(c, e, ce),
      inject: [CafRepository, EmisorRepository, CertificadoRepository],
    },
    {
      provide: ConsultarCertificacionUseCase,
      useFactory: (r: CertificacionDeBoletaRepository, p: PreparacionParaElSet) => new ConsultarCertificacionUseCase(r, p),
      inject: [CertificacionDeBoletaRepository, PreparacionParaElSet],
    },
    {
      provide: ListarCertificacionesUseCase,
      useFactory: (r: CertificacionDeBoletaRepository) => new ListarCertificacionesUseCase(r),
      inject: [CertificacionDeBoletaRepository],
    },
    {
      provide: MarcarPasoDeCertificacionUseCase,
      useFactory: (r: CertificacionDeBoletaRepository, p: PreparacionParaElSet) => new MarcarPasoDeCertificacionUseCase(r, p),
      inject: [CertificacionDeBoletaRepository, PreparacionParaElSet],
    },
    {
      provide: DesmarcarPasoDeCertificacionUseCase,
      useFactory: (r: CertificacionDeBoletaRepository, p: PreparacionParaElSet) => new DesmarcarPasoDeCertificacionUseCase(r, p),
      inject: [CertificacionDeBoletaRepository, PreparacionParaElSet],
    },
    {
      provide: ResponderSistemaGratuitoUseCase,
      useFactory: (r: CertificacionDeBoletaRepository, p: PreparacionParaElSet) => new ResponderSistemaGratuitoUseCase(r, p),
      inject: [CertificacionDeBoletaRepository, PreparacionParaElSet],
    },
    {
      provide: CargarFoliosDePruebaUseCase,
      // La firma del SII en los folios de prueba, igual que en la carga: solo
      // emitiendo de verdad, porque en simulado se suben archivos armados acá.
      useFactory: (r: CertificacionDeBoletaRepository, e: EmisorRepository, p: PreparacionParaElSet) =>
        new CargarFoliosDePruebaUseCase(
          r,
          e,
          p,
          process.env.FISCAL_MODO === 'simpleapi' || process.env.FISCAL_MODO === 'propio'
            ? new FirmaDelSiiEnLosFolios()
            : undefined,
        ),
      inject: [CertificacionDeBoletaRepository, EmisorRepository, PreparacionParaElSet],
    },
    ...[EmitirSetDePruebasUseCase, ConsultarEstadoDelSetUseCase, EnviarReporteDelSetUseCase].map((casoDeUso) => ({
      provide: casoDeUso,
      useFactory: (
        r: CertificacionDeBoletaRepository,
        e: EmisorRepository,
        c: CertificadoRepository,
        a: AlmacenFirmaPort,
        s: SetDePruebasPort,
        p: PreparacionParaElSet,
      ) => new casoDeUso(r, e, c, a, s, p),
      inject: [
        CertificacionDeBoletaRepository,
        EmisorRepository,
        CertificadoRepository,
        AlmacenFirmaPort,
        SetDePruebasPort,
        PreparacionParaElSet,
      ],
    })),
  ],
  exports: [
    // Lo consume tenancy al encender la emisión (`DefinirModulosUseCase`).
    PreparacionFiscalPort,
    CafRepository,
    // En qué SII se está emitiendo: los libros de ventas y el Excel cuentan
    // solo los documentos de ese ambiente.
    AmbienteDeEmisionPort,
    // Lo consume `ventas` para la cabecera del comprobante en papel, vía
    // `FiscalEmisorComprobanteAdapter` (ventas no depende de fiscal, depende
    // de su propio puerto `EmisorComprobantePort`).
    ConsultarEmisorUseCase,
    // Y este para el QR del papel, vía `FiscalConsultaPublicaAdapter`: de la
    // venta al documento, para saber si ya tiene folio y con qué identificador
    // se consulta. Mismo trato que el de arriba, por la misma razón.
    ConsultarDtePorOrigenUseCase,
    // Y volver a mandar al SII la boleta que rechazó, con folio nuevo y los
    // datos del cliente corregidos, vía `FiscalReenvioAlSiiAdapter`.
    ReemitirDteUseCase,
    // Y el timbre, que es lo que convierte el comprobante impreso en la
    // representación impresa del documento. Mismo trato: ventas lo consume por
    // su puerto, no sabe que del otro lado hay un módulo fiscal.
    ObtenerTimbreDteUseCase,
    // Y el folio de cada venta para la lista, el mismo del papel, vía
    // `FiscalFolioAsignadoAdapter`. En lote, para no hacer una consulta por fila.
    FoliosPorOrigenQuery,
    // Y en qué va la boleta de cada venta ante el SII, vía `FiscalEstadoSiiAdapter`.
    EstadoDeLasBoletasQuery,
    // Y anotar con qué folio apartado imprimió la caja instalada cada boleta,
    // vía `FiscalFolioDeLaCajaAdapter`, antes de que ventas la emita.
    AnotarFolioDeLaCajaUseCase,
    DocumentoTributarioRepository,
    CertificadoRepository,
    SobreEnvioRepository,
    EmisorDtePort,
    ProveedorFoliosPort,
    // Y si el negocio emite, para que ventas no emita una nota de crédito sin
    // folios (`FiscalFoliosDeNotaDeCreditoAdapter`).
    EmisionDelNegocioPort,
  ],
})
export class FiscalModule {}
