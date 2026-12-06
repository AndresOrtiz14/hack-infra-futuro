// Una empresa real que entra por apta.higestio.com (Danilo, 06-12: "elimina la panaderia ficticia por ahora").
// Sus datos salen solo de lo que conectó: el SII vía Fapro y su sistema de ventas HiGestio. Payku y Fintoc quedan
// apagados para no mezclar datos de ejemplo con los reales, y nada se graba. Claude sí lee sus datos (el guion y los
// documentos) cuando el servidor tiene MODO_CLAUDE=real (Danilo, 06-12: "los datos los tiene que tomar el modelo y lo
// tiene que tomar claude como ya habiamos acordado").
import { normalizarRut } from '../../senales/src/base.ts';
import type { ModosDeSesion } from '../../senales/src/base.ts';
import type { CasoPyme } from './caso-demo.ts';

/** Lo que la pyme contó en el onboarding del front, pregunta a pregunta. */
export interface Declarado {
  nombre: string;
  /** RUT de quien entra (se compara con los representantes del SII). */
  rut: string | null;
  cargo: string | null;
  correo: string | null;
  empresaRut: string;
  empresaNombre: string;
  rubro: string | null;
  region: string | null;
  /** Desde cuándo opera, como lo dijo. */
  desde: string | null;
  /** Lo que dice que vende al mes, con IVA. */
  ventasMes: number | null;
  medios: string[];
  /** Cómo lleva sus ventas (sistema, cuaderno…). */
  registro: string | null;
  paraQue: string | null;
}

/** La panadería ficticia. Con DEMO_PANADERIA=0 (Dokploy, desde el 06-12) no se crea ninguna sesión de ejemplo. */
export const demoActiva = (): boolean => process.env.DEMO_PANADERIA !== '0';

/** Dígito verificador (módulo 11). `76.543.210-K` y `76543210K` sirven. */
export function rutValido(rut: string): boolean {
  const r = normalizarRut(rut);
  const m = /^(\d{1,8})-([\dK])$/.exec(r);
  if (!m) return false;
  let suma = 0;
  let factor = 2;
  for (const d of m[1].split('').reverse()) {
    suma += Number(d) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const dv = 11 - (suma % 11);
  return m[2] === (dv === 11 ? '0' : dv === 10 ? 'K' : String(dv));
}

const texto = (v: unknown, max = 200): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const CORREO = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;
const CAPITAL_DE_TRABAJO = /capital de trabajo|mercader|stock|inventario|sueldo|remuneraci|proveedor|deuda|liquidez|caja|insumo|materia prima/i;

/** Hoy en Chile, `AAAA-MM-DD`. */
export const hoyEnChile = (): string => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' });

/** El cuerpo de POST /api/sesion con `declarado` → la empresa real, o un error en simple para la pantalla. */
export function casoReal(b: Record<string, unknown>): { caso: CasoPyme } | { error: string } {
  const d = (b.declarado && typeof b.declarado === 'object' ? b.declarado : {}) as Record<string, unknown>;
  const empresaRut = texto(d.empresaRut, 20);
  if (!empresaRut || !rutValido(empresaRut)) return { error: 'El RUT de la empresa no es válido. Escríbelo con guion y dígito verificador, por ejemplo 76.123.456-7.' };
  const nombre = texto(d.nombre, 120);
  if (!nombre) return { error: 'Falta tu nombre.' };
  const rut = texto(d.rut, 20);
  if (rut && !rutValido(rut)) return { error: 'Tu RUT no es válido. Escríbelo con guion y dígito verificador.' };
  const correo = texto(d.correo, 200);
  if (correo && !CORREO.test(correo)) return { error: 'El correo no parece válido.' };
  const monto = Number(b.monto);
  if (!Number.isInteger(monto) || monto < 100_000 || monto > 2_000_000_000) return { error: 'El monto tiene que ser un número de pesos, entre cien mil y dos mil millones.' };
  const plazoMeses = Number(b.plazoMeses);
  if (!Number.isInteger(plazoMeses) || plazoMeses < 1 || plazoMeses > 120) return { error: 'El plazo tiene que ser de 1 a 120 meses.' };
  const ventas = d.ventasMes === null || d.ventasMes === undefined || d.ventasMes === '' ? null : Number(d.ventasMes);
  if (ventas !== null && (!Number.isFinite(ventas) || ventas < 0)) return { error: 'Lo que vendes al mes tiene que ser un número de pesos.' };

  const declarado: Declarado = {
    nombre,
    rut: rut ? normalizarRut(rut) : null,
    cargo: texto(d.cargo, 80),
    correo,
    empresaRut: normalizarRut(empresaRut),
    empresaNombre: texto(d.empresaNombre, 160) ?? normalizarRut(empresaRut),
    rubro: texto(d.rubro, 80),
    region: texto(d.region, 80),
    desde: texto(d.desde, 40),
    ventasMes: ventas === null ? null : Math.round(ventas),
    medios: Array.isArray(d.medios) ? d.medios.map((m) => texto(m, 40)).filter((m): m is string => m !== null).slice(0, 10) : [],
    registro: texto(d.registro, 80),
    paraQue: texto(d.paraQue, 200),
  };
  // Persona natural con giro (RUT bajo 50 millones): entra con su propio RUT.
  const personaNatural = Number(declarado.empresaRut.split('-')[0]) < 50_000_000;
  return {
    caso: {
      rut: declarado.empresaRut,
      empresa: declarado.empresaNombre,
      nombre: nombre.split(/\s+/)[0],
      quienEntra: personaNatural ? declarado.empresaRut : (declarado.rut ?? ''),
      correo: correo ?? '',
      declaradoMes: declarado.ventasMes ?? 0,
      pedido: {
        monto,
        plazoMeses,
        para: declarado.paraQue ?? 'su negocio',
        destino: declarado.paraQue && CAPITAL_DE_TRABAJO.test(declarado.paraQue) ? 'capital_de_trabajo' : 'inversion',
        cotizacion: false,
      },
      hoy: hoyEnChile(),
      // UF del 06-12-2026: $41.481,24 (mindicador.cl). Se ajusta con VALOR_UF en Dokploy.
      valorUf: Number(process.env.VALOR_UF) || 41_481,
      // El slug no tiene guion grabado: el analista usa la plantilla.
      analista: { slug: 'empresa-real', rubro: declarado.rubro ?? 'otros' },
      real: { declarado, fapro: false, faproVinculando: null, faproResumen: null, terminosSii: null, higestio: null },
    },
  };
}

/** Lo que usa una empresa real: solo lo que conectó, en real y sin respaldo grabado; Claude como diga MODO_CLAUDE. */
export function modosReales(c: CasoPyme): ModosDeSesion {
  return {
    modos: {
      fapro: c.real?.fapro ? 'real' : 'apagado',
      higestio: c.real?.higestio ? 'real' : 'apagado',
      // Las sanciones de la CMF de los socios, como en la prueba privada.
      croma: 'real',
      payku: 'apagado',
      fintoc: 'apagado',
      // Sin MODO_CLAUDE=real no hay respaldo grabado que sirva: queda apagado (plantilla y revisión de una persona).
      claude: process.env.MODO_CLAUDE === 'real' ? 'real' : 'apagado',
    },
    sinRespaldo: true,
  };
}
