import { BadRequestException } from '@nestjs/common';

/**
 * EL DÍA QUE LLEGA POR LA DIRECCIÓN (`?fecha=AAAA-MM-DD`).
 *
 * Sin revisarlo, una ruta que lo pasaba directo a la base respondía "Error
 * interno del servidor" cuando faltaba o venía mal escrito (`GET /rutas` sin
 * fecha). Acá se exige la forma y que el día exista: `2026-02-31` no es un día.
 */
export function exigirDia(valor: unknown, que: string): string {
  const texto = typeof valor === 'string' ? valor.trim() : '';
  const instante = new Date(`${texto}T00:00:00.000Z`);
  const existe = /^\d{4}-\d{2}-\d{2}$/.test(texto) && !Number.isNaN(instante.getTime()) && instante.toISOString().slice(0, 10) === texto;
  if (!existe) {
    throw new BadRequestException({
      statusCode: 400,
      code: 'DIA_INVALIDO',
      message: `Indica ${que} como AAAA-MM-DD, por ejemplo 2026-11-13.`,
    });
  }
  return texto;
}

/**
 * UNA CANTIDAD DE DÍAS QUE LLEGA POR LA DIRECCIÓN, entera y acotada. Lo que no
 * es un número, o es negativo, cae al valor por defecto; lo que se pasa del
 * tope queda en el tope (un número enorme reventaba al sumarlo a una fecha).
 */
export function diasAcotados(valor: unknown, porDefecto: number, tope: number): number {
  const dias = Number(valor);
  if (valor === undefined || valor === null || valor === '' || !Number.isFinite(dias) || dias < 0) return porDefecto;
  return Math.min(Math.floor(dias), tope);
}
