import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '@shared/infrastructure/nest/public.decorator';
import { PERMITIDO_SIN_PLAN_KEY } from '@shared/infrastructure/nest/permitido-sin-plan.decorator';
import { PERMITIDO_PARA_VENDER_KEY } from '@shared/infrastructure/nest/permitido-para-vender.decorator';
import { PERMITIDO_CON_FOLIO_IMPRESO_KEY } from '@shared/infrastructure/nest/permitido-con-folio-impreso.decorator';
import {
  NegocioEnPausaException,
  NegocioSinPlanVigenteException,
  NegocioSuspendidoException,
} from '../../../tenancy.exceptions';
import { EstadoTenant } from '../../../domain/value-objects/estado-tenant.vo';
import { fechaDeLaPausa } from '../../../domain/vigencia-del-plan';
import { diasHastaLaPausa, exigirVigenciaDelPlan } from '../politica-del-plan';
import { VigenciaDelPlanCache } from '../vigencia-del-plan.cache';

/** Los métodos que escriben. GET, HEAD y OPTIONS pasan siempre: mirar y bajar no se corta nunca. */
const METODOS_QUE_ESCRIBEN = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * EL MODO CONSULTA HECHO VALER (O2-RF3).
 *
 * Hasta acá "solo lectura" era una etiqueta: ningún guard la leía, y un negocio
 * con la prueba vencida seguía vendiendo. Ahora toda escritura de un negocio en
 * `solo_lectura` responde 402 `NEGOCIO_SIN_PLAN_VIGENTE`, y la de uno
 * `suspendido`, 402 `NEGOCIO_SUSPENDIDO`. Las lecturas pasan siempre (D1: el
 * comerciante mira y baja todo lo suyo).
 *
 * LA PAUSA (02-11-2026): un negocio que pagó y lleva 15 días o más sin renovar
 * sigue `activo` (puede vender hasta el día 30), pero solo pasan las
 * escrituras marcadas `@PermitidoParaVender()`; las demás responden 402
 * `NEGOCIO_EN_PAUSA`. No es un estado guardado: sale de `pagadoHasta`, así que
 * al pagar se levanta sola.
 *
 * Qué NO pasa por la regla:
 *  - las rutas `@Public()` (el registro, el ingreso, recuperar la clave);
 *  - las que no tienen negocio en contexto (sin sesión no hay a quién mirar);
 *  - las marcadas `@PermitidoSinPlan()` (cerrar la caja, pagar, salir...);
 *  - la venta de la caja instalada que trae el folio con que ya imprimió la
 *    boleta (`@PermitidoConFolioImpreso()`, 28-11-2026): el cliente ya se la
 *    llevó, y si no sube no llega nunca al SII;
 *  - todo, con `PLAN_EXIGIR_VIGENCIA=false` (O2-RF5).
 *
 * ES HTTP Y NADA MÁS (O2-RN2): el buzón de eventos y los crons fiscales no
 * pasan por acá, así que los documentos de las ventas hechas antes del corte
 * siguen saliendo al SII.
 *
 * Va como APP_GUARD después de `JwtGuard` (necesita `request.user`) y de
 * `ModuloGuard`: al que no tiene el módulo se le dice eso primero.
 */
@Injectable()
export class PlanVigenteGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly vigencia: VigenciaDelPlanCache,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http' || !exigirVigenciaDelPlan()) return true;

    const request = context
      .switchToHttp()
      .getRequest<{ method: string; user?: { tenantId?: string }; body?: unknown }>();
    if (!METODOS_QUE_ESCRIBEN.has(request.method.toUpperCase())) return true;

    const marcas = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, marcas)) return true;
    if (this.reflector.getAllAndOverride<boolean>(PERMITIDO_SIN_PLAN_KEY, marcas)) return true;
    const conFolioImpreso = this.reflector.getAllAndOverride<boolean>(PERMITIDO_CON_FOLIO_IMPRESO_KEY, marcas);
    if (conFolioImpreso && traeFolioImpreso(request.body)) return true;

    const tenantId = request.user?.tenantId;
    if (!tenantId) return true;

    const negocio = await this.vigencia.vigenciaDe(tenantId);
    if (negocio === null) return true;
    if (negocio.estado === 'solo_lectura') throw new NegocioSinPlanVigenteException();
    if (negocio.estado === 'suspendido') throw new NegocioSuspendidoException();
    if (negocio.estado !== 'activo') return true;

    const pausa = fechaDeLaPausa({ estado: EstadoTenant.ACTIVO, pagadoHasta: negocio.pagadoHasta }, diasHastaLaPausa());
    if (pausa === null || this.vigencia.reloj() < pausa.getTime()) return true;
    if (this.reflector.getAllAndOverride<boolean>(PERMITIDO_PARA_VENDER_KEY, marcas)) return true;
    throw new NegocioEnPausaException();
  }
}

/** El cuerpo trae el folio que la caja ya imprimió y la caja que lo imprimió. */
function traeFolioImpreso(body: unknown): boolean {
  if (body === null || typeof body !== 'object') return false;
  const { folio, dispositivoId } = body as { folio?: unknown; dispositivoId?: unknown };
  const conFolio = Number.isInteger(folio) && (folio as number) > 0;
  return conFolio && typeof dispositivoId === 'string' && dispositivoId.trim() !== '';
}
