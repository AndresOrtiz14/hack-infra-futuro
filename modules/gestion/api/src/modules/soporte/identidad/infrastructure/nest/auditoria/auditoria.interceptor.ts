import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, mergeMap } from 'rxjs';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { resumenDelError } from '@shared/infrastructure/resumen-del-error';
import { RegistrarAccionAuditoriaUseCase } from '../../../application/auditoria/registrar-accion-auditoria.use-case';
import { AUDITAR_KEY, ContextoDeAuditoria, OpcionesDeAuditar } from './auditar.decorator';

/**
 * Escribe en la bitácora lo que declara `@Auditar` en cada endpoint.
 *
 * Global (`APP_INTERCEPTOR` en `app.module.ts`), pero sin el decorador no hace
 * nada: deja pasar la respuesta tal cual.
 *
 * SOLO EN 2XX. Escribe en el camino de éxito del observable, que es el único
 * por donde pasa una respuesta que no es un error: un 4xx o un 5xx sale por el
 * camino de error y nunca llega acá. Además mira el código de la respuesta,
 * por si algún día un endpoint pone el suyo a mano.
 *
 * SI ESCRIBIR FALLA, LA ACCIÓN NO SE CAE (decisión del 18-10). La plata ya
 * salió del cajón cuando se llega acá; contestarle un error al cajero lo haría
 * repetir algo que sí pasó. Queda un error en el log, que es la alarma.
 *
 * Espera a que la fila esté escrita antes de contestar, en vez de dejarla
 * suelta: así el contexto de la request (negocio, persona, local) sigue vivo
 * mientras se escribe, y quien abre la bitácora justo después ya la ve.
 */
@Injectable()
export class AuditoriaInterceptor implements NestInterceptor {
  private readonly logger = new Logger('Bitácora');

  constructor(
    private readonly reflector: Reflector,
    private readonly registrar: RegistrarAccionAuditoriaUseCase,
  ) {}

  intercept(contexto: ExecutionContext, siguiente: CallHandler): Observable<unknown> {
    const opciones = this.reflector.get<OpcionesDeAuditar | undefined>(AUDITAR_KEY, contexto.getHandler());
    if (!opciones || contexto.getType() !== 'http') {
      return siguiente.handle();
    }
    const http = contexto.switchToHttp();
    const request = http.getRequest<{ params?: Record<string, string>; body?: unknown; user?: { usuarioId?: string } }>();
    const response = http.getResponse<{ statusCode?: number }>();
    return siguiente.handle().pipe(
      mergeMap(async (respuesta: unknown) => {
        await this.anotar(opciones, request, response, respuesta);
        return respuesta;
      }),
    );
  }

  private async anotar(
    opciones: OpcionesDeAuditar,
    request: { params?: Record<string, string>; body?: unknown; user?: { usuarioId?: string } },
    response: { statusCode?: number },
    respuesta: unknown,
  ): Promise<void> {
    try {
      if ((response.statusCode ?? 200) >= 300) return;
      const c: ContextoDeAuditoria = {
        params: request.params ?? {},
        body: (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>,
        respuesta,
      };
      if (opciones.si && !opciones.si(c)) return;
      await this.registrar.execute({
        accion: opciones.accion,
        entidad: opciones.entidad,
        que: typeof opciones.que === 'function' ? opciones.que(c) : opciones.que,
        origen: 'accion',
        usuarioId: UsuarioContext.actual() ?? request.user?.usuarioId ?? null,
        sucursalId: SucursalContext.filtro(),
        objetoId: opciones.objetoId?.(c) ?? null,
        detalle: opciones.detalle?.(c) ?? '',
        datos: opciones.datos?.(c) ?? null,
        claveUnica: opciones.claveUnica?.(c) ?? null,
      });
    } catch (err) {
      const que = typeof opciones.que === 'string' ? opciones.que : `${opciones.entidad} (según el pedido)`;
      this.logger.error(`No se pudo anotar "${que}" en la bitácora: ${resumenDelError(err)}`);
    }
  }
}
