// Trae ventas de los sistemas que no avisan solos. Uso:
//   tsx --env-file=.env src/traer.ts <id de conexión> <desde YYYY-MM-DD> <hasta YYYY-MM-DD>
import { desdeFudo, desdeToteat } from './adaptadores.js';
import { comoNegocio, poolPropietario as pool } from './db.js';
import { registrarVenta, type Conexion, type VentaNormalizada } from './motor.js';

const requerida = (nombre: string) => {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`Falta la variable ${nombre}`);
  return valor;
};

export async function traerFudo(desde: string, hasta: string): Promise<VentaNormalizada[]> {
  const auth = await fetch('https://auth.fu.do/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ apiKey: requerida('FUDO_API_KEY'), apiSecret: requerida('FUDO_API_SECRET') }),
  });
  if (!auth.ok) throw new Error(`Fudo rechazó la autenticación: ${auth.status}`);
  const { token } = (await auth.json()) as { token: string };
  const ventas: VentaNormalizada[] = [];
  const tamano = 500;
  for (let pagina = 1; ; pagina++) {
    const url = new URL('https://api.fu.do/v1alpha1/sales');
    url.searchParams.set('filter[closedAt]', `and(gte.${desde}T00:00:00Z,lt.${hasta}T00:00:00Z)`);
    url.searchParams.set('include', 'items.product.productCategory,payments.paymentMethod,customer');
    url.searchParams.set('page[size]', String(tamano));
    url.searchParams.set('page[number]', String(pagina));
    const respuesta = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
    if (!respuesta.ok) throw new Error(`Fudo respondió ${respuesta.status}`);
    const { data, included = [] } = (await respuesta.json()) as { data: any[]; included?: any[] };
    for (const venta of data) {
      const normalizada = desdeFudo(venta, included);
      if (normalizada) ventas.push(normalizada);
    }
    if (data.length < tamano) return ventas;
  }
}

/** Toteat acepta hasta 15 días por consulta y 3 consultas por minuto. */
export async function traerToteat(desde: string, hasta: string): Promise<VentaNormalizada[]> {
  const url = new URL('https://api.toteat.com/mw/or/1.0/sales');
  url.searchParams.set('xir', requerida('TOTEAT_XIR'));
  url.searchParams.set('xil', requerida('TOTEAT_XIL'));
  url.searchParams.set('xiu', requerida('TOTEAT_XIU'));
  url.searchParams.set('xapitoken', requerida('TOTEAT_TOKEN'));
  url.searchParams.set('ini', desde.replaceAll('-', ''));
  url.searchParams.set('end', hasta.replaceAll('-', ''));
  const respuesta = await fetch(url);
  if (!respuesta.ok) throw new Error(`Toteat respondió ${respuesta.status}`);
  const cuerpo = (await respuesta.json()) as { data?: Record<string, any>[] };
  return desdeToteat(cuerpo.data ?? []);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [conexionId, desde, hasta] = process.argv.slice(2);
  if (!conexionId || !desde || !hasta) throw new Error('Uso: traer <conexión> <desde> <hasta>');
  const { rows } = await pool.query<Conexion>('SELECT * FROM conexiones WHERE id = $1 AND activa', [conexionId]);
  const conexion = rows[0];
  if (!conexion) throw new Error('No existe esa conexión');
  const ventas = conexion.tipo === 'fudo' ? await traerFudo(desde, hasta)
    : conexion.tipo === 'toteat' ? await traerToteat(desde, hasta)
    : (() => { throw new Error('Esta conexión recibe sus ventas por la API'); })();
  for (const venta of ventas) await comoNegocio(conexion.negocio_id, () => registrarVenta(conexion, venta, venta));
  console.log(`${ventas.length} ventas procesadas`);
  await pool.end();
}
