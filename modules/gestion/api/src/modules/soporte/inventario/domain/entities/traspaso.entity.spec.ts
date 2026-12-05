import { Traspaso, QuienLoHace, LocalesDelTraspaso } from './traspaso.entity';
import {
  TraspasoCantidadRecibidaInvalidaException,
  TraspasoDeOtroLocalException,
  TraspasoEnOtroEstadoException,
  TraspasoMismoLocalException,
  TraspasoProductoRepetidoException,
  TraspasoSinLineasException,
} from '../../inventario.exceptions';
import { TraspasoConFaltante, TraspasoEnviado, TraspasoRecibido, TraspasoAnulado } from '../events/traspaso.events';

const CENTRO = '11111111-1111-4111-8111-111111111111';
const NORTE = '22222222-2222-4222-8222-222222222222';
const SUR = '33333333-3333-4333-8333-333333333333';
const COCA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PAN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const AHORA = new Date('2026-10-19T12:00:00Z');

const LOCALES: LocalesDelTraspaso = {
  origen: { sucursalId: CENTRO, nombre: 'Centro', direccion: 'Freire 100' },
  destino: { sucursalId: NORTE, nombre: 'Norte', direccion: 'Colón 200' },
};
const ADMIN: QuienLoHace = { usuarioId: 'admin', esAdmin: true, localActivo: null };
const DEL_CENTRO: QuienLoHace = { usuarioId: 'maria', esAdmin: false, localActivo: CENTRO };
const DEL_NORTE: QuienLoHace = { usuarioId: 'pedro', esAdmin: false, localActivo: NORTE };

function borrador(): Traspaso {
  return Traspaso.crear({
    numero: 7,
    origenId: CENTRO,
    destinoId: NORTE,
    lineas: [
      { productoId: COCA, descripcion: 'Coca 1,5 L', unidad: 'unidad', enviada: 10, costoUnitario: 900 },
      { productoId: PAN, descripcion: 'Pan', unidad: 'kg', enviada: 2.5, costoUnitario: null },
    ],
    creadoPor: 'maria',
    ahora: AHORA,
  });
}

function enviado(): Traspaso {
  const t = borrador();
  t.enviar(DEL_CENTRO, AHORA, LOCALES);
  t.pullDomainEvents();
  return t;
}

describe('Traspaso entre locales', () => {
  describe('al armarlo', () => {
    it('no se manda al mismo local de donde sale', () => {
      expect(() =>
        Traspaso.crear({ numero: 1, origenId: CENTRO, destinoId: CENTRO, lineas: borrador().lineas.slice(), creadoPor: null, ahora: AHORA }),
      ).toThrow(TraspasoMismoLocalException);
    });

    it('sin productos no hay traspaso', () => {
      expect(() =>
        Traspaso.crear({ numero: 1, origenId: CENTRO, destinoId: NORTE, lineas: [], creadoPor: null, ahora: AHORA }),
      ).toThrow(TraspasoSinLineasException);
    });

    it('el mismo producto dos veces se rechaza con su nombre', () => {
      const linea = { productoId: COCA, descripcion: 'Coca 1,5 L', unidad: 'unidad', enviada: 1, costoUnitario: null };
      expect(() =>
        Traspaso.crear({ numero: 1, origenId: CENTRO, destinoId: NORTE, lineas: [linea, linea], creadoPor: null, ahora: AHORA }),
      ).toThrow(TraspasoProductoRepetidoException);
    });

    it('nace en borrador, numerado por línea y sin mover nada', () => {
      const t = borrador();
      expect(t.estado).toBe('borrador');
      expect(t.lineas.map((l) => l.numeroLinea)).toEqual([1, 2]);
      expect(t.domainEvents).toEqual([]);
    });
  });

  describe('enviar', () => {
    it('saca del ORIGEN lo enviado, con referencia propia y sin dejarlo negativo', () => {
      const t = borrador();
      const movimientos = t.enviar(DEL_CENTRO, AHORA, LOCALES)!;

      expect(t.estado).toBe('enviado');
      expect(movimientos).toEqual([
        expect.objectContaining({
          sucursalId: CENTRO,
          productoId: COCA,
          tipo: 'salida',
          motivo: 'traspaso_salida',
          cantidad: 10,
          referenciaId: `traspaso:${t.id.toString()}:1:sale`,
          permitirNegativo: false,
        }),
        expect.objectContaining({ sucursalId: CENTRO, productoId: PAN, cantidad: 2.5 }),
      ]);
    });

    it('publica la guía con indicador 5, valorizada al costo copiado', () => {
      const t = borrador();
      t.enviar(DEL_CENTRO, AHORA, LOCALES);
      const [evento] = t.domainEvents as [TraspasoEnviado];

      expect(evento.eventName).toBe('traspaso.enviado');
      expect(evento.numero).toBe(7);
      expect(evento.origenNombre).toBe('Centro');
      expect(evento.guia).toMatchObject({
        indicadorTraslado: 5,
        receptor: { esElMismoNegocio: true },
        origen: { nombre: 'Centro', direccion: 'Freire 100' },
        destino: { nombre: 'Norte', direccion: 'Colón 200' },
        totales: { neto: 9000, exento: 0, iva: 1710, total: 10710 },
        fecha: AHORA.toISOString(),
      });
      // El pan no tenía costo: va en la guía, en cero.
      expect(evento.guia.lineas[1]).toMatchObject({ descripcion: 'Pan', cantidad: 2.5, unidad: 'kg', precioUnitario: 0 });
    });

    it('enviarlo de nuevo no vuelve a sacar nada', () => {
      const t = enviado();
      expect(t.enviar(DEL_CENTRO, AHORA, LOCALES)).toBeNull();
      expect(t.domainEvents).toEqual([]);
    });
  });

  describe('recibir', () => {
    it('completo: entra lo enviado al DESTINO, y si no tiene ficha se le abre', () => {
      const t = enviado();
      const movimientos = t.recibir(new Map(), DEL_NORTE, AHORA, LOCALES)!;

      expect(t.estado).toBe('recibido');
      expect(movimientos).toHaveLength(2);
      expect(movimientos.every((m) => m.sucursalId === NORTE && m.tipo === 'entrada' && m.abrirSiNoHay)).toBe(true);
      expect(t.domainEvents.map((e) => e.eventName)).toEqual(['traspaso.recibido']);
    });

    it('con diferencia: entra lo enviado y la diferencia sale como merma del destino', () => {
      const t = enviado();
      const movimientos = t.recibir(new Map([[1, 7]]), DEL_NORTE, AHORA, LOCALES)!;

      expect(t.estado).toBe('recibido_con_diferencias');
      expect(t.lineas[0].recibida).toBe(7);
      expect(t.lineas[1].recibida).toBe(2.5);
      expect(movimientos.filter((m) => m.productoId === COCA)).toEqual([
        expect.objectContaining({ tipo: 'entrada', motivo: 'traspaso_entrada', cantidad: 10 }),
        expect.objectContaining({
          sucursalId: NORTE,
          tipo: 'salida',
          motivo: 'merma',
          cantidad: 3,
          referenciaId: `traspaso:${t.id.toString()}:1:faltante`,
          // Lo que se perdió ya se perdió: si el destino venía en negativo, se ve.
          permitirNegativo: true,
        }),
      ]);
      const [recibido, faltante] = t.domainEvents as [TraspasoRecibido, TraspasoConFaltante];
      expect(recibido.conDiferencias).toBe(true);
      expect(faltante.eventName).toBe('traspaso.con-faltante');
      expect(faltante.faltantes).toEqual([{ productoId: COCA, descripcion: 'Coca 1,5 L', cantidad: 3, unidad: 'unidad' }]);
      expect(faltante.costo).toBe(2700);
    });

    it('recibirlo dos veces no mueve nada la segunda', () => {
      const t = enviado();
      t.recibir(new Map([[1, 7]]), DEL_NORTE, AHORA, LOCALES);
      t.pullDomainEvents();

      expect(t.recibir(new Map(), DEL_NORTE, AHORA, LOCALES)).toBeNull();
      expect(t.domainEvents).toEqual([]);
      // Y lo que se anotó la primera vez se queda.
      expect(t.lineas[0].recibida).toBe(7);
    });

    it('no se recibe más de lo enviado, ni negativo, y un número malo no deja nada marcado', () => {
      for (const malo of [11, -1, Number.NaN]) {
        const t = enviado();
        expect(() => t.recibir(new Map([[2, 1], [1, malo]]), DEL_NORTE, AHORA, LOCALES)).toThrow(
          TraspasoCantidadRecibidaInvalidaException,
        );
        expect(t.estado).toBe('enviado');
        expect(t.lineas.every((l) => l.recibida === null)).toBe(true);
      }
    });

    it('lo que no salió no se puede recibir', () => {
      expect(() => borrador().recibir(new Map(), DEL_NORTE, AHORA, LOCALES)).toThrow(TraspasoEnOtroEstadoException);
    });
  });

  describe('anular', () => {
    it('antes de enviar no mueve stock', () => {
      const t = borrador();
      expect(t.anular(DEL_CENTRO, AHORA, LOCALES)).toEqual([]);
      expect(t.estado).toBe('anulado');
      expect((t.domainEvents[0] as TraspasoAnulado).yaHabiaSalido).toBe(false);
    });

    it('ya enviado, la mercadería vuelve al ORIGEN', () => {
      const t = enviado();
      const movimientos = t.anular(ADMIN, AHORA, LOCALES)!;
      expect(movimientos.map((m) => [m.sucursalId, m.tipo, m.cantidad, m.referenciaId])).toEqual([
        [CENTRO, 'entrada', 10, `traspaso:${t.id.toString()}:1:vuelve`],
        [CENTRO, 'entrada', 2.5, `traspaso:${t.id.toString()}:2:vuelve`],
      ]);
      expect((t.domainEvents[0] as TraspasoAnulado).yaHabiaSalido).toBe(true);
    });

    it('lo recibido no se anula, y lo anulado no se envía', () => {
      const recibido = enviado();
      recibido.recibir(new Map(), DEL_NORTE, AHORA, LOCALES);
      expect(() => recibido.anular(ADMIN, AHORA, LOCALES)).toThrow(TraspasoEnOtroEstadoException);

      const anulado = borrador();
      anulado.anular(ADMIN, AHORA, LOCALES);
      expect(() => anulado.enviar(ADMIN, AHORA, LOCALES)).toThrow(TraspasoEnOtroEstadoException);
      expect(anulado.anular(ADMIN, AHORA, LOCALES)).toBeNull();
    });
  });

  describe('enviar y recibir de una', () => {
    it('sale del origen y entra completo al destino, en un solo paso', () => {
      const t = borrador();
      const movimientos = t.enviarYRecibir(ADMIN, AHORA, LOCALES)!;
      expect(t.estado).toBe('recibido');
      expect(movimientos.map((m) => [m.sucursalId, m.tipo])).toEqual([
        [CENTRO, 'salida'],
        [CENTRO, 'salida'],
        [NORTE, 'entrada'],
        [NORTE, 'entrada'],
      ]);
      expect((t.domainEvents[1] as TraspasoRecibido).deUna).toBe(true);
    });
  });

  describe('quién puede', () => {
    it('envía y anula cualquiera del origen; recibe cualquiera del destino', () => {
      const t = borrador();
      expect(() => t.autorizar('enviar', DEL_CENTRO, LOCALES)).not.toThrow();
      expect(() => t.autorizar('anular', DEL_CENTRO, LOCALES)).not.toThrow();
      expect(() => t.autorizar('recibir', DEL_NORTE, LOCALES)).not.toThrow();
    });

    it('el del destino no lo envía, el del origen no lo recibe, y uno de un tercer local ninguna', () => {
      const t = borrador();
      const delSur: QuienLoHace = { usuarioId: 'x', esAdmin: false, localActivo: SUR };
      expect(() => t.autorizar('enviar', DEL_NORTE, LOCALES)).toThrow(TraspasoDeOtroLocalException);
      expect(() => t.autorizar('recibir', DEL_CENTRO, LOCALES)).toThrow(TraspasoDeOtroLocalException);
      expect(() => t.autorizar('anular', delSur, LOCALES)).toThrow(/sale de Centro/);
      expect(() => t.autorizar('recibir', delSur, LOCALES)).toThrow(/de Norte/);
    });

    it('el administrador puede todo, desde donde esté parado', () => {
      const t = borrador();
      for (const accion of ['crear', 'enviar', 'recibir', 'anular'] as const) {
        expect(() => t.autorizar(accion, ADMIN, LOCALES)).not.toThrow();
      }
    });
  });
});
