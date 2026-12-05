import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TokenAcceso } from '@modules/identidad/domain/value-objects/token-acceso.vo';
import type { ClaveModulo } from '@modules/identidad/domain/value-objects/modulo-sistema.vo';
import { moduloDelCatalogo, ORDEN_PLANES, type PlanMinimo } from '@shared/domain/catalogo-modulos';
import {
  AlcanceDelNegocio,
  AlcanceDelNegocioPort,
  elNegocioUsaElModulo,
  estaEncendido,
  estaEnElPlan,
} from '../../../application/ports/alcance-del-negocio.port';
import {
  ModuloApagadoException,
  ModuloFueraDelPlanException,
  ModuloNoOtorgadoException,
} from '../../../identidad.exceptions';
import {
  MODULO_DEL_NEGOCIO_KEY,
  MODULO_LIBRE_KEY,
  MODULOS_REQUERIDOS_KEY,
  type ModuloDelNegocioDeclarado,
} from './requiere-modulo.decorator';

/** Como se lee el plan en la pantalla: "Pyme", no "pyme". */
const NOMBRE_DEL_PLAN: Record<PlanMinimo, string> = { inicio: 'Inicio', pyme: 'Pyme', pro: 'Pro' };

function nombreDelPlan(codigo: string): string {
  return NOMBRE_DEL_PLAN[codigo as PlanMinimo] ?? codigo;
}

/** Como lo nombra el catálogo, que es lo que el comerciante ve en sus pantallas. */
function nombreDelModulo(clave: string): string {
  return moduloDelCatalogo(clave)?.nombre ?? clave;
}

/**
 * Hace valer, en cada pedido, que el módulo de la ruta esté en tres lados a la
 * vez: en el PLAN del negocio, ENCENDIDO en su Configuración, y OTORGADO a la
 * persona (o que sea administrador).
 *
 * Va como APP_GUARD **después** del `JwtGuard` (los guards globales corren en
 * orden de registro): necesita el `request.user` que arma la estrategia JWT.
 *
 * DENIEGA POR DEFECTO. Una ruta autenticada que no declare `@RequiereModulo` ni
 * `@ModuloLibre` devuelve 403. Antes pasaba derecho, y eso quería decir que el
 * próximo controller que alguien escribiera sin decorador quedaba abierto a
 * cualquier usuario autenticado del tenant, sin que nada lo avisara: ni el
 * typecheck, ni los tests, ni el CI. El default era lo peligroso, no los
 * controllers de hoy.
 *
 * Las rutas `@Public()` no pasan por acá: sin usuario, este guard no decide.
 *
 * OJO: esconder el ítem del menú en el front NO es un permiso, es una comodidad.
 * Sin este guard, `curl` con el token del cajero seguía viendo todo.
 *
 * EL PLAN Y LOS MÓDULOS DEL NEGOCIO (24-10-2026). Hasta acá decidía solo con lo
 * otorgado a la persona, así que un módulo otorgado a mano seguía entrando
 * aunque el negocio lo tuviera apagado o su plan no lo incluyera, y el admin
 * entraba a todo. El plan solo se miraba al ENCENDER un módulo. Ahora se mira
 * en cada pedido, y también para el admin: lo que el negocio no contrató o
 * apagó no lo usa nadie.
 *
 * EL COSTO: el plan y los módulos salen de `AlcanceDelNegocioPort`, que los
 * recuerda medio minuto por negocio en la misma fila que ya recordaba el guard
 * del plan, y se olvida al tiro cuando cambian el plan o los módulos. No suma
 * una consulta por pedido.
 *
 * Si no se sabe (el negocio no está en la tabla o la base no contestó), decide
 * solo con lo otorgado, como antes.
 *
 * Con varios módulos declarados alcanza con UNO que cumpla los tres lados. Si
 * ninguno cumple, el error dice lo que hay que arreglar, en este orden: si el
 * negocio tiene alguno y a la persona no se lo dieron, que lo pida; si no, si
 * alguno está en el plan, que está apagado; y si no, de qué plan es.
 */
@Injectable()
export class ModuloGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly alcance: AlcanceDelNegocioPort,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const usuario: TokenAcceso | undefined = context.switchToHttp().getRequest().user;
    // Sin usuario no decide este guard: o la ruta es `@Public()`, o el JwtGuard
    // ya la rechazó. Devolver 403 acá taparía un 401 y confundiría al que integra.
    if (!usuario) return true;

    const libre = this.reflector.getAllAndOverride<boolean>(MODULO_LIBRE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (libre) return true;

    const requeridos = this.reflector.getAllAndOverride<ClaveModulo[]>(MODULOS_REQUERIDOS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // El corazón del cambio: sin declaración no se entra. El mensaje habla del
    // código y no del usuario porque el que llega acá es el que la escribió.
    if (!requeridos || requeridos.length === 0) {
      throw new ForbiddenException(
        'Esta ruta no declara a qué módulo pertenece. Agregale @RequiereModulo(...), o ' +
          '@ModuloLibre() si de verdad no se gatea por módulo.',
      );
    }

    const alcance = await this.alcance.alcanceDe(usuario.tenantId);
    this.exigirElDelNegocio(context, alcance);
    const laTieneLaPersona = (modulo: string) => usuario.esAdmin || usuario.modulos.includes(modulo);
    const loUsaElNegocio = (modulo: string) => estaEnElPlan(alcance, modulo) && estaEncendido(alcance, modulo);

    if (requeridos.some((modulo) => loUsaElNegocio(modulo) && laTieneLaPersona(modulo))) return true;

    // El negocio tiene alguno, pero a la persona no se lo dieron: que lo pida.
    // El mensaje nombra el módulo como lo nombra el CATÁLOGO ("Libros de compra
    // y venta"), que es lo que el admin ve en la lista de Usuarios al otorgarlo.
    const delNegocio = requeridos.filter(loUsaElNegocio);
    if (delNegocio.length > 0) throw new ModuloNoOtorgadoException(delNegocio.map(nombreDelModulo));

    // Ninguno lo usa el negocio. `alcance` no es null acá: sin alcance todo
    // cuenta como del negocio y se resolvió arriba.
    const enElPlan = requeridos.filter((modulo) => estaEnElPlan(alcance, modulo));
    if (enElPlan.length > 0) throw new ModuloApagadoException(enElPlan[0], nombreDelModulo(enElPlan[0]));

    const masBarato = [...requeridos].sort((a, b) => ordenDelPlan(a) - ordenDelPlan(b))[0];
    throw new ModuloFueraDelPlanException(
      masBarato,
      nombreDelModulo(masBarato),
      nombreDelPlan(moduloDelCatalogo(masBarato)?.planMinimo ?? 'pyme'),
      nombreDelPlan(alcance?.plan ?? ''),
    );
  }

  /**
   * `@ModuloDelNegocio`: el negocio tiene que usar el módulo, se llegue con el
   * permiso que se llegue (29-11-2026, #156). Va antes que lo de la persona: si
   * el negocio lo apagó, lo que hay que arreglar es eso, no pedir otro permiso.
   */
  private exigirElDelNegocio(context: ExecutionContext, alcance: AlcanceDelNegocio | null): void {
    const declarado = this.reflector.getAllAndOverride<ModuloDelNegocioDeclarado | undefined>(MODULO_DEL_NEGOCIO_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (declarado === undefined || declarado.modulos.length === 0) return;
    if (declarado.si !== undefined && !declarado.si(context.switchToHttp().getRequest<{ body?: unknown }>())) return;
    if (declarado.modulos.some((modulo) => elNegocioUsaElModulo(alcance, modulo))) return;
    const enElPlan = declarado.modulos.filter((modulo) => estaEnElPlan(alcance, modulo));
    if (enElPlan.length > 0) throw new ModuloApagadoException(enElPlan[0], nombreDelModulo(enElPlan[0]));
    const masBarato = [...declarado.modulos].sort((a, b) => ordenDelPlan(a) - ordenDelPlan(b))[0];
    throw new ModuloFueraDelPlanException(
      masBarato,
      nombreDelModulo(masBarato),
      nombreDelPlan(moduloDelCatalogo(masBarato)?.planMinimo ?? 'pyme'),
      nombreDelPlan(alcance?.plan ?? ''),
    );
  }
}

function ordenDelPlan(clave: string): number {
  return ORDEN_PLANES.indexOf(moduloDelCatalogo(clave)?.planMinimo ?? 'pro');
}
