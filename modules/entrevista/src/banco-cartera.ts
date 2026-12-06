// La cartera del Banco Simulado (Apta, 06-12): el panel del banco ve los ingresos y egresos de sus 8 clientes ficticios.
// El banco "carga" los datos de a un mes: `mesCargado` parte en 2026-10 y nada posterior se ve. Estado global en
// memoria (un solo proceso), como el resto del lado del banco. Los datos salen de senales/src/banco-simulado.ts.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { BANCO_SIMULADO, CLIENTES_BANCO, MES_INICIAL_CARGADO, ULTIMO_MES, mesesDe, parteEfectivoSii } from '../../senales/src/banco-simulado.ts';
import type { ClienteBanco, MesCliente } from '../../senales/src/banco-simulado.ts';
import { ultimosMeses } from '../../senales/src/base.ts';

let mesCargado = MES_INICIAL_CARGADO;

const ALERTA_EGRESOS = 'Egresos sobre ingresos 2 meses seguidos';
const ALERTA_CAIDA = 'Ingresos cayeron 20 % o más';
const ALERTA_EFECTIVO = 'Deposita mucho menos de lo que declara al SII';

function json(res: ServerResponse, status: number, cuerpo: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(cuerpo));
}

const sumar = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const promedio = (xs: number[]) => (xs.length ? Math.round(sumar(xs) / xs.length) : 0);

/** El mes que sigue al cargado, o null si ya no quedan. */
function siguienteMes(): string | null {
  if (mesCargado >= ULTIMO_MES) return null;
  const [a, m] = mesCargado.split('-').map(Number);
  const d = new Date(Date.UTC(a, m, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Los meses del cliente que el banco ya cargó. */
const visibles = (id: string): MesCliente[] => mesesDe(id).filter((m) => m.mes <= mesCargado);

/** Las alertas del cliente mirando solo hasta el mes cargado. */
function alertasDe(id: string): string[] {
  const m = visibles(id);
  const alertas: string[] = [];
  const n = m.length;
  if (n >= 2 && m[n - 1].egresos > m[n - 1].ingresos && m[n - 2].egresos > m[n - 2].ingresos) alertas.push(ALERTA_EGRESOS);
  // Se compara con el mismo mes del año anterior, para que diciembre alto no cuente como caída.
  const antes = n ? mesesDe(id).find((x) => x.mes === ultimosMeses(m[n - 1].mes, 13)[0]) : undefined;
  if (antes && m[n - 1].ingresos <= antes.ingresos * 0.8) alertas.push(ALERTA_CAIDA);
  const seis = m.slice(-6);
  if (seis.length >= 3) {
    const esperado = sumar(seis.map((x) => x.declaradoSii)) * parteEfectivoSii(id);
    if (esperado > 0 && sumar(seis.map((x) => x.efectivoDepositado)) < esperado * 0.5) alertas.push(ALERTA_EFECTIVO);
  }
  return alertas;
}

const variacion = (m: MesCliente[]): number | null => {
  if (m.length < 2 || m[m.length - 2].ingresos === 0) return null;
  return Math.round((m[m.length - 1].ingresos / m[m.length - 2].ingresos - 1) * 10_000) / 10_000;
};

function vistaCartera() {
  const filas = CLIENTES_BANCO.map((c) => {
    const m = visibles(c.id);
    const ultimo = m[m.length - 1];
    return {
      id: c.id,
      nombre: c.nombre,
      rubro: c.rubro,
      region: c.region,
      ingresos: ultimo?.mes === mesCargado ? ultimo.ingresos : 0,
      egresos: ultimo?.mes === mesCargado ? ultimo.egresos : 0,
      neto: ultimo?.mes === mesCargado ? ultimo.neto : 0,
      variacionIngresos: variacion(m),
      alerta: alertasDe(c.id)[0] ?? null,
    };
  });
  const serie = ultimosMeses(mesCargado, 12).map((mes) => {
    const delMes = CLIENTES_BANCO.map((c) => mesesDe(c.id).find((x) => x.mes === mes)).filter((x): x is MesCliente => Boolean(x));
    return { mes, ingresos: sumar(delMes.map((x) => x.ingresos)), egresos: sumar(delMes.map((x) => x.egresos)) };
  });
  const ingresos = sumar(filas.map((f) => f.ingresos));
  const egresos = sumar(filas.map((f) => f.egresos));
  return {
    banco: BANCO_SIMULADO.nombre,
    mesCargado,
    siguiente: siguienteMes(),
    resumen: { mes: mesCargado, ingresos, egresos, neto: ingresos - egresos, clientes: filas.length, enAlerta: filas.filter((f) => f.alerta).length },
    serie,
    clientes: filas,
  };
}

const porMonto = (r: Record<string, number>) => Object.entries(r).map(([categoria, monto]) => ({ categoria, monto })).sort((a, b) => b.monto - a.monto);

function vistaCliente(c: ClienteBanco) {
  const todos = visibles(c.id);
  const meses = todos.slice(-12);
  const actual = todos[todos.length - 1];
  const ventas = meses.map((x) => x.ventasSistema).filter((x): x is number => x !== null);
  const ingresosBanco = promedio(meses.map((x) => x.ingresos));
  const declarado = promedio(meses.map((x) => x.declaradoSii));
  const alertas = alertasDe(c.id);
  const razon = declarado ? ingresosBanco / declarado : 1;
  const cuadra = razon >= 0.8 && razon <= 1.1 && !alertas.includes(ALERTA_EFECTIVO);
  const nota = cuadra
    ? 'Lo que entra al banco calza con lo que declaró al SII.'
    : alertas.includes(ALERTA_EFECTIVO)
      ? 'Declara más ventas en efectivo de las que deposita: lo del banco no calza con el SII.'
      : 'Lo que entra al banco no calza bien con lo que declaró al SII.';
  return {
    id: c.id,
    nombre: c.nombre,
    razonSocial: c.razonSocial,
    rut: c.rut,
    rubro: c.rubro,
    region: c.region,
    clienteDesde: c.clienteDesde,
    mesCargado,
    meses: meses.map((x) => ({ mes: x.mes, ingresos: x.ingresos, egresos: x.egresos, neto: x.neto, ventasSistema: x.ventasSistema, declaradoSii: x.declaradoSii, efectivoDepositado: x.efectivoDepositado })),
    categorias: actual ? { mes: actual.mes, ingresos: porMonto(actual.porCategoria.ingresos), egresos: porMonto(actual.porCategoria.egresos) } : { mes: mesCargado, ingresos: [], egresos: [] },
    movimientos: actual ? actual.movimientos : [],
    carpeta: { ventasSistemaPromedio: promedio(ventas), declaradoSiiPromedio: declarado, ingresosBancoPromedio: ingresosBanco, egresosBancoPromedio: promedio(meses.map((x) => x.egresos)), cuadra, nota },
    alertas,
  };
}

/**
 * Atiende las rutas de la cartera (`/api/banco/cartera...`). El token ya lo revisó banco.ts. Devuelve true si la ruta era suya.
 */
export function manejarCartera(req: IncomingMessage, res: ServerResponse, ruta: string): boolean {
  const metodo = req.method ?? 'GET';
  if (ruta === '/api/banco/cartera' && metodo === 'GET') return json(res, 200, vistaCartera()), true;
  if (ruta === '/api/banco/cartera/cargar' && metodo === 'POST') {
    const sig = siguienteMes();
    if (!sig) return json(res, 409, { error: 'Ya no hay más meses para cargar.' }), true;
    mesCargado = sig;
    return json(res, 200, { mesCargado, siguiente: siguienteMes() }), true;
  }
  if (ruta === '/api/banco/cartera/reiniciar' && metodo === 'POST') {
    mesCargado = MES_INICIAL_CARGADO;
    return json(res, 200, { mesCargado, siguiente: siguienteMes() }), true;
  }
  const m = /^\/api\/banco\/cartera\/([^/]+)$/.exec(ruta);
  if (m && metodo === 'GET') {
    const c = CLIENTES_BANCO.find((x) => x.id === m[1]);
    if (!c) return json(res, 404, { error: 'No existe ese cliente.' }), true;
    return json(res, 200, vistaCliente(c)), true;
  }
  return false;
}

/** Solo para las pruebas. */
export function olvidarCartera(): void {
  mesCargado = MES_INICIAL_CARGADO;
}
