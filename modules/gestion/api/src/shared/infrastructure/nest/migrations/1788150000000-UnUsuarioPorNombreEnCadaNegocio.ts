import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * UN SOLO USUARIO CON CADA NOMBRE, EN CADA NEGOCIO (29-11-2026, #154 de la lista).
 *
 * Que el usuario de entrada no se repita lo revisaba solo el programa, mirando
 * antes de guardar. Un doble clic en "Crear" o un reintento de red dejaba pasar
 * los dos pedidos: quedaban dos "maria" en el mismo negocio, ocupando dos
 * puestos del plan, y al entrar el sistema tomaba una cualquiera.
 *
 * El índice va por negocio y nombre, a la altura a la que se busca: al entrar
 * con usuario y clave, el nombre se busca DENTRO del negocio de la petición
 * (`buscarPorUsername` filtra por `tenant_id`), y `admin` existe en todos. El
 * nombre ya se guarda en minúsculas y sin espacios (`NombreUsuario`), así que
 * no hace falta comparar con `lower()`.
 *
 * Si en la base ya hubiera dos con el mismo nombre en un negocio, esta
 * migración falla y no deja nada a medias. Se revisa antes con:
 *
 *   SELECT tenant_id, username, count(*) FROM identidad_usuarios
 *    GROUP BY tenant_id, username HAVING count(*) > 1;
 */
export class UnUsuarioPorNombreEnCadaNegocio1788150000000 implements MigrationInterface {
  name = 'UnUsuarioPorNombreEnCadaNegocio1788150000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_identidad_usuarios_tenant_username" ON "identidad_usuarios" ("tenant_id", "username")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_identidad_usuarios_tenant_username"`);
  }
}
