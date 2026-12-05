import { QueryFailedError } from 'typeorm';

/**
 * QUÉ SE ESCRIBE EN EL LOG CUANDO ALGO FALLA SIN QUE NADIE LO ESPERARA.
 *
 * Antes se escribía el error ENTERO (`console.error(..., error)`), y Node lo
 * imprime con todas sus propiedades. Un `QueryFailedError` de TypeORM trae la
 * consulta, SUS PARÁMETROS y el error del driver, cuyo `detail` repite la fila:
 * en el log quedaban el hash de una contraseña, un correo, un RUT o el CAF que
 * se estaba guardando. Un error de una librería HTTP puede traer los headers
 * del pedido, con el token adentro.
 *
 * Esto deja solo lo que sirve para diagnosticar y no dice nada de los datos:
 *
 * - de una consulta: el código de Postgres, la tabla, la restricción y la
 *   columna, y el mensaje sin el valor que Postgres a veces cita al final
 *   (`invalid input syntax for type uuid: "..."`);
 * - de cualquier error: su nombre, su mensaje y la pila (dónde pasó);
 * - de lo que no es un `Error`: solo su tipo.
 *
 * Los mensajes los escribimos nosotros y no llevan datos del negocio; si alguno
 * los lleva, el arreglo va en ese mensaje.
 */
export function resumenDelError(error: unknown): string {
  if (error instanceof QueryFailedError) {
    return resumenDeConsulta(error, error.driverError as unknown);
  }
  if (error instanceof Error) {
    const causa = (error as { cause?: unknown }).cause;
    return (
      `${error.name}: ${error.message}${pila(error)}` +
      (causa !== undefined ? `\n  causa: ${resumenDelError(causa).split('\n')[0]}` : '')
    );
  }
  return `(se lanzó algo que no es un Error: ${typeof error})`;
}

/** Lo que Postgres cuenta del error, sin los valores. */
interface DelDriver {
  code?: string;
  table?: string;
  constraint?: string;
  column?: string;
}

function resumenDeConsulta(error: Error, delDriver: unknown): string {
  const driver = (delDriver ?? {}) as DelDriver;
  const partes = [`QueryFailedError ${driver.code ?? '(sin código)'}: ${sinValorCitado(error.message)}`];
  if (driver.table) partes.push(`tabla=${driver.table}`);
  if (driver.constraint) partes.push(`restricción=${driver.constraint}`);
  if (driver.column) partes.push(`columna=${driver.column}`);
  return partes.join(' · ') + pila(error);
}

/**
 * Postgres cita el valor que no le gustó al final del mensaje, después de dos
 * puntos y entre comillas. Los nombres de restricciones y tablas también van
 * entre comillas, pero sin los dos puntos delante, así que se conservan.
 */
export function sinValorCitado(mensaje: string): string {
  return mensaje.replace(/:\s*"[\s\S]*"\s*$/, ': "(valor omitido)"');
}

/** Solo las líneas de la pila (`at ...`): la primera repite el mensaje entero. */
function pila(error: Error): string {
  const lineas = (error.stack ?? '').split('\n').filter((linea) => /^\s+at /.test(linea));
  return lineas.length > 0 ? `\n${lineas.join('\n')}` : '';
}
