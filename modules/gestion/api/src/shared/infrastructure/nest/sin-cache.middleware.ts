import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/**
 * NINGUNA RESPUESTA DE LA API SE GUARDA EN CACHÉ.
 *
 * Lo que devuelve la API son datos del negocio y de sus clientes: ventas,
 * RUT, correos, saldos de caja. Sin `Cache-Control`, un navegador o un proxy
 * intermedio podía guardar una copia, y en el computador compartido del local
 * esa copia sigue ahí después de cerrar la sesión.
 *
 * `no-store` y no `no-cache`: `no-cache` igual guarda la copia (solo obliga a
 * revalidarla antes de usarla), y lo que se quiere es que no quede en disco.
 * Va para TODAS las rutas, también las públicas: la boleta pública es la
 * compra de una persona, y el healthcheck no gana nada con caché.
 *
 * No le cuesta nada al mostrador: el front no reusa respuestas de la API, pide
 * de nuevo cada vez.
 */
@Injectable()
export class SinCacheMiddleware implements NestMiddleware {
  use(_req: Request, res: Response, next: NextFunction): void {
    res.setHeader('Cache-Control', 'no-store');
    next();
  }
}
