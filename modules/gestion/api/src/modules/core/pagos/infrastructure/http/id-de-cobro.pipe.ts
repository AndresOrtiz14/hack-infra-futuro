import { BadRequestException, ParseUUIDPipe } from '@nestjs/common';

/**
 * El `:id` de un cobro tiene que ser un uuid. Sin esto, un id mal formado
 * llegaba hasta la base y volvía como error de formato; y la respuesta por
 * defecto de Nest viene en inglés. Mismo cuerpo que el filtro usa para
 * `ID_INVALIDO`.
 */
export const ID_DE_COBRO = new ParseUUIDPipe({
  exceptionFactory: () =>
    new BadRequestException({
      statusCode: 400,
      code: 'ID_INVALIDO',
      message: 'El identificador del cobro no tiene un formato válido',
    }),
});
