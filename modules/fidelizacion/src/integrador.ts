// Administración de la plataforma. Uso:
//   tsx --env-file=.env src/integrador.ts crear <nombre>     (imprime la llave una sola vez)
//   tsx --env-file=.env src/integrador.ts suspender <slug>
//   tsx --env-file=.env src/integrador.ts activar <slug>
import { poolPropietario as pool } from './db.js';
import { migrar } from './migrar.js';
import { hashLlave, nuevaLlave } from './seguridad.js';

const [accion, valor] = process.argv.slice(2);
if (!accion || !valor) throw new Error('Uso: integrador <crear|suspender|activar> <valor>');
await migrar();
if (accion === 'crear') {
  const llave = nuevaLlave().replace('fid_', 'int_');
  await pool.query('INSERT INTO integradores (nombre, llave_hash) VALUES ($1, $2)', [valor, hashLlave(llave)]);
  console.log(`Llave de ${valor}: ${llave}`);
} else if (accion === 'suspender' || accion === 'activar') {
  const { rowCount } = await pool.query('UPDATE negocios SET estado = $1 WHERE slug = $2', [accion === 'activar' ? 'activo' : 'suspendido', valor]);
  console.log(rowCount ? 'Listo' : 'No existe ese negocio');
} else {
  throw new Error('Acción desconocida');
}
await pool.end();
