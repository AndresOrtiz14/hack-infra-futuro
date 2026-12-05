import { Repository } from 'typeorm';
import { problemaDeLaClave } from '@shared/domain/politica-de-claves';
import { UsuarioTypeOrmEntity } from './usuario.orm-entity';

/**
 * PONER UNA CLAVE DESDE SOPORTE (`npm run clave`), contra la base.
 *
 * Vive acá y no adentro del script para poder probarlo: el script pregunta por
 * teclado y se conecta a una base, y eso no se prueba en una suite.
 *
 * Dos reglas que antes el script se saltaba:
 *
 * - LA MISMA POLÍTICA QUE LA APLICACIÓN. Que la clave la escriba soporte no la
 *   hace más difícil de adivinar: "12345678" puesto por nosotros se adivina
 *   igual de rápido.
 * - EL CAMBIO SE ESTAMPA CON EL RELOJ DE LA BASE (`now()`), no con el del
 *   computador desde donde se corre. Esa fecha es la que corta las sesiones
 *   abiertas y libera la cuenta bloqueada: con un reloj atrasado, las sesiones
 *   de la clave vieja seguían sirviendo; con uno adelantado, también se caían
 *   las que se abrieran después con la clave nueva.
 *
 * Devuelve el motivo por el que la clave no sirve, o `null` si quedó puesta.
 */
export async function ponerClaveDeSoporte(args: {
  usuarios: Pick<Repository<UsuarioTypeOrmEntity>, 'update'>;
  usuario: { id: string; username: string };
  subdominio: string;
  clave: string;
  hashear: (clave: string) => Promise<string>;
}): Promise<string | null> {
  const problema = problemaDeLaClave(args.clave, { username: args.usuario.username, subdominio: args.subdominio });
  if (problema !== null) return problema;
  await args.usuarios.update(
    { id: args.usuario.id },
    { passwordHash: await args.hashear(args.clave), credencialesCambiadasEl: () => 'now()' },
  );
  return null;
}
