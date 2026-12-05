import { DomainEvent } from '@shared/domain/domain-event';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Caf } from '../../domain/entities/caf.entity';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';
import { ConsumoDeFoliosPort } from '../../domain/ports/consumo-de-folios.port';
import { EmisionDelNegocioPort } from '../../domain/ports/emision-del-negocio.port';
import { CafSolicitado, ProveedorFoliosPort } from '../../domain/ports/proveedor-folios.port';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { ArchivoCaf } from '../../domain/value-objects/archivo-caf.vo';
import { RangoFolios } from '../../domain/value-objects/rango-folios.vo';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { FoliosAsignadosSinCargarException, FoliosRechazadosPorElSiiException } from '../../fiscal.exceptions';
import { InMemoryCafRepository } from '../../infrastructure/persistence/in-memory/in-memory-caf.repository';
import { InMemoryCertificadoRepository } from '../../infrastructure/persistence/in-memory/in-memory-certificado.repository';
import { InMemoryPedidoAutomaticoDeFoliosRepository } from '../../infrastructure/persistence/in-memory/in-memory-pedido-automatico-de-folios.repository';
import { ConfigurarPedidoAutomaticoUseCase } from './configurar-pedido-automatico.use-case';
import { RevisarPedidosAutomaticosUseCase } from './revisar-pedidos-automaticos.use-case';
import { SolicitarCafUseCase } from './solicitar-caf.use-case';

/**
 * UN SII DE MENTIRA. Anota cada pedido y entrega rangos seguidos, o contesta lo
 * que el test le diga. Ningún test de acá le pega al SII de verdad.
 */
class SiiDePruebas extends ProveedorFoliosPort {
  pedidos: Array<{ tipoDte: number; cantidad: number }> = [];
  contesta: 'entrega' | 'rechaza' | 'se cae' | 'asigna sin archivo' = 'entrega';
  /** Si está, el SII no contesta hasta que se resuelva: para pillar dos vueltas a la vez. */
  demora: Promise<void> | null = null;
  private siguiente = 1001;

  async solicitarCaf(tipoDte: TipoDte, cantidad: number): Promise<CafSolicitado> {
    this.pedidos.push({ tipoDte: tipoDte.codigo, cantidad });
    if (this.demora) await this.demora;
    if (this.contesta === 'rechaza') {
      throw new FoliosRechazadosPorElSiiException('Contribuyente no registra Verificación de Actividades');
    }
    if (this.contesta === 'se cae') {
      throw new Error('socket hang up');
    }
    if (this.contesta === 'asigna sin archivo') {
      throw new FoliosAsignadosSinCargarException(
        { desde: 1201, hasta: 1500 },
        'el SII autorizó los folios pero no entregó el archivo (error)',
      );
    }
    const desde = this.siguiente;
    this.siguiente += cantidad;
    return {
      ambiente: AmbienteSii.CERTIFICACION,
      rango: RangoFolios.crear(desde, desde + cantidad - 1),
      archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION>x</AUTORIZACION>' }),
      fechaAutorizacion: new Date('2026-10-11T00:00:00.000Z'),
    };
  }
}

class ConsumoFijo extends ConsumoDeFoliosPort {
  constructor(public porTipo: Record<number, number> = {}) {
    super();
  }
  foliosUsadosDesde(): Promise<Map<number, number>> {
    return Promise.resolve(new Map(Object.entries(this.porTipo).map(([tipo, usados]) => [Number(tipo), usados])));
  }
}

class EmisionFija extends EmisionDelNegocioPort {
  encendida = true;
  estaEncendida(): Promise<boolean> {
    return Promise.resolve(this.encendida);
  }
}

/**
 * EL SISTEMA LE PIDE FOLIOS AL SII SOLO, con la cantidad y la frecuencia que
 * eligió el dueño, y nunca dos veces lo mismo.
 */
describe('RevisarPedidosAutomaticosUseCase', () => {
  const NEGOCIO = '00000000-0000-4000-8000-000000000001';
  // 12:40 en Chile.
  const AHORA = new Date('2026-10-11T15:40:00.000Z');
  const despues = (horas: number) => new Date(AHORA.getTime() + horas * 60 * 60 * 1000);

  let pedidos: InMemoryPedidoAutomaticoDeFoliosRepository;
  let cafs: InMemoryCafRepository;
  let certificados: InMemoryCertificadoRepository;
  let consumo: ConsumoFijo;
  let emision: EmisionFija;
  let sii: SiiDePruebas;
  let publicados: DomainEvent[];

  const enElNegocio = <T>(fn: () => Promise<T>, negocio = NEGOCIO) => TenantContext.run(negocio, fn);

  beforeEach(async () => {
    pedidos = new InMemoryPedidoAutomaticoDeFoliosRepository();
    cafs = new InMemoryCafRepository();
    certificados = new InMemoryCertificadoRepository();
    consumo = new ConsumoFijo();
    emision = new EmisionFija();
    sii = new SiiDePruebas();
    publicados = [];
    await enElNegocio(() =>
      certificados.guardar(
        CertificadoDigital.crear({
          rutContribuyente: Rut.crear('76192083-9'),
          serie: '01',
          notValidAfter: new Date('2027-10-01T00:00:00.000Z'),
        }),
      ),
    );
  });

  function revisar(ahora = AHORA) {
    const caso = new RevisarPedidosAutomaticosUseCase(
      pedidos,
      cafs,
      consumo,
      emision,
      certificados,
      new SolicitarCafUseCase(sii, cafs),
      {
        publish: (eventos) => {
          publicados.push(...eventos);
          return Promise.resolve();
        },
      },
    );
    return enElNegocio(() => caso.execute(ahora));
  }

  function configurar(cantidad: number, cadaDias: number, ahora = AHORA) {
    return enElNegocio(() =>
      new ConfigurarPedidoAutomaticoUseCase(pedidos).execute({ tipoDte: 39, activo: true, cantidad, cadaDias }, ahora),
    );
  }

  async function cargarCaf(desde: number, hasta: number): Promise<Caf> {
    const caf = Caf.crear({
      tipoDte: TipoDte.BOLETA,
      ambiente: AmbienteSii.CERTIFICACION,
      rango: RangoFolios.crear(desde, hasta),
      archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION>x</AUTORIZACION>' }),
      fechaAutorizacion: new Date('2026-10-01T00:00:00.000Z'),
    });
    await enElNegocio(() => cafs.guardar(caf));
    return caf;
  }

  const pedido = () => enElNegocio(() => pedidos.buscar(39));
  const disponiblesDeBoleta = async () =>
    (await enElNegocio(() => cafs.listar())).reduce((suma, caf) => suma + caf.foliosDisponibles(), 0);

  it('toca revisar y quedan menos que lo elegido: pide la cantidad, guarda el CAF y avisa con el rango', async () => {
    await cargarCaf(1, 50);
    await configurar(300, 7);

    const vuelta = await revisar();

    expect(sii.pedidos).toEqual([{ tipoDte: 39, cantidad: 300 }]);
    expect(vuelta).toEqual([{ tipoDte: 39, resultado: 'pedido', detalle: null }]);
    expect(await disponiblesDeBoleta()).toBe(350);
    expect(publicados).toEqual([
      expect.objectContaining({ eventName: 'folios.pedidos_solos', tipoDte: 39, cantidad: 300, desde: 1001, hasta: 1300 }),
    ]);
    expect(await pedido()).toMatchObject({
      fallosSeguidos: 0,
      proximaRevision: new Date('2026-10-18T15:40:00.000Z'),
      ultimoIntento: { en: AHORA, resultado: 'pedido', desde: 1001, hasta: 1300, mensaje: null },
    });
  });

  it('si alcanza no le habla al SII: corre la revisión y nada más', async () => {
    await cargarCaf(1, 500);
    await configurar(300, 7);

    const vuelta = await revisar();

    expect(sii.pedidos).toEqual([]);
    expect(vuelta).toEqual([{ tipoDte: 39, resultado: 'pospuesto', detalle: null }]);
    expect(publicados).toEqual([]);
    expect((await pedido())?.proximaRevision).toEqual(new Date('2026-10-18T15:40:00.000Z'));
    expect((await pedido())?.ultimoIntento).toBeNull();
  });

  it('cada hora sin nada que hacer no toca ni el SII ni la base', async () => {
    await cargarCaf(1, 500);
    await configurar(300, 7);
    await revisar();
    const registrar = jest.spyOn(pedidos, 'registrarVuelta');

    for (let hora = 1; hora <= 24; hora++) {
      await revisar(despues(hora));
    }

    expect(sii.pedidos).toEqual([]);
    expect(registrar).not.toHaveBeenCalled();
  });

  it('no pide dos veces el mismo día, aunque se sigan quedando sin folios', async () => {
    await configurar(100, 1);
    consumo.porTipo = { 39: 7000 };

    await revisar();
    for (let hora = 1; hora <= 12; hora++) {
      await revisar(despues(hora));
    }

    expect(sii.pedidos).toHaveLength(1);
  });

  it('la urgencia pasa por encima de la frecuencia', async () => {
    const caf = await cargarCaf(1, 500);
    await configurar(300, 30);
    await revisar();
    expect(sii.pedidos).toEqual([]);

    // Al día siguiente quedan 5 y la revisión es en 29 días: se pide igual.
    for (let i = 0; i < 495; i++) caf.asignarSiguienteFolio(AHORA);
    await enElNegocio(() => cafs.guardar(caf));
    await revisar(despues(24));

    expect(sii.pedidos).toEqual([{ tipoDte: 39, cantidad: 300 }]);
  });

  it('EL CANDADO: dos vueltas a la vez piden una sola vez', async () => {
    await configurar(300, 7);
    let contestar: (valor: void) => void = () => undefined;
    sii.demora = new Promise<void>((resolver) => (contestar = resolver));

    const primera = revisar();
    const segunda = revisar();
    // Las dos ya decidieron pedir; una ganó la fila y la otra se fue sin pedir.
    await new Promise((resolver) => setImmediate(resolver));
    contestar();
    const vueltas = await Promise.all([primera, segunda]);

    expect(sii.pedidos).toHaveLength(1);
    expect(vueltas.flat()).toEqual([{ tipoDte: 39, resultado: 'pedido', detalle: null }]);
    expect(enElNegocioSinPromesa(() => pedidos.estaTomado(39))).toBe(false);
  });

  it('la que gana la fila después de que la otra pidió y la soltó, vuelve a mirar y no pide', async () => {
    await configurar(300, 7);
    // Esta vuelta ya leyó y decidió pedir. Justo antes de que reclame la fila,
    // otra vuelta entera la reclama, pide, registra y la suelta.
    const reclamar = pedidos.reclamar.bind(pedidos);
    let laOtraYaCorrio = false;
    jest.spyOn(pedidos, 'reclamar').mockImplementation(async (tipoDte, ahora) => {
      if (!laOtraYaCorrio) {
        laOtraYaCorrio = true;
        await revisar();
      }
      return reclamar(tipoDte, ahora);
    });

    await revisar();

    expect(sii.pedidos).toHaveLength(1);
  });

  it('un candado abandonado hace más de 15 minutos se puede reclamar; uno reciente no', async () => {
    await configurar(300, 7);

    expect(await enElNegocio(() => pedidos.reclamar(39, AHORA))).toBe(true);
    expect(await enElNegocio(() => pedidos.reclamar(39, new Date(AHORA.getTime() + 14 * 60 * 1000)))).toBe(false);
    expect(await enElNegocio(() => pedidos.reclamar(39, new Date(AHORA.getTime() + 16 * 60 * 1000)))).toBe(true);
  });

  it('el SII dice que no: guarda su motivo, cuenta el fallo y al tercero seguido se detiene', async () => {
    await configurar(300, 7);
    sii.contesta = 'rechaza';

    await revisar();
    await revisar(despues(24));
    await revisar(despues(48));
    await revisar(despues(72));
    await revisar(despues(96));

    expect(sii.pedidos).toHaveLength(3);
    expect(publicados.map((evento) => evento.eventName)).toEqual([
      'folios.pedido_automatico_fallo',
      'folios.pedido_automatico_fallo',
      'folios.pedido_automatico_fallo',
    ]);
    expect(publicados.map((evento) => (evento as unknown as { detenido: boolean }).detenido)).toEqual([false, false, true]);
    expect(publicados[0]).toMatchObject({ motivo: 'Contribuyente no registra Verificación de Actividades' });
    expect(await pedido()).toMatchObject({
      detenido: true,
      fallosSeguidos: 3,
      ultimoIntento: { resultado: 'rechazado', mensaje: 'Contribuyente no registra Verificación de Actividades' },
    });
  });

  it('volver a guardar destraba: el día siguiente lo intenta otra vez', async () => {
    await configurar(300, 7);
    sii.contesta = 'rechaza';
    await revisar();
    await revisar(despues(24));
    await revisar(despues(48));
    sii.contesta = 'entrega';

    await configurar(300, 7, despues(60));
    await revisar(despues(72));

    expect(sii.pedidos).toHaveLength(4);
    expect((await pedido())?.ultimoIntento?.resultado).toBe('pedido');
  });

  /**
   * EL SII YA ASIGNÓ Y NO QUEDÓ CARGADO: se detiene de inmediato. Mañana
   * pediría otro rango y quemaría otro; el que se perdió hay que bajarlo a mano.
   */
  describe('rango asignado sin cargar', () => {
    it('si el SII asignó y no entregó el archivo, se detiene al primer intento', async () => {
      await configurar(300, 7);
      sii.contesta = 'asigna sin archivo';

      const vuelta = await revisar();
      await revisar(despues(24));
      await revisar(despues(48));

      expect(sii.pedidos).toHaveLength(1);
      expect(vuelta).toEqual([
        { tipoDte: 39, resultado: 'rango_sin_cargar', detalle: expect.stringContaining('no quedaron cargados') as unknown },
      ]);
      expect(publicados).toEqual([
        expect.objectContaining({
          eventName: 'folios.pedido_automatico_fallo',
          motivo: 'el SII autorizó los folios pero no entregó el archivo (error)',
          detenido: true,
          rangoAsignado: true,
          desde: 1201,
          hasta: 1500,
        }),
      ]);
      expect(await pedido()).toMatchObject({
        detenido: true,
        ultimoIntento: { resultado: 'error', desde: 1201, hasta: 1500 },
      });
      expect((await pedido())?.ultimoIntento?.mensaje).toMatch(/Timbraje electrónico, reobteniendo el folio/);
    });

    it('si el SII entregó y no lo alcanzamos a guardar, también se detiene ya', async () => {
      await configurar(300, 7);
      jest.spyOn(cafs, 'guardar').mockRejectedValueOnce(new Error('se cayó la base'));

      const vuelta = await revisar();

      expect(vuelta).toEqual([{ tipoDte: 39, resultado: 'rango_sin_cargar', detalle: 'se cayó la base' }]);
      expect(publicados[0]).toMatchObject({ rangoAsignado: true, desde: 1001, hasta: 1300, detenido: true });
      expect((await pedido())?.detenido).toBe(true);
    });

    it('un rechazo ANTES de asignar sigue con la regla de los tres intentos', async () => {
      await configurar(300, 7);
      sii.contesta = 'rechaza';

      await revisar();

      expect(publicados[0]).toMatchObject({ detenido: false, rangoAsignado: false });
      expect((await pedido())?.detenido).toBe(false);
    });
  });

  /**
   * SI EL DUEÑO GUARDA MIENTRAS LA VUELTA PIDE, LO DE ÉL MANDA. Guardar pone
   * los fallos en cero: la vuelta no puede escribir encima los que calculó
   * desde la fila que leyó antes.
   */
  it('si el dueño guarda mientras la vuelta pide, sus fallos en cero no se pisan', async () => {
    await configurar(300, 7);
    sii.contesta = 'rechaza';
    await revisar();
    await revisar(despues(24));
    let contestar: (valor: void) => void = () => undefined;
    sii.demora = new Promise<void>((resolver) => (contestar = resolver));

    const tercera = revisar(despues(48));
    await new Promise((resolver) => setImmediate(resolver));
    // El dueño lo arregló en el SII y vuelve a guardar justo ahora.
    await configurar(300, 7, despues(48.01));
    contestar();
    await tercera;

    expect(sii.pedidos).toHaveLength(3);
    expect(await pedido()).toMatchObject({
      fallosSeguidos: 0,
      detenido: false,
      proximaRevision: despues(48.01),
      ultimoIntento: { en: despues(48), resultado: 'rechazado' },
    });
  });

  it('un error técnico no le llega al dueño en texto técnico: va al log', async () => {
    await configurar(300, 7);
    sii.contesta = 'se cae';

    const vuelta = await revisar();

    expect(vuelta).toEqual([{ tipoDte: 39, resultado: 'error', detalle: 'socket hang up' }]);
    expect(publicados[0]).toMatchObject({ motivo: 'no pudimos comunicarnos con el SII', detenido: false });
    expect((await pedido())?.ultimoIntento).toMatchObject({ resultado: 'error', mensaje: 'no pudimos comunicarnos con el SII' });
  });

  it('si se cae al registrar la vuelta, suelta el candado igual', async () => {
    await configurar(300, 7);
    jest.spyOn(pedidos, 'registrarVuelta').mockRejectedValueOnce(new Error('se cayó la base'));

    await expect(revisar()).rejects.toThrow('se cayó la base');

    expect(enElNegocioSinPromesa(() => pedidos.estaTomado(39))).toBe(false);
  });

  it('sin la emisión electrónica encendida no pide nada', async () => {
    await configurar(300, 7);
    emision.encendida = false;

    expect(await revisar()).toEqual([]);
    expect(sii.pedidos).toEqual([]);
  });

  it('sin un certificado vigente no pide nada', async () => {
    await configurar(300, 7);

    expect(await revisar(new Date('2027-10-02T15:40:00.000Z'))).toEqual([]);
    expect(sii.pedidos).toEqual([]);
  });

  it('el pedido de otro negocio no se toca', async () => {
    const OTRO = '00000000-0000-4000-8000-000000000002';
    await enElNegocio(
      () => new ConfigurarPedidoAutomaticoUseCase(pedidos).execute({ tipoDte: 39, activo: true, cantidad: 300, cadaDias: 7 }, AHORA),
      OTRO,
    );

    expect(await revisar()).toEqual([]);
    expect(sii.pedidos).toEqual([]);
  });

  function enElNegocioSinPromesa<T>(fn: () => T): T {
    return TenantContext.run(NEGOCIO, fn);
  }
});
