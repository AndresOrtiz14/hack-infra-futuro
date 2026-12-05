/**
 * REINICIAR LA CLAVE DE UN USUARIO, DESDE SOPORTE.
 *
 * Uso:
 *   npm run clave -- <subdominio> <usuario>
 *
 * Por qué existe: dentro del negocio, el administrador le reinicia la clave a
 * cualquiera de su equipo (`PATCH /usuarios/:id/password`). Pero al
 * administrador no le queda nadie arriba. Si es el dueño solo, y se olvida su
 * contraseña, el negocio entero queda encerrado afuera y no hay pantalla que lo
 * saque de ahí.
 *
 * No hay recuperación por correo todavía, y prometerla en la pantalla de
 * entrada sin tenerla sería mentirle a alguien que ya está trabado. Esto es la
 * salida honesta mientras tanto: la corremos nosotros, contra la base, después
 * de confirmar por teléfono con quién estamos hablando.
 *
 * La clave nueva se pide por teclado y NO se pasa como argumento: en la línea
 * de comandos queda escrita en el historial del terminal.
 */
import 'reflect-metadata';
import * as readline from 'node:readline';
import * as bcrypt from 'bcrypt';
import { AppDataSource } from '../src/shared/infrastructure/nest/typeorm-datasource';
import { TenantOrmEntity } from '../src/modules/soporte/tenancy/infrastructure/persistence/typeorm/tenant.orm-entity';
import { UsuarioTypeOrmEntity } from '../src/modules/soporte/identidad/infrastructure/persistence/typeorm/usuario.orm-entity';
import { ponerClaveDeSoporte } from '../src/modules/soporte/identidad/infrastructure/persistence/typeorm/clave-de-soporte';

/** Lo mismo que exige el alta: una clave corta acá sería un agujero abierto a mano. */
const LARGO_MINIMO = 8;

/** Pregunta con el eco apagado: la clave no se ve mientras se escribe. */
function pedirClave(pregunta: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((resolve) => {
    const salida = process.stdout as NodeJS.WriteStream & { muted?: boolean };
    const escribirOriginal = salida.write.bind(salida);
    salida.write = ((texto: string, ...resto: unknown[]) =>
      salida.muted === true ? true : escribirOriginal(texto, ...(resto as []))) as typeof salida.write;

    rl.question(pregunta, (respuesta) => {
      salida.write = escribirOriginal;
      escribirOriginal('\n');
      rl.close();
      resolve(respuesta);
    });
    salida.muted = true;
  });
}

async function main(): Promise<void> {
  const [subdominio, username] = process.argv.slice(2);
  if (!subdominio || !username) {
    console.error('Uso: npm run clave -- <subdominio> <usuario>');
    process.exit(1);
  }

  await AppDataSource.initialize();
  try {
    const tenant = await AppDataSource.getRepository(TenantOrmEntity).findOneBy({ subdominio });
    if (!tenant) {
      console.error(`No existe ningún negocio con el subdominio "${subdominio}".`);
      process.exit(1);
    }

    // El username es único DENTRO del negocio, no en toda la base: sin el
    // tenant se le podría cambiar la clave al "admin" equivocado.
    const usuarios = AppDataSource.getRepository(UsuarioTypeOrmEntity);
    const usuario = await usuarios.findOneBy({ tenantId: tenant.id, username });
    if (!usuario) {
      console.error(`El negocio "${tenant.nombre}" no tiene ningún usuario "${username}".`);
      process.exit(1);
    }

    console.log(`\nNegocio: ${tenant.nombre}`);
    console.log(`Usuario: ${usuario.username} (${usuario.nombre})${usuario.esAdmin ? ' - administrador' : ''}`);
    console.log(usuario.activo ? '' : 'ATENCIÓN: este usuario está desactivado y no va a poder entrar.');

    const clave = await pedirClave('\nClave nueva: ');
    if (clave.length < LARGO_MINIMO) {
      console.error(`La clave tiene que tener al menos ${LARGO_MINIMO} caracteres.`);
      process.exit(1);
    }
    if ((await pedirClave('Repítela para confirmar: ')) !== clave) {
      console.error('Las dos claves no coinciden. No se cambió nada.');
      process.exit(1);
    }

    // Con la misma política que la aplicación, y el cambio estampado con el
    // reloj de la base: corta las sesiones de la clave vieja y libera la cuenta
    // si quedó bloqueada por intentos (ver `ponerClaveDeSoporte`).
    const problema = await ponerClaveDeSoporte({
      usuarios,
      usuario: { id: usuario.id, username: usuario.username },
      subdominio,
      clave,
      hashear: (texto) => bcrypt.hash(texto, 10),
    });
    if (problema !== null) {
      console.error(`${problema} No se cambió nada.`);
      process.exit(1);
    }
    console.log('\nListo. Ya puede entrar con esa clave.');
  } finally {
    await AppDataSource.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
