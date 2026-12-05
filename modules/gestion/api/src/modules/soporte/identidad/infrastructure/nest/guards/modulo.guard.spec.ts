import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ModuloGuard } from './modulo.guard';
import { MODULO_DEL_NEGOCIO_KEY, MODULO_LIBRE_KEY, MODULOS_REQUERIDOS_KEY, type ModuloDelNegocioDeclarado } from './requiere-modulo.decorator';
import { TokenAcceso } from '@modules/identidad/domain/value-objects/token-acceso.vo';
import { AlcanceDelNegocio, AlcanceDelNegocioPort } from '../../../application/ports/alcance-del-negocio.port';
import {
  ModuloApagadoException,
  ModuloFueraDelPlanException,
  ModuloNoOtorgadoException,
} from '../../../identidad.exceptions';

/**
 * El guard que hace valer los módulos: otorgados a la persona, encendidos en el
 * negocio y dentro de su plan. Lo que se prueba acá es la decisión, no el
 * cableado de Nest: el `Reflector` se stubea con lo que el decorador habría
 * dejado en la metadata, y el alcance del negocio con lo que contestaría tenancy.
 */
describe('ModuloGuard', () => {
  const contexto = (usuario: TokenAcceso | undefined): ExecutionContext =>
    ({
      getHandler: () => () => undefined,
      getClass: () => class {},
      switchToHttp: () => ({ getRequest: () => ({ user: usuario }) }),
    }) as unknown as ExecutionContext;

  /**
   * El guard lee dos claves de metadata; el stub responde según cuál le pidan.
   * Sin `alcance` el negocio es uno que no se sabe (no está en la tabla): se
   * decide solo con lo otorgado, como antes.
   */
  const guard = (
    requeridos: string[] | undefined,
    libre = false,
    alcance: AlcanceDelNegocio | null = null,
    delNegocio?: ModuloDelNegocioDeclarado,
  ) => {
    const reflector = {
      getAllAndOverride: (clave: string) =>
        clave === MODULO_LIBRE_KEY ? libre : clave === MODULOS_REQUERIDOS_KEY ? requeridos : clave === MODULO_DEL_NEGOCIO_KEY ? delNegocio : undefined,
    } as unknown as Reflector;
    const puerto: AlcanceDelNegocioPort = { alcanceDe: () => Promise.resolve(alcance) };
    return new ModuloGuard(reflector, puerto);
  };

  const usuario = (props: { esAdmin?: boolean; modulos?: string[] }) =>
    TokenAcceso.crear({
      usuarioId: 'u-1',
      tenantId: 't-1',
      esAdmin: props.esAdmin ?? false,
      modulos: props.modulos ?? [],
    });

  describe('lo que la ruta declara', () => {
    it('RECHAZA la ruta autenticada que no declara nada: el default es denegar', async () => {
      // Antes pasaba derecho, así que el próximo controller que alguien
      // escribiera sin decorador quedaba abierto a cualquier usuario
      // autenticado del tenant, y nada lo avisaba.
      await expect(guard(undefined).canActivate(contexto(usuario({})))).rejects.toThrow(ForbiddenException);
    });

    it('la lista vacía también deniega: declarar nada es no declarar', async () => {
      await expect(guard([]).canActivate(contexto(usuario({})))).rejects.toThrow(ForbiddenException);
    });

    it('y tampoco entra el admin: la ruta sin declarar es un error del código, no un permiso', async () => {
      await expect(guard(undefined).canActivate(contexto(usuario({ esAdmin: true })))).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('el mensaje habla del decorador que falta, porque el que llega acá es quien la escribió', async () => {
      await expect(guard(undefined).canActivate(contexto(usuario({})))).rejects.toThrow(/@RequiereModulo/);
    });

    it('@ModuloLibre() deja pasar: la ruta declara que no se gatea por módulo', async () => {
      await expect(guard(undefined, true).canActivate(contexto(usuario({})))).resolves.toBe(true);
    });

    it('sin usuario no decide: la ruta es pública o el JwtGuard ya la rechazó con 401', async () => {
      // Devolver 403 acá taparía el 401 real y confundiría al que integra.
      await expect(guard(['ventas']).canActivate(contexto(undefined))).resolves.toBe(true);
    });

    it('y una ruta @Public() sin declarar tampoco se ve afectada por el default', async () => {
      // Es lo que deja fuera del cambio a la boleta pública y al healthcheck.
      await expect(guard(undefined).canActivate(contexto(undefined))).resolves.toBe(true);
    });
  });

  describe('lo otorgado a la persona (negocio que no se sabe: como antes)', () => {
    it('el admin entra aunque no tenga el módulo otorgado', async () => {
      await expect(guard(['fiscal']).canActivate(contexto(usuario({ esAdmin: true })))).resolves.toBe(true);
    });

    it('deja pasar al usuario con el módulo otorgado', async () => {
      await expect(guard(['ventas']).canActivate(contexto(usuario({ modulos: ['ventas'] })))).resolves.toBe(true);
    });

    it('rechaza al usuario sin el módulo, con su propio código', async () => {
      await expect(guard(['fiscal']).canActivate(contexto(usuario({ modulos: ['ventas'] })))).rejects.toThrow(
        ModuloNoOtorgadoException,
      );
    });

    it('alcanza con UNO de los módulos: hay endpoints que sirven a varias pantallas', async () => {
      // `GET /clientes` lo usa la pantalla de Clientes y también el POS.
      await expect(
        guard(['clientes', 'ventas']).canActivate(contexto(usuario({ modulos: ['ventas'] }))),
      ).resolves.toBe(true);
    });

    it('nombra el módulo faltante COMO LO NOMBRA EL CATÁLOGO, que es lo que el admin ve', async () => {
      // 'tesoreria' es "Caja" en el catálogo, y "Caja" es lo que el admin busca
      // en la lista de Usuarios para otorgarlo.
      const intento = guard(['tesoreria']).canActivate(contexto(usuario({ modulos: [] })));
      await expect(intento).rejects.toThrow(/Caja/);
      await expect(guard(['tesoreria']).canActivate(contexto(usuario({})))).rejects.not.toThrow(/tesoreria/);
    });

    it('una clave que no está en el catálogo se dice tal cual, sin romper el mensaje', async () => {
      await expect(guard(['inventado']).canActivate(contexto(usuario({ modulos: [] })))).rejects.toThrow(
        /inventado/,
      );
    });
  });

  describe('el plan y los módulos del negocio', () => {
    const inicio = (modulosActivos: string[] | null = ['dashboard', 'ventas', 'config']): AlcanceDelNegocio => ({
      plan: 'inicio',
      modulosActivos,
    });
    const planRaro = (modulosActivos: string[] | null): AlcanceDelNegocio => ({ plan: 'raro', modulosActivos });

    it('con un plan que no se conoce, un módulo otorgado a mano NO entra: error de plan', async () => {
      const intento = guard(['reportes'], false, planRaro(['dashboard', 'ventas', 'reportes'])).canActivate(
        contexto(usuario({ modulos: ['reportes'] })),
      );
      await expect(intento).rejects.toThrow(ModuloFueraDelPlanException);
    });

    it('apagado en Configuración y otorgado a la persona: error de apagado', async () => {
      const intento = guard(['vencimientos'], false, inicio(['dashboard', 'ventas', 'config'])).canActivate(
        contexto(usuario({ modulos: ['vencimientos'] })),
      );
      await expect(intento).rejects.toThrow(ModuloApagadoException);
      await expect(
        guard(['vencimientos'], false, inicio(['dashboard', 'ventas', 'config'])).canActivate(
          contexto(usuario({ esAdmin: true })),
        ),
      ).rejects.toThrow('El módulo Vencimientos está apagado en tu negocio');
    });

    it('la bitácora viene con el plan sin interruptor: entra aunque no esté en la lista', async () => {
      await expect(
        guard(['auditoria'], false, inicio(['dashboard', 'ventas', 'config'])).canActivate(
          contexto(usuario({ esAdmin: true })),
        ),
      ).resolves.toBe(true);
    });

    it('Para el contador entra en el plan único', async () => {
      await expect(
        guard(['libro_iva'], false, inicio(['dashboard', 'ventas', 'config', 'libro_iva'])).canActivate(
          contexto(usuario({ modulos: ['libro_iva'] })),
        ),
      ).resolves.toBe(true);
    });

    it('encendido y en el plan, pero no otorgado: el error de siempre, que lo pida', async () => {
      await expect(
        guard(['reportes'], false, inicio(['dashboard', 'ventas', 'reportes'])).canActivate(contexto(usuario({}))),
      ).rejects.toThrow(ModuloNoOtorgadoException);
    });

    it('encendido, en el plan y otorgado: entra', async () => {
      await expect(
        guard(['reportes'], false, inicio(['reportes'])).canActivate(contexto(usuario({ modulos: ['reportes'] }))),
      ).resolves.toBe(true);
    });

    it('el admin de un negocio con el módulo encendido entra sin tenerlo otorgado', async () => {
      await expect(
        guard(['reportes'], false, inicio(['reportes'])).canActivate(
          contexto(usuario({ esAdmin: true })),
        ),
      ).resolves.toBe(true);
    });

    it('con varios módulos alcanza el que cumple los tres lados', async () => {
      // `/promociones/vigentes` es de Promociones o de Ventas: el POS lo pide con Ventas.
      await expect(
        guard(['promociones', 'ventas'], false, inicio()).canActivate(contexto(usuario({ modulos: ['ventas'] }))),
      ).resolves.toBe(true);
    });

    it('lo que no se puede apagar cuenta como encendido aunque falte en la lista', async () => {
      // Sin Configuración no habría cómo volver a encender nada.
      await expect(
        guard(['config'], false, inicio(['ventas'])).canActivate(contexto(usuario({ esAdmin: true }))),
      ).resolves.toBe(true);
    });

    it('un negocio sin configuración no apaga nada, pero el plan se sigue haciendo valer', async () => {
      await expect(
        guard(['inventario'], false, inicio(null)).canActivate(contexto(usuario({ esAdmin: true }))),
      ).resolves.toBe(true);
      await expect(
        guard(['reportes'], false, planRaro(null)).canActivate(contexto(usuario({ esAdmin: true }))),
      ).rejects.toThrow(ModuloFueraDelPlanException);
    });

    it('un plan desconocido no habilita nada, ni al admin: es más seguro que asumir el más alto', async () => {
      await expect(
        guard(['reportes'], false, { plan: 'raro', modulosActivos: ['reportes'] }).canActivate(
          contexto(usuario({ esAdmin: true })),
        ),
      ).rejects.toThrow(ModuloFueraDelPlanException);
    });
  });

  // #156 y #32 de la lista del 29-11: apagar Traspasos, Guías o Envases solo
  // cambiaba la pantalla, porque su API abría también con otro permiso.
  describe('el módulo que tiene que tener encendido el negocio (@ModuloDelNegocio)', () => {
    const conStockSinTraspasos: AlcanceDelNegocio = { plan: 'inicio', modulosActivos: ['ventas', 'inventario', 'config'] };
    const conTraspasos: AlcanceDelNegocio = { plan: 'inicio', modulosActivos: ['ventas', 'inventario', 'traspasos', 'config'] };
    const deTraspasos: ModuloDelNegocioDeclarado = { modulos: ['traspasos'] };

    it('con Traspasos apagado, entrar con el permiso de Stock ya no alcanza: MODULO_APAGADO', async () => {
      const g = guard(['traspasos', 'inventario'], false, conStockSinTraspasos, deTraspasos);
      await expect(g.canActivate(contexto(usuario({ modulos: ['inventario'] })))).rejects.toThrow(ModuloApagadoException);
    });

    it('tampoco para el administrador: lo apagado no lo usa nadie', async () => {
      const g = guard(['traspasos', 'inventario'], false, conStockSinTraspasos, deTraspasos);
      await expect(g.canActivate(contexto(usuario({ esAdmin: true })))).rejects.toThrow(ModuloApagadoException);
    });

    it('con Traspasos encendido, el de Stock sigue entrando como antes', async () => {
      const g = guard(['traspasos', 'inventario'], false, conTraspasos, deTraspasos);
      await expect(g.canActivate(contexto(usuario({ modulos: ['inventario'] })))).resolves.toBe(true);
    });

    it('con varios, alcanza con que el negocio use uno', async () => {
      const g = guard(['remitos', 'traspasos', 'inventario'], false, conTraspasos, { modulos: ['remitos', 'traspasos'] });
      await expect(g.canActivate(contexto(usuario({ modulos: ['inventario'] })))).resolves.toBe(true);
    });

    it('con condición, solo se exige cuando el pedido la cumple: vender sin cascos sigue andando', async () => {
      const sinEnvases: AlcanceDelNegocio = { plan: 'inicio', modulosActivos: ['ventas', 'config'] };
      const cascos: ModuloDelNegocioDeclarado = {
        modulos: ['envases_retornables'],
        si: (pedido) => (pedido.body as { cascos?: boolean } | undefined)?.cascos === true,
      };
      const conCuerpo = (body: unknown): ExecutionContext =>
        ({
          getHandler: () => () => undefined,
          getClass: () => class {},
          switchToHttp: () => ({ getRequest: () => ({ user: usuario({ modulos: ['ventas'] }), body }) }),
        }) as unknown as ExecutionContext;
      const g = guard(['ventas'], false, sinEnvases, cascos);
      await expect(g.canActivate(conCuerpo({ cascos: false }))).resolves.toBe(true);
      await expect(g.canActivate(conCuerpo({ cascos: true }))).rejects.toThrow(ModuloApagadoException);
    });

    it('sin saber qué tiene encendido el negocio, decide como antes', async () => {
      const g = guard(['traspasos', 'inventario'], false, null, deTraspasos);
      await expect(g.canActivate(contexto(usuario({ modulos: ['inventario'] })))).resolves.toBe(true);
    });
  });
});
