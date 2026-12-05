import { AdvancedConsoleLogger, LoggerOptions, QueryRunner } from 'typeorm';
import { sinValorCitado } from '@shared/infrastructure/resumen-del-error';

/**
 * EL LOG DE CONSULTAS DE TYPEORM, SIN LOS PARÁMETROS.
 *
 * La CLI de migraciones corre con el log de consultas prendido, y lo corre
 * Railway antes de cada despliegue: cada consulta quedaba en el log del
 * despliegue con `-- PARAMETERS: [...]`. Una migración que mueve datos (la que
 * cifra los CAF, al volver atrás) mandaría ahí la llave privada de los folios.
 * Lo mismo con `TYPEORM_LOGGING=true` en el servidor: cada login dejaba el
 * hash de la contraseña y cada venta el RUT del cliente.
 *
 * Se sigue viendo QUÉ consulta corrió (que es lo que sirve para seguir una
 * migración o un problema); lo que no se ve son los valores. Del error de una
 * consulta queda el mensaje de Postgres sin el valor que a veces cita al final.
 */
export class LoggerDeConsultasSinParametros extends AdvancedConsoleLogger {
  constructor(opciones?: LoggerOptions) {
    super(opciones);
  }

  override logQuery(query: string, _parametros?: unknown[], queryRunner?: QueryRunner): void {
    super.logQuery(query, undefined, queryRunner);
  }

  override logQueryError(error: string | Error, query: string, _parametros?: unknown[], queryRunner?: QueryRunner): void {
    const texto = typeof error === 'string' ? error : `${error.name}: ${error.message}`;
    super.logQueryError(sinValorCitado(texto), query, undefined, queryRunner);
  }

  override logQuerySlow(tiempo: number, query: string, _parametros?: unknown[], queryRunner?: QueryRunner): void {
    super.logQuerySlow(tiempo, query, undefined, queryRunner);
  }
}
