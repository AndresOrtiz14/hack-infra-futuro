import { ClaveInseguraException } from '../shared.exceptions';

/**
 * QUÉ CLAVE NUEVA SE ACEPTA.
 *
 * El mínimo de 8 caracteres no alcanza solo: "12345678" y "colocolo" tienen
 * ocho, y son de lo primero que prueba cualquiera que intente entrar. En un
 * sistema donde el usuario "admin" se llama igual en todos los negocios, la
 * única barrera que queda es la clave, así que las que se adivinan en un par
 * de intentos no se aceptan.
 *
 * SE APLICA SOLO AL PONER UNA CLAVE NUEVA: al registrar el negocio, al crear un
 * usuario, cuando el admin le pone una a otro, cuando uno se cambia la suya y
 * al reponerla con el enlace del correo. NUNCA al entrar: quien ya tiene una
 * clave débil tiene que poder seguir entrando hasta cambiarla, y negarle la
 * entrada por la clave que eligió hace meses sería dejarlo afuera del local.
 *
 * Es una función de dominio sin dependencias porque la usan dos módulos que no
 * se pueden importar entre sí (identidad y tenancy).
 */

/** El mínimo de siempre. No se sube: rompería claves que hoy son válidas. */
export const LARGO_MINIMO_DE_CLAVE = 8;

/**
 * El máximo. Ninguna persona escribe una clave más larga, y sin tope el alta
 * (que es pública) recibía claves de megas que había que recorrer antes de
 * contestar. Va también en los DTO (`@MaxLength`), para cortar antes todavía.
 */
export const LARGO_MAXIMO_DE_CLAVE = 128;

/** Con menos letras que esto, el usuario o la dirección solo cuentan si la clave es idéntica. */
const LARGO_MINIMO_PARA_CONTENER = 5;

/**
 * LAS CLAVES QUE SE PRUEBAN PRIMERO, ya normalizadas (minúsculas, sin tildes,
 * sin símbolos). Las internacionales de siempre y las de acá: equipos de
 * fútbol, "chile", "hola", "teamo", y las que salen del propio negocio
 * ("caja123", "botilleria", "admin123").
 *
 * No hace falta escribir cada variante con números al final: la comprobación
 * también mira la palabra sin los números ni símbolos del final, así que
 * "chile" ya tapa "chile2026" y "Chile2026!".
 */
const MAS_USADAS: readonly string[] = [
  // Números y teclado
  '123456', '1234567', '12345678', '123456789', '1234567890', '0123456789', '12345', '1234',
  '111111', '1111111', '11111111', '000000', '0000000', '00000000', '123123', '12341234',
  '123123123', '654321', '87654321', '987654321', '9876543210', '121212', '112233', '11223344',
  '123321', '147258', '147258369', '159753', '159357', '852456', '456789', '20202020', '19191919',
  'qwerty', 'qwertyuiop', 'qwerty123', 'qwe123', '123qwe', 'qwer1234', 'asdf', 'asdfgh',
  'asdfghjkl', 'asdf1234', 'zxcvbnm', 'zxcvbn', '1q2w3e4r', '1q2w3e4r5t', '1q2w3e', 'q1w2e3r4',
  'q1w2e3r4t5', '1qaz2wsx', 'zaq12wsx', 'qazwsx', 'abc123', 'abcd1234', 'a1b2c3d4', 'abcdef',
  'abcdefg', 'abcdefgh', 'abc12345', 'aaaaaa', 'aaaaaaaa', 'qwertz', 'azerty', 'asdasd', 'qweasd',
  'qweasdzxc', 'poiuytrewq', 'mnbvcxz',
  // Internacionales
  'password', 'password1', 'passwort', 'passw0rd', 'pass', 'pass123', 'pass1234', 'letmein',
  'welcome', 'login', 'admin', 'admin123', 'admin1234', 'administrator', 'root', 'toor', 'guest',
  'default', 'changeme', 'secret', 'master', 'iloveyou', 'princess', 'monkey', 'dragon',
  'football', 'baseball', 'soccer', 'sunshine', 'shadow', 'superman', 'batman', 'trustno1',
  'starwars', 'whatever', 'freedom', 'hello', 'charlie', 'michael', 'jennifer', 'jordan',
  'computer', 'internet', 'samsung', 'google', 'facebook', 'instagram', 'iphone', 'mustang',
  'access', 'flower', 'killer', 'pokemon', 'naruto', 'minecraft', 'test', 'testing', 'user',
  'usuario', 'love', 'lovely', 'loveyou', 'blink182', 'matrix', 'ninja', 'cheese', 'pepper',
  // De acá
  'contrasena', 'micontrasena', 'clave', 'miclave', 'claveclave', 'secreto', 'chile', 'vivachile',
  'chilechile', 'chileno', 'chilena', 'colocolo', 'colocolo91', 'albo', 'udechile', 'laudechile',
  'universidaddechile', 'bulla', 'catolica', 'cruzados', 'wanderers', 'everton', 'cobreloa',
  'huachipato', 'santiago', 'valparaiso', 'vina', 'vinadelmar', 'concepcion', 'temuco',
  'antofagasta', 'rancagua', 'talca', 'chillan', 'puertomontt', 'hola', 'holahola', 'holamundo',
  'holaquetal', 'amor', 'amormio', 'miamor', 'teamo', 'teamomucho', 'tequiero', 'corazon',
  'mama', 'mami', 'papa', 'papi', 'familia', 'hijos', 'mishijos', 'dios', 'diosesamor', 'jesus',
  'jesucristo', 'cristo', 'angel', 'angelito', 'princesa', 'bonita', 'hermosa', 'mariposa',
  'estrella', 'futbol', 'gato', 'gatito', 'perro', 'perrito', 'negro', 'negrito', 'flaca',
  'flaco', 'gordo', 'gorda', 'chanchito', 'sol', 'luna', 'cielo', 'verano', 'invierno',
  'primavera', 'otono', 'pelota', 'casa', 'micasa', 'feliz', 'alegria', 'esperanza', 'libertad',
  'diciembre', 'septiembre', 'dieciocho', 'chao', 'hola1234', 'weon', 'wena', 'cachai',
  // Del propio negocio
  'tienda', 'mitienda', 'negocio', 'minegocio', 'almacen', 'minimarket', 'supermercado',
  'botilleria', 'botilleria1', 'restaurant', 'restaurante', 'bodega', 'verduleria', 'panaderia',
  'distribuidora', 'carniceria', 'ferreteria', 'libreria', 'farmacia', 'caja', 'cajachica',
  'cajero', 'cajera', 'vendedor', 'vendedora', 'venta', 'ventas', 'empresa', 'miempresa',
  'local', 'mostrador', 'boleta', 'factura', 'sii', 'pyme', 'gestio', 'higestio', 'administrador',
  'admin2024', 'admin2025', 'admin2026', 'dueno', 'jefe', 'jefa', 'encargado', 'encargada',
  'supervisor', 'supervisora', 'inventario', 'bodeguero', 'garzon', 'cocina', 'cliente',
  'clientes', 'bienvenido', 'bienvenida', 'nuevo', 'nueva', 'cambiar', 'cambiame', 'temporal',
];

const LISTA = new Set(MAS_USADAS);

/** Lo que una clave necesita para compararse con otra palabra: o el usuario, o la dirección. */
export interface ContextoDeLaClave {
  /** Con qué entra la persona: `admin`, `rosa`. */
  username?: string | null;
  /** La dirección del negocio: `elsol` de `elsol.higestio.com`. */
  subdominio?: string | null;
}

/**
 * Minúsculas, sin tildes y sin nada que no sea letra o número: "Colo-Colo" y
 * "colocolo" son la misma clave para quien la adivina.
 *
 * Letra o número de CUALQUIER escritura (`\p{L}`, `\p{N}`), no solo a-z: una
 * clave en cirílico o en griego quedaba vacía y se rechazaba como "de las más
 * usadas". Los emojis sí se van, y por eso una clave que queda vacía después
 * de esto nunca cuenta como común (ver `problemaDeLaClave`).
 */
function normalizar(texto: string): string {
  return sinTildes(texto.toLowerCase()).replace(/[^\p{L}\p{N}]/gu, '');
}

/** Sin las marcas que se agregan a una letra (tildes, diéresis): "ñ" y "é" quedan "n" y "e". */
function sinTildes(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '');
}

/**
 * Saca del final todo lo que no es letra.
 *
 * Con un ciclo y NO con `.replace(/[^a-z]+$/, '')`, que era lo que había: con
 * una clave como "1111…1a" esa expresión prueba desde cada posición hasta el
 * final, y el trabajo crece con el cuadrado del largo. Con 40.000 caracteres
 * dejaba al servidor entero sin contestar cinco segundos, y el alta de un
 * negocio es pública.
 */
function sinLoQueNoEsLetraAlFinal(texto: string): string {
  const caracteres = Array.from(texto);
  while (caracteres.length > 0 && !/^\p{L}$/u.test(caracteres[caracteres.length - 1])) {
    caracteres.pop();
  }
  return caracteres.join('');
}

/**
 * La palabra que queda al sacarle los números y símbolos del final, y leída
 * "sin disfraz" (`p@ssw0rd` es `password`). Es la forma en que la gente
 * cumple una regla de "ponle números": `chile` pasa a `chile2026!`, y quien
 * adivina claves lo sabe.
 */
function palabraDeFondo(texto: string): string {
  const sinCola = sinLoQueNoEsLetraAlFinal(sinTildes(texto.toLowerCase()));
  const sinDisfraz = sinCola
    .replace(/[@4]/g, 'a')
    .replace(/3/g, 'e')
    .replace(/[1!]/g, 'i')
    .replace(/0/g, 'o')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't');
  return normalizar(sinDisfraz);
}

/**
 * "aaaaaaaa", "12345678", "87654321", "abcdefgh": se teclean sin pensar. Se
 * mira por caracteres y no por unidades de UTF-16, para no confundir dos
 * emojis distintos con uno repetido.
 */
function esUnaSecuencia(texto: string): boolean {
  const caracteres = Array.from(texto);
  if (caracteres.length < 2) return false;
  if (caracteres.every((c) => c === caracteres[0])) return true;
  const pasos = new Set<number>();
  for (let i = 1; i < caracteres.length; i++) {
    pasos.add((caracteres[i].codePointAt(0) ?? 0) - (caracteres[i - 1].codePointAt(0) ?? 0));
  }
  return pasos.size === 1 && (pasos.has(1) || pasos.has(-1));
}

/**
 * ¿Lleva adentro esa palabra? Con menos de cinco letras solo cuenta si la clave
 * es idéntica: una dirección como "mini" no puede prohibir "dominio-rojo-77".
 */
function contiene(clave: string, palabra: string | null | undefined): boolean {
  const termino = normalizar(palabra ?? '');
  if (termino === '') return false;
  if (termino.length < LARGO_MINIMO_PARA_CONTENER) return clave === termino;
  return clave.includes(termino);
}

/** El motivo por el que no sirve, o `null` si sirve. No lanza: para quien quiera preguntar sin cortar. */
export function problemaDeLaClave(clave: string, contexto: ContextoDeLaClave = {}): string | null {
  // El máximo antes que nada: todo lo de abajo recorre la clave.
  if (clave.length > LARGO_MAXIMO_DE_CLAVE) {
    return `La clave puede tener hasta ${LARGO_MAXIMO_DE_CLAVE} caracteres.`;
  }
  if (clave.length < LARGO_MINIMO_DE_CLAVE) {
    return `La clave necesita al menos ${LARGO_MINIMO_DE_CLAVE} caracteres.`;
  }
  const normalizada = normalizar(clave);
  // Lo que queda vacío al normalizar (una clave de puros emojis) no es "de las
  // más usadas": no hay palabra que comparar.
  const comun =
    (normalizada !== '' && LISTA.has(normalizada)) ||
    LISTA.has(palabraDeFondo(clave)) ||
    esUnaSecuencia(normalizada) ||
    esUnaSecuencia(clave.toLowerCase());
  if (comun) {
    return 'Esa clave es de las más usadas y se adivina en segundos. Elige otra más difícil de adivinar, por ejemplo tres palabras que no tengan que ver entre sí.';
  }
  if (contiene(normalizada, contexto.username)) {
    return 'La clave no puede llevar el nombre de usuario. Elige otra más difícil de adivinar.';
  }
  if (contiene(normalizada, contexto.subdominio)) {
    return 'La clave no puede llevar la dirección del negocio. Elige otra más difícil de adivinar.';
  }
  return null;
}

/** Corta con `CLAVE_INSEGURA` (400) si la clave nueva no sirve. */
export function exigirClaveSegura(clave: string, contexto: ContextoDeLaClave = {}): void {
  const problema = problemaDeLaClave(clave, contexto);
  if (problema !== null) {
    throw new ClaveInseguraException(problema);
  }
}
