import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { resumenDelError } from '@shared/infrastructure/resumen-del-error';
import {
  RegistrarAccionAuditoriaInput,
  RegistrarAccionAuditoriaUseCase,
} from '../../../application/auditoria/registrar-accion-auditoria.use-case';
import { pesos, texto } from './textos';

type Cuerpo = Record<string, unknown>;

const ESPERA_MAXIMA_MS = 2_000;

/**
 * LA VENTA QUE NO SALIÓ QUEDA EN LA BITÁCORA (03-12-2026).
 *
 * `@Auditar` solo anota lo que salió bien. El día de un despliegue, un negocio
 * sin ventas a las tres de la tarde no se distinguía de uno que no podía
 * vender: del intento rechazado no quedaba nada.
 *
 * ES UN MIDDLEWARE Y NO UN INTERCEPTOR porque los guards (plan en pausa, módulo
 * sin otorgar) cortan antes de llegar a los interceptores, y esos también son
 * ventas que no salieron. Acá se mira la respuesta final, la haya dado quien la
 * haya dado. Va después de `AuthContextMiddleware`, que abre los contextos.
 *
 * LA RESPUESTA NO CAMBIA. Espera a que la fila esté escrita, como `@Auditar`,
 * pero con tope: si lo que falló es la base, el cajero no se queda esperando. Si
 * escribir falla, queda un error en el log y nada más.
 *
 * Sin usuario no se anota: es una sesión vencida (401) o alguien de afuera. El
 * reintento del mismo cobro con el mismo motivo queda una sola vez.
 */
@Injectable()
export class VentasQueNoSalieronMiddleware implements NestMiddleware {
  private readonly logger = new Logger('Bitácora');

  constructor(private readonly registrar: RegistrarAccionAuditoriaUseCase) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const json = res.json.bind(res);
    res.json = (cuerpo: unknown) => {
      if (res.statusCode < 400) return json(cuerpo);
      const tope = new Promise<void>((listo) => setTimeout(listo, ESPERA_MAXIMA_MS).unref());
      void Promise.race([this.anotar(req, res.statusCode, comoObjeto(cuerpo)), tope]).then(() => json(cuerpo));
      return res;
    };
    next();
  }

  private async anotar(req: Request, estado: number, respuesta: Cuerpo): Promise<void> {
    try {
      const usuarioId = UsuarioContext.actual();
      if (usuarioId === null || estado === 401) return;
      await this.registrar.execute({
        ...queNoSalio(req, estado, respuesta),
        accion: 'otro',
        entidad: 'venta',
        origen: 'accion',
        usuarioId,
        sucursalId: SucursalContext.filtro(),
      });
    } catch (err) {
      this.logger.error(`No se pudo anotar una venta que no salió: ${resumenDelError(err)}`);
    }
  }
}

function queNoSalio(
  req: Request,
  estado: number,
  respuesta: Cuerpo,
): Pick<RegistrarAccionAuditoriaInput, 'que' | 'detalle' | 'datos' | 'objetoId' | 'claveUnica'> {
  const cuerpo = comoObjeto(req.body);
  const motivo = texto(Array.isArray(respuesta.message) ? respuesta.message.join('. ') : respuesta.message);
  const codigo = texto(respuesta.code) || `HTTP_${estado}`;
  const ventaId = texto(req.params?.id) || null;
  const intento = texto(cuerpo.claveIdempotencia) || texto(req.headers['idempotency-key']) || ventaId;
  const porque = motivo ? `: ${motivo}` : '';
  const comun = { objetoId: ventaId, claveUnica: intento ? `venta.no-salio:${intento}:${codigo}` : null };

  const imputaciones = comoLista(cuerpo.imputaciones);
  if (imputaciones.length > 0) {
    const monto = suma(imputaciones);
    return {
      ...comun,
      que: 'venta.cobro-no-entro',
      detalle: `El cobro de ${pesos(monto)} no entró a la caja${porque}`,
      datos: { codigo, estado, monto, medioPago: texto(cuerpo.medioPago) || null },
    };
  }

  // Solo el nombre y la cantidad: del cuerpo no se guarda nada más.
  const productos = comoLista(cuerpo.lineas)
    .slice(0, 50)
    .map((l) => ({ descripcion: texto(l.descripcion), cantidad: l.cantidad }));
  const deQue = productos.length === 0 ? '' : ` de ${productos.length === 1 ? '1 producto' : `${productos.length} productos`}`;
  return {
    ...comun,
    que: 'venta.no-salio',
    detalle: `Una venta${deQue} no salió${porque}`,
    datos: { codigo, estado, productos },
  };
}

function comoObjeto(valor: unknown): Cuerpo {
  return valor !== null && typeof valor === 'object' ? (valor as Cuerpo) : {};
}

function comoLista(valor: unknown): Cuerpo[] {
  return Array.isArray(valor) ? valor.map(comoObjeto) : [];
}

function suma(filas: Cuerpo[]): number {
  return filas.reduce((total, fila) => total + (Number(fila.monto) || 0), 0);
}
