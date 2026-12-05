import { http } from './client'

/** Un renglón del carrito, como lo anota la bitácora. */
export interface RenglonDelRastro {
  descripcion: string
  cantidad: number
  total: number
}

/**
 * EL RASTRO DEL CAJERO EN LA BITÁCORA. El carrito vive en la pantalla hasta
 * que se cobra: vaciar una cuenta o quitar un renglón no tocaba el servidor, y
 * el dueño con plata de más en el cajón no tenía dónde mirar.
 *
 * Las dos primeras se mandan sin esperar respuesta y nunca frenan la venta: un
 * servidor anterior contesta 404 y no pasa nada.
 */
export const mostradorApi = {
  cuentaVaciada: (body: { renglones: RenglonDelRastro[]; total: number; clave: string }) =>
    http.post<void>('/mostrador/cuenta-vaciada', body),
  renglonQuitado: (body: RenglonDelRastro & { clave: string }) => http.post<void>('/mostrador/renglon-quitado', body),
  /**
   * Un descuento a mano sobre el tope, con la clave de un administrador. 409 si la clave no es de un admin.
   * `autorizacionId` va con la venta (`CrearVentaInput.autorizacionDescuentoId`); un servidor de antes no lo manda.
   */
  autorizarDescuento: (body: { clave: string; porcentaje: number; monto: number; sobre: string }) =>
    http.post<{ autorizado: true; autorizacionId?: string }>('/mostrador/autorizar-descuento', body),
  /**
   * Vender sin boleta en un negocio que emite con el SII, con la clave de un administrador (ver
   * `lib/vender-sin-boleta`). 409 si la clave no es de un admin. `autorizacionId` va con la venta.
   */
  autorizarInterno: (clave: string) =>
    http.post<{ autorizado: true; autorizacionId: string }>('/mostrador/autorizar-interno', { clave }),
}
