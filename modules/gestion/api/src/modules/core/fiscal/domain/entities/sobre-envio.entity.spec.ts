import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TrackId } from '../value-objects/track-id.vo';
import { SobreEnvio } from './sobre-envio.entity';
import { TransicionSobreInvalidaException } from '../../fiscal.exceptions';

const ENVIADO_EN = new Date('2026-07-14T12:00:00.000Z');
const PRIMERA_CONSULTA = new Date('2026-07-14T12:10:00.000Z');

const sobreEnviado = () => {
  const sobre = SobreEnvio.crear({
    tipoSobre: 'boleta',
    rutEmisor: '76123456-0',
    cantidadDocumentos: 3,
    enviadoEn: ENVIADO_EN,
    primeraConsultaEn: PRIMERA_CONSULTA,
  });
  sobre.registrarEnvio(TrackId.crear('TRK-1'));
  return sobre;
};

describe('SobreEnvio', () => {
  it('nace ENVIANDO y sin track: la constancia existe antes de la llamada al proveedor (P4)', () => {
    const sobre = SobreEnvio.crear({
      tipoSobre: 'boleta',
      rutEmisor: '76123456-0',
      cantidadDocumentos: 3,
      enviadoEn: ENVIADO_EN,
      primeraConsultaEn: PRIMERA_CONSULTA,
    });
    expect(sobre.estado).toBe('enviando');
    expect(sobre.trackId).toBeNull();
  });

  it('registrarEnvio guarda el track y lo deja enviado; marcarFallido deja el rastro del intento', () => {
    const enviado = sobreEnviado();
    expect(enviado.estado).toBe('enviado');
    expect(enviado.trackId!.valor).toBe('TRK-1');
    // Un sobre ya enviado no puede volver a registrar envío ni marcarse fallido.
    expect(() => enviado.registrarEnvio(TrackId.crear('TRK-2'))).toThrow(TransicionSobreInvalidaException);
    expect(() => enviado.marcarFallido('tarde')).toThrow(TransicionSobreInvalidaException);

    const fallido = SobreEnvio.crear({
      tipoSobre: 'boleta',
      rutEmisor: '76123456-0',
      cantidadDocumentos: 3,
      enviadoEn: ENVIADO_EN,
      primeraConsultaEn: PRIMERA_CONSULTA,
    });
    fallido.marcarFallido('proveedor caído');
    expect(fallido.estado).toBe('fallido');
    expect(fallido.glosa).toBe('proveedor caído');
    expect(fallido.trackId).toBeNull();
  });

  it('con el envío registrado queda sin consultas ni veredicto, con la primera consulta agendada', () => {
    const sobre = sobreEnviado();
    expect(sobre.estado).toBe('enviado');
    expect(sobre.esBoleta()).toBe(true);
    expect(sobre.cantidadDocumentos).toBe(3);
    expect(sobre.intentosConsulta).toBe(0);
    expect(sobre.proximaConsultaEn).toBe(PRIMERA_CONSULTA);
    expect(sobre.ultimaConsultaEn).toBeNull();
    expect(sobre.veredicto).toBeNull();
  });

  it('registrarConsultaEnProceso cuenta el intento y reagenda', () => {
    const sobre = sobreEnviado();
    const ahora = new Date('2026-07-14T12:15:00.000Z');
    const proxima = new Date('2026-07-14T13:15:00.000Z');
    sobre.registrarConsultaEnProceso(ahora, proxima);
    expect(sobre.estado).toBe('enviado');
    expect(sobre.intentosConsulta).toBe(1);
    expect(sobre.ultimaConsultaEn).toBe(ahora);
    expect(sobre.proximaConsultaEn).toBe(proxima);
  });

  it('resolver guarda el veredicto y cierra el sobre', () => {
    const sobre = sobreEnviado();
    const ahora = new Date('2026-07-14T13:00:00.000Z');
    sobre.resolver({ aceptados: 2, rechazados: 1, reparos: 0 }, 'glosa del SII', ahora);
    expect(sobre.estado).toBe('resuelto');
    expect(sobre.veredicto).toEqual({ aceptados: 2, rechazados: 1, reparos: 0 });
    expect(sobre.glosa).toBe('glosa del SII');
    expect(sobre.intentosConsulta).toBe(1);
  });

  it('un sobre resuelto no admite más transiciones', () => {
    const sobre = sobreEnviado();
    sobre.resolver({ aceptados: 3, rechazados: 0, reparos: 0 }, null, new Date());
    expect(() => sobre.resolver({ aceptados: 3, rechazados: 0, reparos: 0 }, null, new Date())).toThrow(
      TransicionSobreInvalidaException,
    );
    expect(() => sobre.registrarConsultaEnProceso(new Date(), new Date())).toThrow(TransicionSobreInvalidaException);
    expect(() => sobre.agotarReintentos()).toThrow(TransicionSobreInvalidaException);
  });

  it('agotarReintentos deja el sobre sin_respuesta y reabrirParaConsulta lo devuelve a enviado', () => {
    const sobre = sobreEnviado();
    sobre.registrarConsultaEnProceso(new Date(), new Date());
    sobre.agotarReintentos();
    expect(sobre.estado).toBe('sin_respuesta');

    const ahora = new Date('2026-07-15T09:00:00.000Z');
    sobre.reabrirParaConsulta(ahora);
    expect(sobre.estado).toBe('enviado');
    expect(sobre.intentosConsulta).toBe(0);
    expect(sobre.proximaConsultaEn).toBe(ahora);
  });

  it('reabrirParaConsulta borra la glosa de la consulta anterior (hallazgo R2.7 del ciclo fiscal)', () => {
    // El sobre quedó en revisión con lo que dijo el SII (un VOF, un 106).
    const sobre = SobreEnvio.desdePersistencia(
      {
        tipoSobre: 'boleta',
        rutEmisor: '76123456-0',
        trackId: TrackId.crear('TRK-1'),
        estado: 'sin_respuesta',
        cantidadDocumentos: 3,
        enviadoEn: ENVIADO_EN,
        intentosConsulta: 12,
        proximaConsultaEn: PRIMERA_CONSULTA,
        ultimaConsultaEn: PRIMERA_CONSULTA,
        veredicto: null,
        glosa: 'VOF: el envío no se pudo validar',
      },
      UniqueEntityId.crear(),
    );

    sobre.reabrirParaConsulta(new Date('2026-07-15T09:00:00.000Z'));

    // Si la nueva ronda se agota sin veredicto, no arrastra lo que se dijo antes.
    expect(sobre.glosa).toBeNull();
    sobre.agotarReintentos();
    expect(sobre.glosa).toBeNull();
  });

  it('reabrirParaConsulta solo aplica a sobres sin_respuesta', () => {
    expect(() => sobreEnviado().reabrirParaConsulta(new Date())).toThrow(TransicionSobreInvalidaException);
  });

  it('desdePersistencia rehidrata sin eventos y conserva el estado', () => {
    const sobre = SobreEnvio.desdePersistencia(
      {
        tipoSobre: 'dte',
        rutEmisor: '76123456-0',
        trackId: TrackId.crear('TRK-7'),
        estado: 'resuelto',
        cantidadDocumentos: 10,
        enviadoEn: ENVIADO_EN,
        intentosConsulta: 2,
        proximaConsultaEn: PRIMERA_CONSULTA,
        ultimaConsultaEn: PRIMERA_CONSULTA,
        veredicto: { aceptados: 10, rechazados: 0, reparos: 0 },
        glosa: 'OK',
      },
      UniqueEntityId.desde('sobre-7'),
    );
    expect(sobre.id.toString()).toBe('sobre-7');
    expect(sobre.esBoleta()).toBe(false);
    expect(sobre.estado).toBe('resuelto');
    expect(sobre.domainEvents).toHaveLength(0);
  });
});
