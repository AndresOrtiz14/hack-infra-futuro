import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CafPorVencer } from '../events/caf-por-vencer.event';
import { FolioAsignado } from '../events/folio-asignado.event';

import { RangoFolios } from '../value-objects/rango-folios.vo';
import { TipoDte } from '../value-objects/tipo-dte.vo';
import { ArchivoCaf } from '../value-objects/archivo-caf.vo';
import { Caf } from './caf.entity';
import { CafAgotadoException, CafVencidoException } from '../../fiscal.exceptions';

// Las fechas de acá NO se construyen con `new Date(y, m, d)`, que es medianoche
// LOCAL y por lo tanto un instante distinto en cada máquina. Antes se hacía así
// con el argumento de que "no dependía del huso", y era al revés: los dos lados
// de la comparación se corrían juntos, así que el test pasaba en todos lados
// escondiendo que el CAF vencía en días distintos según dónde corriera.
//
// AUTORIZACION se arma como la arma el parser del CAF real: `new Date('...')`
// sobre la fecha sin hora del `<FA>`, o sea medianoche UTC.
const AUTORIZACION = new Date('2026-01-10T00:00:00.000Z');

// El CAF autorizado el 10-ene-2026 deja de servir el 10-jul-2026 (exclusivo).
const DIA_VENCIMIENTO = '2026-07-10';
const VENCIMIENTO = new Date('2026-07-10T00:00:00.000Z');

// Un `hoy` siempre es un instante real, y lo que decide es su DÍA CHILENO. Las
// 15:00 UTC son las 11:00 o 12:00 en Chile según el horario de verano: bien
// lejos de las dos medianoches, así que el día chileno de este instante es el
// que dice el string, corra donde corra el test.
const hoyEnChile = (dia: string) => new Date(`${dia}T15:00:00.000Z`);

const DENTRO_DE_VIGENCIA = hoyEnChile('2026-02-01');

const caf = (desde = 1, hasta = 3) =>
  Caf.crear({
    tipoDte: TipoDte.BOLETA,
    ambiente: AmbienteSii.CERTIFICACION,
    rango: RangoFolios.crear(desde, hasta),
    archivo: ArchivoCaf.crear({ contenidoXml: '<xml></xml>' }),
    fechaAutorizacion: AUTORIZACION,
  });

describe('Caf', () => {
  describe('creación (RN-07)', () => {
    it('nace sin folios entregados, con todo el rango disponible y sin eventos', () => {
      const c = caf(100, 199);
      expect(c.ultimoFolioAsignado).toBeNull();
      expect(c.foliosDisponibles()).toBe(100);
      expect(c.tipoDte.codigo).toBe(39);
      expect(c.domainEvents).toHaveLength(0);
    });

    it('el vencimiento es 6 meses después de la autorización (RN-08)', () => {
      const c = caf();
      expect(c.fechaVencimiento().getTime()).toBe(VENCIMIENTO.getTime());
    });
  });

  describe('asignarSiguienteFolio: secuencial sin huecos (RN-06)', () => {
    it('entrega desde..hasta en orden y agota el rango', () => {
      const c = caf(1, 3);
      expect(c.asignarSiguienteFolio(DENTRO_DE_VIGENCIA).valor).toBe(1);
      expect(c.asignarSiguienteFolio(DENTRO_DE_VIGENCIA).valor).toBe(2);
      expect(c.asignarSiguienteFolio(DENTRO_DE_VIGENCIA).valor).toBe(3);
      expect(c.foliosDisponibles()).toBe(0);
    });

    it('registra caf.folio_asignado con el folio y los disponibles restantes', () => {
      const c = caf(10, 12);
      c.asignarSiguienteFolio(DENTRO_DE_VIGENCIA);
      const eventos = c.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as FolioAsignado;
      expect(evento).toBeInstanceOf(FolioAsignado);
      expect(evento.eventName).toBe('caf.folio_asignado');
      expect(evento.aggregateId).toBe(c.id.toString());
      expect(evento.tipoDte).toBe(39);
      expect(evento.folio).toBe(10);
      expect(evento.foliosDisponibles).toBe(2);
      expect(evento.occurredOn).toBeInstanceOf(Date);
    });

    it('RN-09: agotado lanza CafAgotadoException', () => {
      const c = caf(1, 1);
      c.asignarSiguienteFolio(DENTRO_DE_VIGENCIA);
      expect(() => c.asignarSiguienteFolio(DENTRO_DE_VIGENCIA)).toThrow(CafAgotadoException);
    });

    it('RN-08: no asigna folios de un CAF vencido (justo a los 6 meses)', () => {
      const c = caf(1, 3);
      expect(() => c.asignarSiguienteFolio(hoyEnChile(DIA_VENCIMIENTO))).toThrow(CafVencidoException); // exactamente el vencimiento
      expect(c.ultimoFolioAsignado).toBeNull();
    });

    it('RN-08: tampoco pasado el vencimiento', () => {
      const c = caf(1, 3);
      expect(() => c.asignarSiguienteFolio(hoyEnChile('2026-08-01'))).toThrow(CafVencidoException);
    });

    it('el día anterior al vencimiento todavía asigna', () => {
      const c = caf(1, 3);
      expect(c.asignarSiguienteFolio(hoyEnChile('2026-07-09')).valor).toBe(1);
    });
  });

  describe('vencimiento y días restantes (reloj por parámetro)', () => {
    it('estaVencido según hoy', () => {
      const c = caf();
      expect(c.estaVencido(hoyEnChile('2026-06-01'))).toBe(false);
      expect(c.estaVencido(hoyEnChile(DIA_VENCIMIENTO))).toBe(true);
    });

    it('diasParaVencer cuenta días completos', () => {
      const c = caf();
      // del 2026-07-03 al 2026-07-10 = 7 días
      expect(c.diasParaVencer(hoyEnChile('2026-07-03'))).toBe(7);
    });
  });

  // El vencimiento se calculaba con `getDate()`/`setMonth()`, que son de
  // calendario LOCAL: el mismo CAF vencía en un día distinto según el huso del
  // proceso. Producción corre en UTC y las máquinas de desarrollo en Chile, así
  // que la regla daba dos respuestas y el CI quedó un mes en rojo por esto.
  describe('el vencimiento no depende del huso del servidor', () => {
    it('lee la autorización como el día que escribió el SII, no como instante local', () => {
      // Así llega desde el parser: el <FA> del CAF es una fecha sin hora y
      // `new Date('2026-01-10')` la vuelve medianoche UTC.
      const c = caf();
      expect(c.diaVencimiento()).toBe('2026-07-10');
    });

    it('la medianoche UTC del día de vencimiento todavía NO vence: en Chile son las 20:00 del día anterior', () => {
      // Este es exactamente el caso que tenía el CI en rojo. Con la aritmética
      // local, en UTC el CAF ya estaba muerto acá y en Chile seguía vivo.
      const c = caf(1, 3);
      const medianocheUtcDelVencimiento = new Date('2026-07-10T00:00:00.000Z');

      expect(c.estaVencido(medianocheUtcDelVencimiento)).toBe(false);
      expect(c.asignarSiguienteFolio(medianocheUtcDelVencimiento).valor).toBe(1);
    });

    it('vence cuando en Chile empieza el día del vencimiento', () => {
      const c = caf(1, 3);
      // 03:00 UTC del 10-jul son las 23:00 del 9-jul en Chile: todavía sirve.
      expect(c.estaVencido(new Date('2026-07-10T03:00:00.000Z'))).toBe(false);
      // 04:00 UTC ya es el 10-jul en Chile (UTC−4 en invierno): muerto.
      expect(c.estaVencido(new Date('2026-07-10T04:00:00.000Z'))).toBe(true);
    });

    it('si el mes destino es más corto, cae en su último día', () => {
      const c = Caf.crear({
        tipoDte: TipoDte.BOLETA,
        ambiente: AmbienteSii.CERTIFICACION,
        rango: RangoFolios.crear(1, 3),
        archivo: ArchivoCaf.crear({ contenidoXml: '<xml></xml>' }),
        fechaAutorizacion: new Date('2025-08-31T00:00:00.000Z'),
      });
      // 31-ago + 6 meses no existe (feb no tiene 31): se ajusta al 28.
      expect(c.diaVencimiento()).toBe('2026-02-28');
    });
  });

  describe('escalera de alertas: una vez por nivel (RN-11)', () => {
    it('nivelAlerta null lejos del vencimiento (>60 días)', () => {
      const c = caf();
      expect(c.nivelAlerta(hoyEnChile('2026-04-01'))).toBeNull(); // ~101 días
    });

    it('devuelve 60, 30, 15 y 7 al cruzar cada peldaño', () => {
      const c = caf();
      expect(c.nivelAlerta(hoyEnChile('2026-05-20'))).toBe(60); // ~51 días
      expect(c.nivelAlerta(hoyEnChile('2026-06-20'))).toBe(30); // ~20 días
      expect(c.nivelAlerta(hoyEnChile('2026-06-30'))).toBe(15); // ~10 días
      expect(c.nivelAlerta(hoyEnChile('2026-07-05'))).toBe(7); //  ~5 días
    });

    it('emite CafPorVencer una sola vez por peldaño', () => {
      const c = caf();

      c.evaluarAlertaVencimiento(hoyEnChile('2026-06-20')); // nivel 30
      const eventos = c.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as CafPorVencer;
      expect(evento).toBeInstanceOf(CafPorVencer);
      expect(evento.eventName).toBe('caf.por_vencer');
      expect(evento.nivel).toBe(30);
      expect(evento.tipoDte).toBe(39);
      expect(evento.foliosDisponibles).toBe(3);

      // mismo peldaño otra vez: no reemite
      c.evaluarAlertaVencimiento(hoyEnChile('2026-06-22'));
      expect(c.pullDomainEvents()).toHaveLength(0);
    });

    it('al escalar a un peldaño más urgente vuelve a emitir', () => {
      const c = caf();
      c.evaluarAlertaVencimiento(hoyEnChile('2026-05-20')); // 60
      expect(c.pullDomainEvents()).toHaveLength(1);
      c.evaluarAlertaVencimiento(hoyEnChile('2026-06-20')); // 30
      const eventos = c.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      expect((eventos[0] as CafPorVencer).nivel).toBe(30);
    });

    it('no emite si todavía falta más de 60 días', () => {
      const c = caf();
      c.evaluarAlertaVencimiento(hoyEnChile('2026-04-01'));
      expect(c.pullDomainEvents()).toHaveLength(0);
    });

    it('no emite por la escalera una vez vencido', () => {
      const c = caf();
      c.evaluarAlertaVencimiento(hoyEnChile('2026-08-01'));
      expect(c.pullDomainEvents()).toHaveLength(0);
    });
  });

  describe('rehidratación', () => {
    it('desdePersistencia restaura el consumo y no emite eventos', () => {
      const c = Caf.desdePersistencia(
        {
          tipoDte: TipoDte.BOLETA,
          ambiente: AmbienteSii.CERTIFICACION,
          rango: RangoFolios.crear(1, 100),
          archivo: ArchivoCaf.crear({ contenidoXml: '<xml></xml>' }),
          fechaAutorizacion: AUTORIZACION,
          ultimoFolioAsignado: 40,
          ultimoNivelNotificado: 60,
        },
        UniqueEntityId.desde('caf-1'),
      );
      expect(c.ultimoFolioAsignado).toBe(40);
      expect(c.foliosDisponibles()).toBe(60);
      expect(c.domainEvents).toHaveLength(0);
      // el siguiente folio continúa la secuencia sin huecos
      expect(c.asignarSiguienteFolio(DENTRO_DE_VIGENCIA).valor).toBe(41);
    });
  });
});
