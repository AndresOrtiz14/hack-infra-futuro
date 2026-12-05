import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Email } from '@shared/domain/value-objects/email.vo';
import { UsuarioActivadoEvent } from '../events/usuario-activado.event';
import { UsuarioCreadoEvent } from '../events/usuario-creado.event';
import { UsuarioDesactivadoEvent } from '../events/usuario-desactivado.event';
import {
  UltimoAdminException,
  UsuarioNoEsAdminException,
  UsuarioYaActivoException,
  UsuarioYaEsAdminException,
  UsuarioYaInactivoException,
} from '../../identidad.exceptions';
import { ModuloSistema } from '../value-objects/modulo-sistema.vo';
import { NombreUsuario } from '../value-objects/nombre-usuario.vo';
import { PasswordHash } from '../value-objects/password-hash.vo';
import { Usuario, UsuarioProps } from './usuario.entity';

const ventas = ModuloSistema.desdeClave('ventas');
const remitos = ModuloSistema.desdeClave('remitos');
const auditoria = ModuloSistema.desdeClave('auditoria');
const AHORA_DEGRADAR = new Date('2026-10-18T12:00:00Z');

function crearUsuario(overrides: Partial<Parameters<typeof Usuario.crear>[0]> = {}): Usuario {
  return Usuario.crear({
    username: NombreUsuario.crear('tomas'),
    passwordHash: PasswordHash.crear('hash-1'),
    nombre: 'Tomás',
    ...overrides,
  });
}

describe('Usuario — creación', () => {
  it('crea con defaults: activo, no admin, sin email, sin módulos', () => {
    const u = crearUsuario();
    expect(u.activo).toBe(true);
    expect(u.esAdmin).toBe(false);
    expect(u.email).toBeNull();
    expect(u.modulosPermitidos).toEqual([]);
    expect(u.nombre).toBe('Tomás');
  });

  it('registra usuario.creado con id, username y esAdmin en el payload', () => {
    const u = crearUsuario({ esAdmin: true });
    const eventos = u.pullDomainEvents();
    expect(eventos).toHaveLength(1);
    const evento = eventos[0] as UsuarioCreadoEvent;
    expect(evento.eventName).toBe('usuario.creado');
    expect(evento.aggregateId).toBe(u.id.toString());
    expect(evento.username).toBe('tomas');
    expect(evento.esAdmin).toBe(true);
    expect(evento.occurredOn).toBeInstanceOf(Date);
  });

  it('acepta email opcional y módulos iniciales sin duplicados', () => {
    const u = crearUsuario({
      email: Email.crear('tomas@gestio.cl'),
      modulosPermitidos: [ventas, remitos, ModuloSistema.desdeClave('ventas')],
    });
    expect(u.email?.valor).toBe('tomas@gestio.cl');
    expect(u.modulosPermitidos).toHaveLength(2);
  });

  it('desdePersistencia rehidrata sin registrar eventos', () => {
    const props: UsuarioProps = {
      username: NombreUsuario.crear('danilo'),
      email: null,
      nombre: 'Danilo',
      passwordHash: PasswordHash.crear('hash-2'),
      esAdmin: true,
      activo: false,
      modulosPermitidos: [ventas],
      sucursalId: null,
      comisionPorcentaje: null,
      emailVerificadoEl: null,
    };
    const id = UniqueEntityId.desde('11111111-1111-1111-1111-111111111111');
    const u = Usuario.desdePersistencia(props, id);
    expect(u.pullDomainEvents()).toEqual([]);
    expect(u.id.toString()).toBe('11111111-1111-1111-1111-111111111111');
    expect(u.activo).toBe(false);
    expect(u.esAdmin).toBe(true);
  });

  it('desdePersistencia no repite un módulo: dos claves de antes que se juntaron dan una', () => {
    // `notas_credito` y `notas_debito` guardadas antes del 24-10-2026 llegan
    // las dos como "Notas de crédito y débito".
    const props: UsuarioProps = {
      username: NombreUsuario.crear('rosa'),
      email: null,
      nombre: 'Rosa',
      passwordHash: PasswordHash.crear('hash-3'),
      esAdmin: false,
      activo: true,
      modulosPermitidos: [ModuloSistema.desdeClave('notas_credito'), ModuloSistema.desdeClave('notas_debito')],
      sucursalId: null,
      comisionPorcentaje: null,
      emailVerificadoEl: null,
    };
    const u = Usuario.desdePersistencia(props, UniqueEntityId.crear());
    expect(u.modulosPermitidos.map((m) => m.clave)).toEqual(['notas_credito']);
  });
});

describe('Usuario — activar/desactivar (RN-05, RN-07)', () => {
  it('desactivar a un usuario común lo deja inactivo y registra usuario.desactivado', () => {
    const u = crearUsuario();
    u.pullDomainEvents();
    u.desactivar(false);
    expect(u.activo).toBe(false);
    const eventos = u.pullDomainEvents();
    expect(eventos).toHaveLength(1);
    const evento = eventos[0] as UsuarioDesactivadoEvent;
    expect(evento.eventName).toBe('usuario.desactivado');
    expect(evento.aggregateId).toBe(u.id.toString());
    expect(evento.username).toBe('tomas');
  });

  it('un admin puede desactivarse si NO es el último activo', () => {
    const u = crearUsuario({ esAdmin: true });
    u.desactivar(false);
    expect(u.activo).toBe(false);
  });

  it('RN-05: desactivar al último admin activo lanza UltimoAdminException', () => {
    const u = crearUsuario({ esAdmin: true });
    expect(() => u.desactivar(true)).toThrow(UltimoAdminException);
    expect(u.activo).toBe(true);
  });

  it('esUltimoAdminActivo no afecta a usuarios comunes', () => {
    const u = crearUsuario();
    u.desactivar(true);
    expect(u.activo).toBe(false);
  });

  it('RN-07: desactivar dos veces lanza UsuarioYaInactivoException', () => {
    const u = crearUsuario();
    u.desactivar(false);
    expect(() => u.desactivar(false)).toThrow(UsuarioYaInactivoException);
  });

  it('activar a un inactivo registra usuario.activado', () => {
    const u = crearUsuario();
    u.desactivar(false);
    u.pullDomainEvents();
    u.activar(new Date('2026-11-13T12:00:00Z'));
    expect(u.activo).toBe(true);
    const eventos = u.pullDomainEvents();
    expect(eventos).toHaveLength(1);
    expect((eventos[0] as UsuarioActivadoEvent).eventName).toBe('usuario.activado');
    expect((eventos[0] as UsuarioActivadoEvent).username).toBe('tomas');
  });

  it('RN-07: activar a un activo lanza UsuarioYaActivoException', () => {
    const u = crearUsuario();
    expect(() => u.activar(new Date('2026-11-13T12:00:00Z'))).toThrow(UsuarioYaActivoException);
  });

  it('volver a activar corta las sesiones firmadas antes: el teléfono perdido no vuelve a entrar', () => {
    const vuelve = new Date('2026-11-13T12:00:00Z');
    const segundo = Math.floor(vuelve.getTime() / 1000);
    const u = crearUsuario();
    u.desactivar(false);
    expect(u.credencialesCambiadasEl).toBeNull();

    u.activar(vuelve);

    // La sesión que tenía abierta antes de que la desactivaran ya no sirve...
    expect(u.aceptaSesionFirmadaEl(segundo - 2 * 24 * 3600)).toBe(false);
    expect(u.aceptaSesionFirmadaEl(segundo - 1)).toBe(false);
    // ...y la que saque al entrar de nuevo, sí.
    expect(u.aceptaSesionFirmadaEl(segundo)).toBe(true);
  });
});

describe('Usuario — módulos permitidos (RN-08, RN-09, RN-10)', () => {
  it('otorgarModulos agrega sin duplicar (idempotente)', () => {
    const u = crearUsuario({ modulosPermitidos: [ventas] });
    u.otorgarModulos([ventas, remitos]);
    u.otorgarModulos([remitos]);
    expect(u.modulosPermitidos.map((m) => m.clave)).toEqual(['ventas', 'remitos']);
  });

  it('revocarModulos quita los indicados e ignora los ausentes', () => {
    const u = crearUsuario({ modulosPermitidos: [ventas, remitos] });
    u.revocarModulos([ventas, auditoria]);
    expect(u.modulosPermitidos.map((m) => m.clave)).toEqual(['remitos']);
  });

  it('el getter devuelve una copia: mutarla no toca el agregado', () => {
    const u = crearUsuario({ modulosPermitidos: [ventas] });
    u.modulosPermitidos.push(remitos);
    expect(u.modulosPermitidos).toHaveLength(1);
  });

  it('puedeAcceder: usuario común solo a lo otorgado', () => {
    const u = crearUsuario({ modulosPermitidos: [ventas] });
    expect(u.puedeAcceder(ventas)).toBe(true);
    expect(u.puedeAcceder(remitos)).toBe(false);
  });

  it('RN-09: el admin accede a todo sin depender de modulosPermitidos', () => {
    const u = crearUsuario({ esAdmin: true });
    expect(u.puedeAcceder(ventas)).toBe(true);
    expect(u.puedeAcceder(auditoria)).toBe(true);
  });

  it('RN-10: un usuario inactivo no accede a nada, ni siendo admin', () => {
    const u = crearUsuario({ esAdmin: true, modulosPermitidos: [ventas] });
    u.desactivar(false);
    expect(u.puedeAcceder(ventas)).toBe(false);
  });
});

describe('Usuario — rol admin (RN-11)', () => {
  it('promoverAAdmin convierte a un usuario común', () => {
    const u = crearUsuario();
    u.promoverAAdmin();
    expect(u.esAdmin).toBe(true);
  });

  it('promoverAAdmin sobre un admin lanza UsuarioYaEsAdminException', () => {
    const u = crearUsuario({ esAdmin: true });
    expect(() => u.promoverAAdmin()).toThrow(UsuarioYaEsAdminException);
  });

  it('degradar a un admin (no último) lo vuelve usuario común', () => {
    const u = crearUsuario({ esAdmin: true });
    u.degradar(false, AHORA_DEGRADAR);
    expect(u.esAdmin).toBe(false);
  });

  it('RN-11: degradar a un no-admin lanza UsuarioNoEsAdminException', () => {
    const u = crearUsuario();
    expect(() => u.degradar(false, AHORA_DEGRADAR)).toThrow(UsuarioNoEsAdminException);
  });

  it('RN-11: degradar al último admin activo lanza UltimoAdminException', () => {
    const u = crearUsuario({ esAdmin: true });
    expect(() => u.degradar(true, AHORA_DEGRADAR)).toThrow(UltimoAdminException);
    expect(u.esAdmin).toBe(true);
  });

  it('un admin YA inactivo sí se puede degradar (no cuenta como admin activo)', () => {
    const props: UsuarioProps = {
      username: NombreUsuario.crear('exadmin'),
      email: null,
      nombre: '',
      passwordHash: PasswordHash.crear('hash-3'),
      esAdmin: true,
      activo: false,
      modulosPermitidos: [],
      sucursalId: null,
      comisionPorcentaje: null,
      emailVerificadoEl: null,
    };
    const u = Usuario.desdePersistencia(props, UniqueEntityId.crear());
    u.degradar(true, AHORA_DEGRADAR);
    expect(u.esAdmin).toBe(false);
  });
});

describe('Usuario — contraseña (RN-03)', () => {
  it('cambiarPasswordHash reemplaza el hash opaco', () => {
    const u = crearUsuario();
    const nuevo = PasswordHash.crear('hash-nuevo');
    u.cambiarPasswordHash(nuevo, new Date('2026-10-03T12:00:00Z'));
    expect(u.passwordHash.equals(nuevo)).toBe(true);
  });

  it('CAMBIAR LA CLAVE CORTA LAS SESIONES firmadas antes, y no las de después', () => {
    // Sin esto, quien sospechaba que le habían visto la clave la cambiaba y el
    // que la vio seguía adentro con la sesión que ya tenía abierta.
    const u = crearUsuario();
    expect(u.aceptaSesionFirmadaEl(1)).toBe(true);

    const cambio = new Date('2026-10-03T12:00:00.750Z');
    u.cambiarPasswordHash(PasswordHash.crear('hash-nuevo'), cambio);

    const segundoDelCambio = Math.floor(cambio.getTime() / 1000);
    expect(u.credencialesCambiadasEl).toEqual(cambio);
    expect(u.aceptaSesionFirmadaEl(segundoDelCambio - 1)).toBe(false);
    // La sesión nueva que se entrega en el mismo segundo del cambio sirve.
    expect(u.aceptaSesionFirmadaEl(segundoDelCambio)).toBe(true);
    expect(u.aceptaSesionFirmadaEl(undefined)).toBe(false);
  });
});

describe('Usuario — el local donde trabaja corta las sesiones', () => {
  const CENTRO = '11111111-1111-4111-8111-111111111111';
  const NORTE = '22222222-2222-4222-8222-222222222222';
  const cambio = new Date('2026-10-18T15:00:00Z');
  const segundo = Math.floor(cambio.getTime() / 1000);

  it('cambiarle el local corta las sesiones firmadas antes', () => {
    // El token lleva el local y dura ocho horas: sin el corte, quien pasó al
    // Norte seguía vendiendo en el Centro hasta el día siguiente.
    const u = crearUsuario({ sucursalId: CENTRO });
    expect(u.asignarSucursal(NORTE, cambio)).toBe(true);
    expect(u.sucursalId).toBe(NORTE);
    expect(u.aceptaSesionFirmadaEl(segundo - 1)).toBe(false);
    expect(u.aceptaSesionFirmadaEl(segundo)).toBe(true);
  });

  it('reenviar el mismo local no corta nada', () => {
    const u = crearUsuario({ sucursalId: CENTRO });
    expect(u.asignarSucursal(CENTRO, cambio)).toBe(false);
    expect(u.credencialesCambiadasEl).toBeNull();
  });

  it('quitarle el rol de administrador corta sus sesiones', () => {
    // Su token decía que podía mirar todos los locales.
    const u = crearUsuario({ esAdmin: true });
    u.degradar(false, cambio);
    expect(u.aceptaSesionFirmadaEl(segundo - 1)).toBe(false);
  });
});

describe('Usuario — una persona en varios locales (24-10-2026)', () => {
  const CENTRO = '11111111-1111-4111-8111-111111111111';
  const NORTE = '22222222-2222-4222-8222-222222222222';
  const SUR = '33333333-3333-4333-8333-333333333333';
  const cambio = new Date('2026-10-24T15:00:00Z');
  const segundo = Math.floor(cambio.getTime() / 1000);

  it('sumarle un local a los que ya tiene no le cierra la sesión', () => {
    const u = crearUsuario({ sucursalId: CENTRO });
    expect(u.asignarLocales(CENTRO, [NORTE], cambio)).toEqual({ cambio: true, cortadas: false });
    expect(u.locales).toEqual([CENTRO, NORTE]);
    expect(u.credencialesCambiadasEl).toBeNull();
  });

  it('quitarle uno de sus locales sí, igual que cambiarle el principal', () => {
    const u = crearUsuario({ sucursalId: CENTRO, otrosLocales: [NORTE, SUR] });
    expect(u.asignarLocales(CENTRO, [SUR], cambio)).toEqual({ cambio: true, cortadas: true });
    expect(u.aceptaSesionFirmadaEl(segundo - 1)).toBe(false);

    const otro = crearUsuario({ sucursalId: CENTRO, otrosLocales: [NORTE] });
    expect(otro.asignarLocales(NORTE, [CENTRO], cambio).cortadas).toBe(true);
  });

  it('el principal no se repite en los otros, y "todos" no tiene otros', () => {
    const u = crearUsuario({ sucursalId: CENTRO, otrosLocales: [CENTRO, NORTE, NORTE] });
    expect(u.otrosLocales).toEqual([NORTE]);
    u.asignarLocales(null, [NORTE], cambio);
    expect(u.locales).toEqual([]);
    expect(u.otrosLocales).toEqual([]);
  });

  it('reenviar los mismos locales no cambia nada', () => {
    const u = crearUsuario({ sucursalId: CENTRO, otrosLocales: [NORTE] });
    expect(u.asignarLocales(CENTRO, [NORTE], cambio)).toEqual({ cambio: false, cortadas: false });
  });
});

describe('Usuario — correo confirmado', () => {
  const crearConCorreo = () => {
    const u = Usuario.crear({
      username: NombreUsuario.crear('dueno'),
      passwordHash: PasswordHash.crear('hash'),
      email: Email.crear('dueno@negocio.cl'),
      esAdmin: true,
    });
    u.confirmarCorreo(new Date('2026-09-01T12:00:00Z'));
    return u;
  };

  it('UN CORREO NUEVO NACE SIN CONFIRMAR: si no, un admin redirigía la recuperación de la clave del dueño', () => {
    const u = crearConCorreo();

    u.corregir({ email: Email.crear('otro-admin@gmail.com') });

    expect(u.email?.valor).toBe('otro-admin@gmail.com');
    expect(u.emailVerificadoEl).toBeNull();
  });

  it('corregir sin cambiar el correo (o cambiando solo mayúsculas) no le saca la confirmación', () => {
    const u = crearConCorreo();

    u.corregir({ nombre: 'Don Claudio', email: Email.crear('DUENO@negocio.cl') });

    expect(u.emailVerificadoEl).not.toBeNull();
  });

  it('sacarle el correo también le saca la confirmación', () => {
    const u = crearConCorreo();

    u.corregir({ email: null });

    expect(u.emailVerificadoEl).toBeNull();
  });
});
