import { Caf } from './caf.entity';
import {
  decidirPedidoAutomatico,
  EstadoDelPedido,
  foliosDisponiblesPorTipo,
  PedidoAutomaticoDeFolios,
} from './pedido-automatico-de-folios.entity';
import { AmbienteSii } from '../value-objects/ambiente-sii.vo';
import { ArchivoCaf } from '../value-objects/archivo-caf.vo';
import { RangoFolios } from '../value-objects/rango-folios.vo';
import { TipoDte } from '../value-objects/tipo-dte.vo';
import { CantidadDeFoliosFueraDeRangoException, FrecuenciaDePedidoNoPermitidaException } from '../../fiscal.exceptions';

/**
 * LA REGLA DEL PEDIDO AUTOMÁTICO DE FOLIOS.
 *
 * Pedir folios no se deshace y lo que el SII entrega vence a los seis meses:
 * cada caso de acá es un pedido que sale o que no sale a nombre del negocio.
 */
describe('decidirPedidoAutomatico', () => {
  // Octubre: Chile va 3 horas detrás de UTC. 03:40 UTC son las 00:40 en Chile.
  const AHORA = new Date('2026-10-11T15:40:00.000Z');
  const horasAntes = (horas: number) => new Date(AHORA.getTime() - horas * 60 * 60 * 1000);

  /** Activo, 300 cada 7 días, la revisión todavía no toca y nunca se intentó nada. */
  const ESTADO: EstadoDelPedido = {
    activo: true,
    cantidad: 300,
    cadaDias: 7,
    proximaRevision: new Date('2026-10-15T15:40:00.000Z'),
    ultimoIntentoEn: null,
    fallosSeguidos: 0,
  };
  /** De sobra: 500 folios y 70 usados en la semana (unos 50 días). */
  const SOBRAN = { disponibles: 500, usadosUltimos7Dias: 70 };
  const SIN_FOLIOS = { disponibles: 0, usadosUltimos7Dias: 70 };

  it('inactivo: nada, aunque no quede ni un folio', () => {
    expect(decidirPedidoAutomatico({ ...ESTADO, activo: false }, SIN_FOLIOS, AHORA)).toEqual({
      accion: 'nada',
      porque: 'inactivo',
    });
  });

  describe('detenido', () => {
    it('con 3 fallos seguidos no se vuelve a intentar solo, ni siquiera sin folios', () => {
      const estado = { ...ESTADO, fallosSeguidos: 3, ultimoIntentoEn: horasAntes(72) };

      expect(decidirPedidoAutomatico(estado, SIN_FOLIOS, AHORA)).toEqual({ accion: 'nada', porque: 'detenido' });
    });

    it('con 2 todavía lo intenta', () => {
      const estado = { ...ESTADO, fallosSeguidos: 2, ultimoIntentoEn: horasAntes(48) };

      expect(decidirPedidoAutomatico(estado, SIN_FOLIOS, AHORA)).toMatchObject({ accion: 'pedir' });
    });
  });

  describe('la espera tras un intento: nunca dos pedidos el mismo día por esta vía', () => {
    it('un intento hace 19 horas frena todo, también la urgencia', () => {
      const estado = { ...ESTADO, ultimoIntentoEn: horasAntes(19), proximaRevision: horasAntes(1) };

      expect(decidirPedidoAutomatico(estado, SIN_FOLIOS, AHORA)).toEqual({ accion: 'nada', porque: 'esperando' });
    });

    it('a las 20 horas, ya en otro día, vuelve a poder pedir', () => {
      const estado = { ...ESTADO, ultimoIntentoEn: horasAntes(20) };

      expect(decidirPedidoAutomatico(estado, SIN_FOLIOS, AHORA)).toMatchObject({ accion: 'pedir' });
    });

    it('20 horas no alcanzan si es el mismo día en Chile (00:40 y 20:40 del 11)', () => {
      const estado = { ...ESTADO, ultimoIntentoEn: new Date('2026-10-11T03:40:00.000Z') };

      expect(decidirPedidoAutomatico(estado, SIN_FOLIOS, new Date('2026-10-11T23:40:00.000Z'))).toEqual({
        accion: 'nada',
        porque: 'esperando',
      });
      expect(decidirPedidoAutomatico(estado, SIN_FOLIOS, new Date('2026-10-12T03:40:00.000Z'))).toMatchObject({
        accion: 'pedir',
      });
    });
  });

  describe('urgente: se pide ya aunque no toque revisar', () => {
    it('sin folios', () => {
      expect(decidirPedidoAutomatico(ESTADO, SIN_FOLIOS, AHORA)).toEqual({ accion: 'pedir', cantidad: 300, urgente: true });
    });

    it('con folios para menos de 2 días al ritmo de la semana', () => {
      // 70 en la semana son 10 al día: 19 no alcanzan para 2 días, 20 justo sí.
      expect(decidirPedidoAutomatico(ESTADO, { disponibles: 19, usadosUltimos7Dias: 70 }, AHORA)).toEqual({
        accion: 'pedir',
        cantidad: 300,
        urgente: true,
      });
      expect(decidirPedidoAutomatico(ESTADO, { disponibles: 20, usadosUltimos7Dias: 70 }, AHORA)).toEqual({
        accion: 'nada',
        porque: 'no_toca',
      });
    });

    it('sin consumo con qué medir, menos de 10 folios', () => {
      expect(decidirPedidoAutomatico(ESTADO, { disponibles: 9, usadosUltimos7Dias: 0 }, AHORA)).toMatchObject({
        accion: 'pedir',
        urgente: true,
      });
      expect(decidirPedidoAutomatico(ESTADO, { disponibles: 10, usadosUltimos7Dias: 0 }, AHORA)).toEqual({
        accion: 'nada',
        porque: 'no_toca',
      });
    });
  });

  describe('la revisión programada rellena, no pide a ciegas', () => {
    const TOCA = { ...ESTADO, proximaRevision: AHORA };

    it('quedan menos que la cantidad elegida: pide la cantidad', () => {
      expect(decidirPedidoAutomatico(TOCA, { disponibles: 299, usadosUltimos7Dias: 70 }, AHORA)).toEqual({
        accion: 'pedir',
        cantidad: 300,
        urgente: false,
      });
    });

    it('quedan tantos o más: no pide y corre la revisión cadaDias, en el mismo minuto', () => {
      const conSegundos = new Date('2026-10-11T15:40:07.123Z');

      expect(decidirPedidoAutomatico(TOCA, { disponibles: 300, usadosUltimos7Dias: 70 }, conSegundos)).toEqual({
        accion: 'posponer',
        hasta: new Date('2026-10-18T15:40:00.000Z'),
      });
    });

    it('si todavía no toca y alcanza, nada', () => {
      expect(decidirPedidoAutomatico(ESTADO, SOBRAN, AHORA)).toEqual({ accion: 'nada', porque: 'no_toca' });
    });
  });
});

describe('PedidoAutomaticoDeFolios', () => {
  const AHORA = new Date('2026-10-11T03:40:00.000Z');
  const despues = (horas: number) => new Date(AHORA.getTime() + horas * 60 * 60 * 1000);

  function configurado(cantidad = 300, cadaDias = 7): PedidoAutomaticoDeFolios {
    const pedido = PedidoAutomaticoDeFolios.nuevo(39);
    pedido.configurar({ activo: true, cantidad, cadaDias }, AHORA);
    return pedido;
  }

  it('nace apagado, con 100 cada 7 días, sin revisión ni intentos', () => {
    const pedido = PedidoAutomaticoDeFolios.nuevo(39);

    expect(pedido).toMatchObject({
      tipoDte: 39,
      activo: false,
      cantidad: 100,
      cadaDias: 7,
      proximaRevision: null,
      ultimoIntento: null,
      fallosSeguidos: 0,
      detenido: false,
    });
  });

  describe('configurar', () => {
    it.each([0, 5001, 2.5])('rechaza pedir %p folios', (cantidad) => {
      expect(() => PedidoAutomaticoDeFolios.nuevo(39).configurar({ activo: true, cantidad, cadaDias: 7 }, AHORA)).toThrow(
        CantidadDeFoliosFueraDeRangoException,
      );
    });

    it.each([0, 3, 14])('rechaza revisar cada %p días', (cadaDias) => {
      expect(() => PedidoAutomaticoDeFolios.nuevo(39).configurar({ activo: true, cantidad: 300, cadaDias }, AHORA)).toThrow(
        FrecuenciaDePedidoNoPermitidaException,
      );
    });

    it('activo, la revisión queda para la vuelta siguiente', () => {
      expect(configurado().proximaRevision).toEqual(AHORA);
    });

    it('apagado, no queda revisión pendiente', () => {
      const pedido = configurado();
      pedido.configurar({ activo: false, cantidad: 300, cadaDias: 7 }, AHORA);

      expect(pedido.proximaRevision).toBeNull();
    });
  });

  it('pedir bien: la próxima revisión cadaDias después, los fallos en cero y el aviso con lo que entregó el SII', () => {
    const pedido = configurado(300, 15);
    pedido.registrarFallo('error', 'el SII no respondió', AHORA);
    pedido.pullDomainEvents();

    pedido.registrarPedido({ desde: 1201, hasta: 1500 }, despues(24));

    expect(pedido.fallosSeguidos).toBe(0);
    expect(pedido.proximaRevision).toEqual(new Date('2026-10-27T03:40:00.000Z'));
    expect(pedido.ultimoIntento).toEqual({ en: despues(24), resultado: 'pedido', desde: 1201, hasta: 1500, mensaje: null });
    expect(pedido.pullDomainEvents()).toEqual([
      expect.objectContaining({ eventName: 'folios.pedidos_solos', tipoDte: 39, cantidad: 300, desde: 1201, hasta: 1500 }),
    ]);
  });

  it('después de pedir no vuelve a pedir el mismo día, aunque se queden sin folios', () => {
    const pedido = configurado();
    pedido.registrarPedido({ desde: 1, hasta: 300 }, AHORA);

    expect(pedido.decidir({ disponibles: 0, usadosUltimos7Dias: 900 }, despues(1))).toEqual({
      accion: 'nada',
      porque: 'esperando',
    });
  });

  it('a los 3 fallos seguidos se detiene, y guardar de nuevo lo destraba', () => {
    const pedido = configurado();
    const motivo = 'Contribuyente no registra Verificación de Actividades';

    pedido.registrarFallo('rechazado', motivo, AHORA);
    pedido.registrarFallo('rechazado', motivo, despues(24));
    pedido.registrarFallo('rechazado', motivo, despues(48));

    expect(pedido.pullDomainEvents().map((evento) => (evento as unknown as { detenido: boolean }).detenido)).toEqual([
      false,
      false,
      true,
    ]);
    expect(pedido.detenido).toBe(true);
    expect(pedido.ultimoIntento).toMatchObject({ resultado: 'rechazado', mensaje: motivo, desde: null, hasta: null });
    expect(pedido.decidir({ disponibles: 0, usadosUltimos7Dias: 0 }, despues(96))).toEqual({
      accion: 'nada',
      porque: 'detenido',
    });

    pedido.configurar({ activo: true, cantidad: 300, cadaDias: 7 }, despues(96));

    expect(pedido.detenido).toBe(false);
    expect(pedido.decidir({ disponibles: 0, usadosUltimos7Dias: 0 }, despues(96))).toMatchObject({ accion: 'pedir' });
  });

  it('si el SII asignó un rango que no quedó cargado, se detiene al primer fallo y guarda el rango', () => {
    const pedido = configurado();

    pedido.registrarRangoSinCargar(
      {
        rango: { desde: 1201, hasta: 1500 },
        motivo: 'el SII autorizó los folios pero no entregó el archivo',
        explicacion: 'El SII ya asignó los folios del 1.201 al 1.500, pero no quedaron cargados.',
      },
      AHORA,
    );

    expect(pedido.detenido).toBe(true);
    expect(pedido.ultimoIntento).toEqual({
      en: AHORA,
      resultado: 'error',
      desde: 1201,
      hasta: 1500,
      mensaje: 'El SII ya asignó los folios del 1.201 al 1.500, pero no quedaron cargados.',
    });
    expect(pedido.pullDomainEvents()).toEqual([
      expect.objectContaining({ detenido: true, rangoAsignado: true, desde: 1201, hasta: 1500 }),
    ]);
    expect(pedido.decidir({ disponibles: 0, usadosUltimos7Dias: 0 }, despues(48))).toEqual({
      accion: 'nada',
      porque: 'detenido',
    });
  });

  it('guardar deja anotado cuándo guardó el dueño', () => {
    expect(PedidoAutomaticoDeFolios.nuevo(39).eleccionGuardadaEn).toBeNull();
    expect(configurado().eleccionGuardadaEn).toEqual(AHORA);
  });

  it('un fallo no corre la revisión: si tocaba, sigue tocando para mañana', () => {
    const pedido = configurado();
    pedido.registrarFallo('error', 'el SII no respondió', despues(1));

    expect(pedido.proximaRevision).toEqual(AHORA);
    expect(pedido.decidir({ disponibles: 50, usadosUltimos7Dias: 0 }, despues(25))).toMatchObject({
      accion: 'pedir',
      urgente: false,
    });
  });
});

describe('foliosDisponiblesPorTipo', () => {
  function caf(tipo: TipoDte, desde: number, hasta: number, autorizado: string): Caf {
    return Caf.crear({
      tipoDte: tipo,
      ambiente: AmbienteSii.PRODUCCION,
      rango: RangoFolios.crear(desde, hasta),
      archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION>x</AUTORIZACION>' }),
      fechaAutorizacion: new Date(`${autorizado}T00:00:00.000Z`),
    });
  }

  it('suma por tipo solo los CAF que no vencieron', () => {
    const hoy = new Date('2026-10-11T15:00:00.000Z');
    const cafs = [
      caf(TipoDte.BOLETA, 1, 100, '2026-09-01'),
      caf(TipoDte.BOLETA, 101, 150, '2026-10-01'),
      // Autorizado en marzo: venció en septiembre con sus folios adentro.
      caf(TipoDte.BOLETA, 151, 400, '2026-03-01'),
      caf(TipoDte.FACTURA, 1, 30, '2026-09-01'),
    ];

    expect(foliosDisponiblesPorTipo(cafs, hoy)).toEqual(
      new Map([
        [39, 150],
        [33, 30],
      ]),
    );
  });
});
