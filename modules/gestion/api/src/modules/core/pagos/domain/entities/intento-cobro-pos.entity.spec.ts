import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { IntentoCobroPos, MOTIVO_SIN_VENTA_POR_DEFECTO, SEGUNDOS_DE_ENVIO_EN_CURSO } from './intento-cobro-pos.entity';
import { PagoPosAprobadoEvent } from '../events/pago-pos-aprobado.event';
import { PagoPosRechazadoEvent } from '../events/pago-pos-rechazado.event';
import { PagoPosSinVentaEvent } from '../events/pago-pos-sin-venta.event';
import {
  CancelarEnLaMaquinaException,
  MontoCobroPosInvalidoException,
  TransicionIntentoPosInvalidaException,
} from '../../pagos.exceptions';

const CREADO = new Date('2026-08-09T12:00:00Z');
const VENTA = '7f000000-0000-4000-8000-00000000000a';
const LOCAL = '7f000000-0000-4000-8000-0000000000b1';
const CAJA = '7f000000-0000-4000-8000-0000000000c1';
const USUARIO = '7f000000-0000-4000-8000-0000000000d1';

const segundosDespues = (segundos: number) => new Date(CREADO.getTime() + segundos * 1_000);

function intentoDePrueba(monto = 10_000): IntentoCobroPos {
  return IntentoCobroPos.iniciar({
    terminalId: UniqueEntityId.crear(),
    ventaId: UniqueEntityId.desde(VENTA),
    monto: Money.desdePesos(monto),
    medioPago: null,
    descripcion: null,
    sucursalId: UniqueEntityId.desde(LOCAL),
    cajaId: UniqueEntityId.desde(CAJA),
    usuarioId: UniqueEntityId.desde(USUARIO),
    creado: CREADO,
    vence: segundosDespues(180),
  });
}

describe('IntentoCobroPos', () => {
  it('nace pendiente, en la versión 0 y sin eventos, con su local, caja y usuario', () => {
    const intento = intentoDePrueba();

    expect(intento.estado.codigo).toBe('pendiente');
    expect(intento.version).toBe(0);
    expect(intento.domainEvents).toHaveLength(0);
    expect(intento.sucursalId?.toString()).toBe(LOCAL);
    expect(intento.cajaId?.toString()).toBe(CAJA);
    expect(intento.usuarioId?.toString()).toBe(USUARIO);
  });

  it('no se puede mandar $0 ni negativo a la máquina', () => {
    expect(() => intentoDePrueba(0)).toThrow(MontoCobroPosInvalidoException);
    expect(() => intentoDePrueba(-500)).toThrow(MontoCobroPosInvalidoException);
  });

  it('al aprobarse publica pago-pos.aprobado con la forma que escuchan la venta y la caja', () => {
    const intento = intentoDePrueba(12_990);
    intento.aplicarRespuesta({ estado: 'en_terminal', referenciaProveedor: 'ORD-1' }, segundosDespues(1));

    intento.aplicarRespuesta(
      {
        estado: 'aprobado',
        autorizacion: 'A123',
        tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'credito' },
        respuesta: { status: 'processed' },
      },
      segundosDespues(20),
    );

    expect(intento.estado.codigo).toBe('aprobado');
    expect(intento.resueltoEn).toEqual(segundosDespues(20));
    const [evento] = intento.domainEvents as PagoPosAprobadoEvent[];
    expect(evento.eventName).toBe('pago-pos.aprobado');
    expect({ ...evento }).toEqual({
      eventName: 'pago-pos.aprobado',
      aggregateId: intento.id.toString(),
      intentoId: intento.id.toString(),
      ventaId: VENTA,
      terminalId: intento.terminalId.toString(),
      sucursalId: LOCAL,
      usuarioId: USUARIO,
      monto: 12_990,
      tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'credito' },
      autorizacion: 'A123',
      referenciaProveedor: 'ORD-1',
      occurredOn: segundosDespues(20),
    });
  });

  it('al rechazarse publica pago-pos.rechazado con el motivo', () => {
    const intento = intentoDePrueba();
    intento.marcarEnTerminal(null);

    intento.aplicarRespuesta({ estado: 'rechazado', motivoRechazo: 'Fondos insuficientes' }, segundosDespues(30));

    expect(intento.estado.codigo).toBe('rechazado');
    expect(intento.motivoRechazo).toBe('Fondos insuficientes');
    const [evento] = intento.domainEvents as PagoPosRechazadoEvent[];
    expect(evento.eventName).toBe('pago-pos.rechazado');
    expect(evento.motivo).toBe('Fondos insuficientes');
    expect(evento.ventaId).toBe(VENTA);
  });

  it('un cobro que terminó no acepta más respuestas ni se cancela', () => {
    const intento = intentoDePrueba();
    intento.aplicarRespuesta({ estado: 'aprobado' }, segundosDespues(10));

    expect(() => intento.aplicarRespuesta({ estado: 'aprobado' }, segundosDespues(11))).toThrow(
      TransicionIntentoPosInvalidaException,
    );
    expect(() => intento.cancelar(segundosDespues(11), { laMaquinaLoConfirma: false })).toThrow(
      TransicionIntentoPosInvalidaException,
    );
  });

  it('M0-RF2: si el envío no contesta queda sin respuesta, nunca rechazado, y el pago real manda después', () => {
    const intento = intentoDePrueba();

    intento.marcarSinRespuesta();
    expect(intento.estado.codigo).toBe('sin_respuesta');
    expect(intento.domainEvents).toHaveLength(0);

    intento.aplicarRespuesta({ estado: 'aprobado', autorizacion: 'TARDE' }, segundosDespues(40));
    expect(intento.estado.codigo).toBe('aprobado');
  });

  it('Mercado Pago pide mirar la máquina: un cobro en la máquina pasa a sin respuesta', () => {
    const intento = intentoDePrueba();
    intento.marcarEnTerminal('ORD-1');

    intento.aplicarRespuesta({ estado: 'sin_respuesta' }, segundosDespues(40));

    expect(intento.estado.codigo).toBe('sin_respuesta');
    expect(intento.referenciaProveedor).toBe('ORD-1');
  });

  it('expira solo cuando venció la espera, y sigue siendo aprobable', () => {
    const intento = intentoDePrueba();
    intento.marcarEnTerminal(null);

    expect(intento.expirarSiVencio(segundosDespues(60))).toBe(false);
    expect(intento.expirarSiVencio(segundosDespues(300))).toBe(true);
    expect(intento.estado.codigo).toBe('expirado');

    // La máquina siguió andando sin señal y el cliente pagó: el pago manda.
    intento.aplicarRespuesta({ estado: 'aprobado' }, segundosDespues(301));
    expect(intento.estado.codigo).toBe('aprobado');
  });

  it('un expirado que el proveedor dice tener sigue expirado, pero se queda con la referencia', () => {
    const intento = intentoDePrueba();
    intento.marcarSinRespuesta();
    intento.expirarSiVencio(segundosDespues(200));

    intento.aplicarRespuesta({ estado: 'en_terminal', referenciaProveedor: 'ORD-9' }, segundosDespues(201));

    expect(intento.estado.codigo).toBe('expirado');
    expect(intento.referenciaProveedor).toBe('ORD-9');
  });

  describe('cancelar (se cancela donde se puede)', () => {
    it('si no llegó a la máquina, se cancela aquí', () => {
      const pendiente = intentoDePrueba();
      pendiente.cancelar(segundosDespues(2), { laMaquinaLoConfirma: false });
      expect(pendiente.estado.codigo).toBe('cancelado');

      const sinRespuesta = intentoDePrueba();
      sinRespuesta.marcarSinRespuesta();
      sinRespuesta.cancelar(segundosDespues(40), { laMaquinaLoConfirma: false });
      expect(sinRespuesta.estado.codigo).toBe('cancelado');
      expect(sinRespuesta.resueltoEn).toEqual(segundosDespues(40));
    });

    it('si la máquina lo tiene, se cancela en la máquina', () => {
      const enTerminal = intentoDePrueba();
      enTerminal.marcarEnTerminal('ORD-1');
      expect(() => enTerminal.cancelar(segundosDespues(5), { laMaquinaLoConfirma: false })).toThrow(
        CancelarEnLaMaquinaException,
      );
      expect(enTerminal.estado.codigo).toBe('en_terminal');

      const expirado = intentoDePrueba();
      expirado.marcarSinRespuesta();
      expirado.expirarSiVencio(segundosDespues(200));
      expect(() => expirado.cancelar(segundosDespues(201), { laMaquinaLoConfirma: true })).toThrow(
        CancelarEnLaMaquinaException,
      );
    });

    it('dice dónde se cancela mientras está vivo, y nada cuando terminó', () => {
      const intento = intentoDePrueba();
      expect(intento.dondeCancelar()).toBe('aqui');
      intento.marcarEnTerminal(null);
      expect(intento.dondeCancelar()).toBe('en_la_maquina');
      intento.marcarSinRespuesta();
      expect(intento.dondeCancelar()).toBe('aqui');
      intento.aplicarRespuesta({ estado: 'cancelado' }, segundosDespues(50));
      expect(intento.dondeCancelar()).toBeNull();
    });
  });

  it('mientras se manda, nadie más lo toca; después sí', () => {
    const intento = intentoDePrueba();

    expect(intento.seEstaMandando(segundosDespues(SEGUNDOS_DE_ENVIO_EN_CURSO - 1))).toBe(true);
    expect(intento.seEstaMandando(segundosDespues(SEGUNDOS_DE_ENVIO_EN_CURSO))).toBe(false);
    intento.marcarEnTerminal(null);
    expect(intento.seEstaMandando(segundosDespues(1))).toBe(false);
  });

  it('respeta el intervalo entre consultas al proveedor', () => {
    const intento = intentoDePrueba();
    expect(intento.tocaConsultar(segundosDespues(1), 60)).toBe(true);

    intento.registrarConsulta(segundosDespues(1));

    expect(intento.tocaConsultar(segundosDespues(30), 60)).toBe(false);
    expect(intento.tocaConsultar(segundosDespues(61), 60)).toBe(true);
  });

  describe('M0-RF6: la venta del aprobado se revisa una vez', () => {
    it('si la venta quedó hecha, se marca revisada y no avisa', () => {
      const intento = intentoDePrueba();
      intento.aplicarRespuesta({ estado: 'aprobado' }, segundosDespues(20));
      intento.pullDomainEvents();

      intento.revisarVenta(true, segundosDespues(700));

      expect(intento.ventaRevisadaEn).toEqual(segundosDespues(700));
      expect(intento.sinVentaDesde).toBeNull();
      expect(intento.domainEvents).toHaveLength(0);
    });

    it('si no quedó hecha, entra a la bandeja y avisa UNA vez', () => {
      const intento = intentoDePrueba(4_500);
      intento.aplicarRespuesta({ estado: 'aprobado' }, segundosDespues(20));
      intento.pullDomainEvents();

      intento.revisarVenta(false, segundosDespues(700));
      intento.revisarVenta(false, segundosDespues(800));

      expect(intento.sinVentaDesde).toEqual(segundosDespues(700));
      const eventos = intento.domainEvents as PagoPosSinVentaEvent[];
      expect(eventos.map((e) => e.eventName)).toEqual(['pago-pos.cobro-sin-venta']);
      expect(eventos[0]).toMatchObject({ ventaId: VENTA, monto: 4_500, aprobadoEn: segundosDespues(20) });
    });

    it('sin motivo dice lo único que se sabe: la máquina cobró y no hay boleta', () => {
      const intento = intentoDePrueba();
      intento.aplicarRespuesta({ estado: 'aprobado' }, segundosDespues(20));
      intento.pullDomainEvents();

      intento.revisarVenta(false, segundosDespues(700));

      expect(intento.motivoSinVenta).toBe(MOTIVO_SIN_VENTA_POR_DEFECTO);
    });

    it('con motivo, la bandeja y el aviso dicen por qué no se pudo emitir', () => {
      const intento = intentoDePrueba();
      intento.aplicarRespuesta({ estado: 'aprobado' }, segundosDespues(20));
      intento.pullDomainEvents();

      intento.revisarVenta(false, segundosDespues(30), 'La venta se anuló mientras el cliente pagaba en la máquina.');

      expect(intento.motivoSinVenta).toBe('La venta se anuló mientras el cliente pagaba en la máquina.');
      const [aviso] = intento.domainEvents as PagoPosSinVentaEvent[];
      expect(aviso.motivo).toBe('La venta se anuló mientras el cliente pagaba en la máquina.');
    });
  });

  it('cada guardado deja la versión siguiente', () => {
    const intento = intentoDePrueba();

    intento.confirmarGuardado();
    intento.confirmarGuardado();

    expect(intento.version).toBe(2);
  });
});
