import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EntidadAuditadaVaciaException } from '../../identidad.exceptions';
import { AccionAuditoria } from '../value-objects/accion-auditoria.vo';
import { RegistroAuditoria, RegistroAuditoriaProps } from './registro-auditoria.entity';

const crear = AccionAuditoria.desdeClave('crear');
const login = AccionAuditoria.desdeClave('login');

describe('RegistroAuditoria — creación (RN-12, RN-13)', () => {
  it('crea un registro completo con fecha inyectada', () => {
    const usuarioId = UniqueEntityId.crear();
    const cuando = new Date('2026-07-10T12:00:00Z');
    const registro = RegistroAuditoria.crear({
      usuarioId,
      accion: crear,
      entidad: 'Venta',
      objetoId: 'venta-123',
      detalle: 'Venta creada por $ 45.000',
      occurredOn: cuando,
    });
    expect(registro.usuarioId?.equals(usuarioId)).toBe(true);
    expect(registro.accion.clave).toBe('crear');
    expect(registro.entidad).toBe('venta');
    expect(registro.objetoId).toBe('venta-123');
    expect(registro.detalle).toBe('Venta creada por $ 45.000');
    expect(registro.occurredOn).toBe(cuando);
  });

  it('defaults: sin usuario (sistema), sin objeto, detalle vacío, occurredOn = ahora', () => {
    const antes = Date.now();
    const registro = RegistroAuditoria.crear({ accion: login, entidad: 'Sesion' });
    expect(registro.usuarioId).toBeNull();
    expect(registro.objetoId).toBeNull();
    expect(registro.detalle).toBe('');
    expect(registro.occurredOn.getTime()).toBeGreaterThanOrEqual(antes);
    expect(registro.occurredOn.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('normaliza la entidad con trim y en minúsculas: "Venta" y "venta" son la misma ficha', () => {
    // El backend sugería 'Venta' y la pantalla preguntaba por 'venta': como la
    // consulta es por igualdad, eran dos historiales del mismo objeto.
    const registro = RegistroAuditoria.crear({ accion: crear, entidad: '  Venta  ' });
    expect(registro.entidad).toBe('venta');
  });

  it('guarda qué fue, dónde, los datos, el origen y la clave para no duplicar', () => {
    const registro = RegistroAuditoria.crear({
      accion: AccionAuditoria.desdeClave('anular'),
      entidad: 'venta',
      que: ' venta.anulada ',
      sucursalId: 'local-1',
      datos: { folio: 12 },
      origen: 'evento',
      claveUnica: 'comprobante.anulado:v1:2026-10-18T12:00:00.000Z',
    });
    expect(registro.que).toBe('venta.anulada');
    expect(registro.sucursalId).toBe('local-1');
    expect(registro.datos).toEqual({ folio: 12 });
    expect(registro.origen).toBe('evento');
    expect(registro.claveUnica).toBe('comprobante.anulado:v1:2026-10-18T12:00:00.000Z');
  });

  it('RN-13: entidad vacía lanza EntidadAuditadaVaciaException', () => {
    expect(() => RegistroAuditoria.crear({ accion: crear, entidad: '' })).toThrow(
      EntidadAuditadaVaciaException,
    );
    expect(() => RegistroAuditoria.crear({ accion: crear, entidad: '   ' })).toThrow(
      EntidadAuditadaVaciaException,
    );
  });

  it('RN-12: es inmutable — no expone ningún método de mutación', () => {
    const registro = RegistroAuditoria.crear({ accion: crear, entidad: 'Venta' });
    const metodos = Object.getOwnPropertyNames(RegistroAuditoria.prototype).filter(
      (n) =>
        n !== 'constructor' &&
        typeof (registro as unknown as Record<string, unknown>)[n] === 'function',
    );
    expect(metodos).toEqual([]);
  });

  it('no registra eventos de dominio (el registro ES la bitácora)', () => {
    const registro = RegistroAuditoria.crear({ accion: crear, entidad: 'Venta' });
    expect(registro.pullDomainEvents()).toEqual([]);
  });

  it('desdePersistencia rehidrata tal cual, sin validar (el estado guardado ya fue válido)', () => {
    const props: RegistroAuditoriaProps = {
      usuarioId: null,
      usuarioNombre: null,
      accion: login,
      entidad: 'Sesion',
      objetoId: null,
      detalle: 'login de tomas',
      occurredOn: new Date('2026-01-01T00:00:00Z'),
      que: null,
      sucursalId: null,
      datos: null,
      origen: null,
      claveUnica: null,
    };
    const id = UniqueEntityId.desde('22222222-2222-2222-2222-222222222222');
    const registro = RegistroAuditoria.desdePersistencia(props, id);
    expect(registro.id.toString()).toBe('22222222-2222-2222-2222-222222222222');
    expect(registro.detalle).toBe('login de tomas');
    expect(registro.pullDomainEvents()).toEqual([]);
  });
});
