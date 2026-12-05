import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { LoggerDeConsultasSinParametros } from './logger-de-consultas';

/**
 * Postgres local de desarrollo (ver `docker-compose.yml` en la raíz del repo):
 * usuario/clave/base `gestio`/`gestio_dev`/`gestio`, puerto **5433** (no 5432:
 * esta máquina de desarrollo tiene un `postgres.exe` nativo de Windows ya
 * escuchando en 5432 — ver el comentario en `docker-compose.yml`). Nunca se
 * usa en producción real — ahí `DATABASE_URL`
 * viene del entorno (Railway, etc.).
 */
export const DATABASE_URL_LOCAL_POR_DEFECTO =
  'postgresql://gestio:gestio_dev@localhost:5433/gestio';

/**
 * Arma las opciones de conexión TypeORM leyendo `DATABASE_URL` del entorno (con el
 * Postgres del `docker-compose.yml` como default de desarrollo). `synchronize` está
 * deliberadamente en `false` siempre: el esquema se gobierna con migraciones (Track F4),
 * nunca con auto-sync (que puede borrar/alterar columnas de forma destructiva).
 * `autoLoadEntities` deja que cada `TypeOrmModule.forFeature([...])` de los módulos
 * registre sus propias entidades ORM sin tener que listarlas todas acá a mano.
 */
/**
 * CUÁNTO SE ESPERA UNA CONEXIÓN LIBRE ANTES DE RENDIRSE.
 *
 * El pool entrega diez conexiones y, sin este tope, el que pide la undécima
 * espera PARA SIEMPRE. Mientras las diez se devuelvan eso no se nota. El día
 * que alguna parte del código se queda con una conexión tomada esperando otra
 * (pasó con el candado del pago del plan, 12-11-2026), todos esperan a todos:
 * la API deja de contestar y no se recupera sola, porque nadie falla y por lo
 * tanto nadie suelta nada.
 *
 * Con el tope, el que no consigue conexión falla, su `finally` devuelve la que
 * tenía y el pool se destraba solo. Un pedido que lleva 15 segundos esperando
 * una conexión ya está perdido para quien lo hizo: mejor un error que se ve en
 * los logs que una pantalla cargando sin fin.
 */
export const ESPERA_MAXIMA_POR_UNA_CONEXION_MS = 15_000;

export function construirOpcionesTypeOrm(): TypeOrmModuleOptions {
  const url = process.env.DATABASE_URL ?? DATABASE_URL_LOCAL_POR_DEFECTO;
  return {
    type: 'postgres',
    url,
    synchronize: false,
    autoLoadEntities: true,
    // En el driver de Postgres esto es `connectionTimeoutMillis` del pool: lo
    // que se espera por una conexión, sea nueva o una que otro devuelva.
    connectTimeoutMS: ESPERA_MAXIMA_POR_UNA_CONEXION_MS,
    // Prendido a mano para depurar; aun así sin los parámetros de cada
    // consulta (hashes de contraseñas, RUT, correos). Ver `LoggerDeConsultasSinParametros`.
    logger: new LoggerDeConsultasSinParametros(process.env.TYPEORM_LOGGING === 'true'),
  };
}
