/**
 * CUANDO NADIE PUEDE ENTRAR A UN NEGOCIO.
 *
 * Pasa: se pierde la clave del administrador y no hay por dónde entrar. Desde
 * la aplicación no se rompe el círculo (para crear un usuario hace falta una
 * sesión de admin, y para tener sesión hace falta la clave), así que la salida
 * es por la base, que es una operación normal de administrador de la
 * plataforma.
 *
 * Uso:
 *   npx ts-node scripts/rescatar-acceso.ts <tenantId> <usuario>
 *
 * LA CLAVE NO VA EN EL COMANDO, se escribe cuando el script la pide y no se ve
 * al tipearla. Puesta como argumento quedaría en el historial del shell, en los
 * logs del terminal y en cualquier captura de pantalla.
 *
 * EL SCRIPT NO TOCA NINGUNA BASE. Solo imprime el SQL para pegar en la consola
 * de Postgres de Railway. Es a propósito: una herramienta que se conecta sola a
 * producción es una herramienta que un día borra lo que no era.
 *
 * Lo único que hace es calcular el hash con el MISMO bcrypt que usa el sistema
 * para verificar. Inventar un hash a mano deja al usuario sin poder entrar y
 * sin ningún mensaje que lo explique: el login simplemente dice que la clave
 * está mala. Ya pasó una vez.
 */
import * as readline from 'node:readline';
import { randomUUID } from 'node:crypto';
import * as bcrypt from 'bcrypt';

/** Las mismas vueltas que usa `BcryptHashService`. */
const VUELTAS = 10;

function preguntarClave(pregunta: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  // Apaga el eco: lo que se escribe no aparece en pantalla.
  const salida = process.stdout as NodeJS.WriteStream & { muted?: boolean };
  const escribir = (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput.bind(rl);
  (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
    if (salida.muted) return;
    escribir(s);
  };
  return new Promise((resolver) => {
    rl.question(pregunta, (respuesta) => {
      salida.muted = false;
      rl.close();
      process.stdout.write('\n');
      resolver(respuesta);
    });
    salida.muted = true;
  });
}

async function main(): Promise<void> {
  const [tenantId, usuario] = process.argv.slice(2);
  if (!tenantId || !usuario) {
    console.error('Uso: npx ts-node scripts/rescatar-acceso.ts <tenantId> <usuario>');
    console.error('Ejemplo: npx ts-node scripts/rescatar-acceso.ts 5198dfad-... bastian');
    process.exit(1);
  }

  const clave = await preguntarClave(`Clave nueva para "${usuario}" (no se ve al escribir): `);
  if (clave.length < 8) {
    console.error('\nLa clave necesita al menos 8 caracteres, igual que en el registro.');
    process.exit(1);
  }

  const hash = await bcrypt.hash(clave, VUELTAS);
  const id = randomUUID();

  console.log('\n' + '='.repeat(70));
  console.log('Pega ESTO en la consola de Postgres de Railway.');
  console.log('Deja al usuario como ADMINISTRADOR y ACTIVO.');
  console.log('Si ya existe, le cambia la clave; si no, lo crea.');
  console.log('='.repeat(70) + '\n');

  // NADA DE `ON CONFLICT (tenant_id, username)`: esa restricción NO existe en
  // la base (la unicidad del username por negocio hoy la sostiene solo el
  // código, ver RN-02). Usar una restricción inexistente hace fallar el INSERT
  // entero con un error que no dice nada del problema real.
  console.log(`-- 1. Si el usuario ya existe, le deja la clave nueva.
UPDATE identidad_usuarios
   SET password_hash = '${hash}', es_admin = true, activo = true, credenciales_cambiadas_el = now()
 WHERE tenant_id = '${tenantId}' AND username = '${usuario}';

-- 2. Si no existía, lo crea. No hace nada si el UPDATE de arriba ya lo tocó.
INSERT INTO identidad_usuarios
  (id, tenant_id, username, nombre, password_hash, es_admin, activo, modulos_permitidos)
SELECT '${id}', '${tenantId}', '${usuario}', '${usuario}', '${hash}', true, true, '[]'::jsonb
 WHERE NOT EXISTS (
   SELECT 1 FROM identidad_usuarios
    WHERE tenant_id = '${tenantId}' AND username = '${usuario}'
 );
`);

  console.log('='.repeat(70));
  console.log('Después entra y cambia la clave desde la aplicación.');
  console.log('La clave no se imprimió en ninguna parte: solo su hash.');
  console.log('='.repeat(70));
}

main().catch((error) => {
  console.error('No se pudo generar:', error instanceof Error ? error.message : error);
  process.exit(1);
});
