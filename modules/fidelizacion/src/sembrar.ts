// Crea un negocio de prueba. Solo para local: imprime las llaves una vez.
import { comoSistema, poolPropietario as pool } from './db.js';
import { migrar } from './migrar.js';
import { registrarVenta, type Conexion } from './motor.js';
import { hashClave, hashLlave, nuevaLlave, nuevoCodigo, nuevoToken } from './seguridad.js';

if (!process.env.DATABASE_URL?.includes('localhost')) throw new Error('El sembrado es solo para la base local');
await migrar();
const clave = nuevaLlave().slice(4, 16);
const { rows: [negocio] } = await pool.query(
  `INSERT INTO negocios (slug, nombre, color, clave_panel) VALUES ('cafe-demo', 'Café Demo', '#7c3f1d', $1)
   ON CONFLICT (slug) DO UPDATE SET clave_panel = EXCLUDED.clave_panel RETURNING id, (xmax = 0) AS nuevo`,
  [hashClave(clave)],
);
// La dueña de prueba entra por /entrar con su correo y esta clave; el cajero se invita desde Equipo.
const claveDueña = `${clave}-1a`;
await pool.query(
  `INSERT INTO usuarios (negocio_id, nombre, correo, rol, clave_hash) VALUES ($1, 'Daniela', 'duena@cafe-demo.test', 'dueno', $2)
   ON CONFLICT ((lower(correo))) WHERE correo IS NOT NULL DO UPDATE SET clave_hash = EXCLUDED.clave_hash, activo = true`,
  [negocio.id, hashClave(claveDueña)],
);
console.log(`Entrar: http://localhost:4600/entrar  correo: duena@cafe-demo.test  clave: ${claveDueña}`);
if (!negocio.nuevo) { console.log('El negocio ya existía: se cambiaron solo las claves.'); await pool.end(); process.exit(0); }

const conexiones: Record<string, Conexion> = {};
for (const tipo of ['generica', 'fudo', 'toteat']) {
  const llave = nuevaLlave();
  const { rows } = await pool.query<Conexion>(
    'INSERT INTO conexiones (negocio_id, tipo, nombre, llave_hash) VALUES ($1,$2,$2,$3) RETURNING id, negocio_id, tipo',
    [negocio.id, tipo, hashLlave(llave)],
  );
  conexiones[tipo] = rows[0]!;
  console.log(`Llave ${tipo}: ${llave}`);
}
await pool.query(
  `INSERT INTO programas (negocio_id, nombre, premio, meta, modo, categoria) VALUES
   ($1, 'Cafés', 'Un café gratis', 10, 'por_unidad', 'Cafetería'),
   ($1, 'Visitas', '20% en tu próxima compra', 5, 'por_compra', NULL)`,
  [negocio.id],
);
const personas = [['Ana Rojas', '+56911111111'], ['Luis Soto', '+56922222222'], ['Carla Díaz', '+56933333333']] as const;
const codigos: string[] = [];
for (const [nombre, telefono] of personas) {
  const codigo = nuevoCodigo();
  codigos.push(codigo);
  await pool.query(
    `INSERT INTO clientes (negocio_id, correo, telefono, nombre, codigo, token_wallet, acepto_datos_en) VALUES ($1,$2,$3,$4,$5,$6,now())`,
    [negocio.id, `${telefono.slice(-4)}@ejemplo.test`, telefono, nombre, codigo, nuevoToken()],
  );
}
const catalogo = [['Latte', 'Cafetería', 3200], ['Americano', 'Cafetería', 2500], ['Croissant', 'Panadería', 2800], ['Sándwich', 'Cocina', 6900]] as const;
for (let i = 0; i < 40; i++) {
  const lineas = [catalogo[i % 4]!, catalogo[(i * 3 + 1) % 4]!].map(([nombre, categoria, precio]) => ({ nombre, categoria, cantidad: 1, precio_unitario: precio, total: precio }));
  await comoSistema(() => registrarVenta(conexiones.generica!, {
    externo_id: `demo-${i}`,
    fecha: new Date(Date.now() - i * 86_400_000 / 2).toISOString(),
    total: lineas.reduce((s, l) => s + l.total, 0),
    canal: ['salon', 'para llevar', 'delivery'][i % 3]!,
    medio_pago: ['débito', 'crédito', 'efectivo'][i % 3]!,
    local: i % 2 ? 'Centro' : 'Mall',
    anulada: false,
    codigo_cliente: i % 5 === 4 ? null : codigos[i % 3],
    items: lineas,
  }, { demo: true }));
}
await pool.end();
