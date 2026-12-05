import { createHash, createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';

export const hashLlave = (llave: string) => createHash('sha256').update(llave).digest('hex');
export const nuevaLlave = () => `fid_${randomBytes(24).toString('hex')}`;
/** El ID que el cliente dicta en caja: 6 dígitos, sin ceros adelante. */
export const nuevoCodigo = () => String(randomInt(100_000, 1_000_000));
export const nuevaClaveCanje = () => String(randomInt(1_000, 10_000));
export const nuevoToken = () => randomBytes(24).toString('hex');

export function hashClave(clave: string): string {
  const sal = randomBytes(16).toString('hex');
  return `${sal}:${scryptSync(clave, sal, 32).toString('hex')}`;
}

export function claveCorrecta(clave: string, guardada: string): boolean {
  const [sal, hash] = guardada.split(':') as [string, string];
  return timingSafeEqual(scryptSync(clave, sal, 32), Buffer.from(hash, 'hex'));
}

const secreto = () => {
  const valor = process.env.SESSION_SECRET;
  if (!valor || valor.length < 32) throw new Error('SESSION_SECRET debe tener al menos 32 caracteres');
  return valor;
};
const firma = (texto: string) => createHmac('sha256', secreto()).update(texto).digest('hex');

export function crearSesion(slug: string, duracionMs = 12 * 3600_000): string {
  const cuerpo = `${slug}.${Date.now() + duracionMs}`;
  return `${cuerpo}.${firma(cuerpo)}`;
}

/** Devuelve a quién pertenece un valor firmado, o null si la firma no cuadra o venció. */
function dueñoFirmado(valor: string | undefined): string | null {
  if (!valor) return null;
  const corte = valor.lastIndexOf('.');
  if (corte < 0) return null;
  const cuerpo = valor.slice(0, corte);
  const dada = Buffer.from(valor.slice(corte + 1));
  const esperada = Buffer.from(firma(cuerpo));
  if (dada.length !== esperada.length || !timingSafeEqual(dada, esperada)) return null;
  const punto = cuerpo.lastIndexOf('.');
  return Number(cuerpo.slice(punto + 1)) > Date.now() ? cuerpo.slice(0, punto) : null;
}

export const sesionValida = (valor: string | undefined, slug: string) => dueñoFirmado(valor) === slug;

/** La sesión del panel es de una persona dentro de un negocio. */
// Lleva cuándo se abrió, para poder cerrar de una vez todas las sesiones anteriores a un cambio de clave.
export const crearSesionUsuario = (slug: string, usuarioId: string) => crearSesion(`${slug}~${usuarioId}~${Date.now()}`);
export function usuarioDeSesion(valor: string | undefined, slug: string): { id: string; desde: number } | null {
  const dueño = dueñoFirmado(valor);
  if (!dueño?.startsWith(`${slug}~`)) return null;
  const [id, desde] = dueño.slice(slug.length + 1).split('~');
  return id ? { id, desde: Number(desde) || 0 } : null;
}

/** Reglas de la clave, las mismas que se ven marcarse en pantalla. Devuelve el problema o null. */
export function problemaDeClave(clave: string, correo = ''): string | null {
  if (clave.length < 8) return 'La clave debe tener 8 caracteres o más.';
  if (clave.length > 200) return 'La clave es demasiado larga.';
  if (!/[a-zA-ZñÑáéíóúÁÉÍÓÚ]/.test(clave) || !/\d/.test(clave)) return 'La clave debe tener al menos una letra y un número.';
  const usuario = correo.split('@')[0]!.toLowerCase();
  if (usuario.length >= 3 && clave.toLowerCase().includes(usuario)) return 'La clave no puede contener tu correo.';
  return null;
}

/** Límite simple en memoria: alcanza para una sola réplica. */
const intentos = new Map<string, { n: number; hasta: number }>();
export function permitido(clave: string, maximo: number, ventanaMs: number): boolean {
  const ahora = Date.now();
  const actual = intentos.get(clave);
  if (!actual || actual.hasta < ahora) {
    intentos.set(clave, { n: 1, hasta: ahora + ventanaMs });
    return true;
  }
  actual.n += 1;
  return actual.n <= maximo;
}

/** Solo para las pruebas: cada prueba parte sin intentos gastados. */
export function olvidarIntentos(): void { intentos.clear(); }
