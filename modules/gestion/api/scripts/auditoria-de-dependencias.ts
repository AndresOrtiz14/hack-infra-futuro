/**
 * LA AUDITORÍA DE DEPENDENCIAS, CON SUS EXCEPCIONES A LA VISTA.
 *
 * Uso:
 *   npm run auditoria
 *
 * Es el paso "Auditoría de dependencias" del CI. Corre `npm audit` y falla con
 * el mismo umbral que tenía antes (`npm audit --audit-level=high`): cualquier
 * aviso alto o crítico lo pone en rojo. La única diferencia es una lista corta
 * de excepciones, más abajo.
 *
 * POR QUÉ HACE FALTA. Hay avisos que no tienen arreglo publicado: la última
 * versión del paquete sigue cayendo en el rango vulnerable. `npm audit` no sabe
 * ignorar nada, así que con uno de esos el paso queda rojo para siempre, y un
 * check que nadie puede poner verde no se arregla: se aprende a ignorar, junto
 * con el próximo aviso que sí importe. Eso pasó desde el 04-10-2026.
 *
 * UNA EXCEPCIÓN NO ES PARA SIEMPRE. El script vuelve a fallar si:
 *   - aparece cualquier otro aviso alto o crítico;
 *   - el aviso exceptuado ya tiene arreglo (se aplica y se borra la excepción);
 *   - el aviso exceptuado ya no aparece (la excepción sobra y se borra).
 * Ninguna de las tres depende de la fecha, a propósito: el CI no se pone rojo
 * solo un lunes cualquiera sin que nadie haya cambiado nada.
 *
 * LO QUE QUEDA ABAJO DEL UMBRAL y por eso no necesita excepción:
 *   sprintf-js (GHSA-hp3w-g68c-fv3c, moderado). Llega por jest, a través de
 *   babel-plugin-istanbul, js-yaml 3 y argparse 1, y argparse solo lo usa el
 *   comando de consola de js-yaml, que nadie ejecuta. No tiene arreglo
 *   publicado, y subir a jest 30 tampoco lo saca: se comprobó resolviendo
 *   jest@30.5.2 en limpio, sigue entrando por el mismo camino.
 */
import { spawnSync } from 'node:child_process';

export interface Excepcion {
  /** El identificador del aviso, tal como sale al final de su URL. */
  aviso: string;
  paquete: string;
  /** Por qué no nos alcanza. Se imprime en cada corrida del CI. */
  motivo: string;
}

/**
 * Vacía desde el 03-11-2026: la de node-forge (GHSA-86w9-cpqp-85rv) se borró al
 * subir a 1.4.2, que la arregla junto con los avisos altos que salieron después.
 */
export const EXCEPCIONES: readonly Excepcion[] = [];

type Severidad = 'info' | 'low' | 'moderate' | 'high' | 'critical';

const BLOQUEAN: readonly Severidad[] = ['high', 'critical'];

/** Un aviso tal como viene dentro de `via` en el JSON de `npm audit`. */
interface AvisoDeNpm {
  name: string;
  title: string;
  url: string;
  severity: Severidad;
  range: string;
}

interface VulnerabilidadDeNpm {
  via: Array<string | AvisoDeNpm>;
  fixAvailable: boolean | { name: string; version: string; isSemVerMajor: boolean };
}

interface ReporteDeNpm {
  vulnerabilities?: Record<string, VulnerabilidadDeNpm>;
  error?: { summary?: string; detail?: string };
}

export interface Aviso {
  aviso: string;
  paquete: string;
  severidad: Severidad;
  titulo: string;
  url: string;
}

export interface ExcepcionConArreglo {
  excepcion: Excepcion;
  /** Qué hacer: `npm audit fix`, o el salto de versión que lo arregla. */
  arreglo: string;
}

export interface Resultado {
  aprobada: boolean;
  /** Altos o críticos sin excepción: son los que ponen el CI en rojo. */
  bloqueantes: Aviso[];
  exceptuados: Array<Aviso & { motivo: string }>;
  /** Moderados y bajos: se informan, no bloquean. */
  menores: Aviso[];
  conArreglo: ExcepcionConArreglo[];
  sobrantes: Excepcion[];
}

/** `https://github.com/advisories/GHSA-xxxx` → `GHSA-xxxx`. */
function idDelAviso(url: string): string {
  return url.slice(url.lastIndexOf('/') + 1);
}

function clave(paquete: string, aviso: string): string {
  return `${paquete} ${aviso}`;
}

function arregloDisponible(
  paquete: string,
  vulnerabilidad: VulnerabilidadDeNpm | undefined,
): string | null {
  const arreglo = vulnerabilidad?.fixAvailable;
  if (arreglo === true) return 'npm audit fix';
  // `npm audit` a veces propone un "arreglo" que es bajar OTRO paquete a una
  // versión de hace años (hoy, para braces, tsc-alias@1.0.11). Eso no arregla
  // nada; solo cuenta cuando lo que se sube es el propio paquete del aviso.
  if (arreglo && arreglo.name === paquete)
    return `${arreglo.name}@${arreglo.version} (versión mayor)`;
  return null;
}

export function evaluarAuditoria(reporte: unknown, excepciones: readonly Excepcion[]): Resultado {
  const { vulnerabilities, error } = (reporte ?? {}) as ReporteDeNpm;
  // Sin reporte no hay auditoría, y una auditoría que no se pudo hacer no pasa:
  // si npm no llega al registro, el paso tiene que salir rojo, no verde.
  if (error || !vulnerabilities) {
    throw new Error(
      `npm audit no entregó un reporte: ${error?.summary ?? String(JSON.stringify(reporte)).slice(0, 200)}`,
    );
  }

  // Un mismo aviso aparece en cada paquete que lo arrastra; se cuenta una vez.
  const avisos = new Map<string, Aviso>();
  for (const vulnerabilidad of Object.values(vulnerabilities)) {
    for (const via of vulnerabilidad.via) {
      if (typeof via === 'string') continue;
      const aviso = idDelAviso(via.url);
      avisos.set(clave(via.name, aviso), {
        aviso,
        paquete: via.name,
        severidad: via.severity,
        titulo: via.title,
        url: via.url,
      });
    }
  }

  const porClave = new Map(excepciones.map((e) => [clave(e.paquete, e.aviso), e]));
  const resultado: Resultado = {
    aprobada: false,
    bloqueantes: [],
    exceptuados: [],
    menores: [],
    conArreglo: [],
    sobrantes: [],
  };

  for (const [k, aviso] of avisos) {
    const excepcion = porClave.get(k);
    if (excepcion) resultado.exceptuados.push({ ...aviso, motivo: excepcion.motivo });
    else if (BLOQUEAN.includes(aviso.severidad)) resultado.bloqueantes.push(aviso);
    else resultado.menores.push(aviso);
  }

  for (const excepcion of excepciones) {
    if (!avisos.has(clave(excepcion.paquete, excepcion.aviso))) {
      resultado.sobrantes.push(excepcion);
      continue;
    }
    const arreglo = arregloDisponible(excepcion.paquete, vulnerabilities[excepcion.paquete]);
    if (arreglo) resultado.conArreglo.push({ excepcion, arreglo });
  }

  resultado.aprobada =
    resultado.bloqueantes.length === 0 &&
    resultado.conArreglo.length === 0 &&
    resultado.sobrantes.length === 0;
  return resultado;
}

const NOMBRE: Record<Severidad, string> = {
  info: 'info',
  low: 'bajo',
  moderate: 'moderado',
  high: 'alto',
  critical: 'crítico',
};

export function informe(resultado: Resultado): string[] {
  const lineas: string[] = [];
  const linea = (a: Aviso) =>
    `  ${NOMBRE[a.severidad].padEnd(8)} ${a.paquete.padEnd(16)} ${a.aviso}  ${a.titulo}`;

  if (resultado.bloqueantes.length > 0) {
    lineas.push('Avisos altos o críticos sin excepción (corre `npm audit` para ver cómo llegan):');
    for (const a of resultado.bloqueantes) lineas.push(linea(a), `           ${a.url}`);
    lineas.push('');
  }
  if (resultado.conArreglo.length > 0) {
    lineas.push('Excepciones que ya tienen arreglo: aplícalo y borra la excepción del script.');
    for (const { excepcion, arreglo } of resultado.conArreglo) {
      lineas.push(`  ${excepcion.paquete} ${excepcion.aviso}: ${arreglo}`);
    }
    lineas.push('');
  }
  if (resultado.sobrantes.length > 0) {
    lineas.push('Excepciones que ya no hacen falta (el aviso no aparece): bórralas del script.');
    for (const e of resultado.sobrantes) lineas.push(`  ${e.paquete} ${e.aviso}`);
    lineas.push('');
  }
  if (resultado.exceptuados.length > 0) {
    lineas.push('Exceptuados (sin arreglo publicado, y no nos alcanzan):');
    for (const a of resultado.exceptuados) lineas.push(linea(a), `           ${a.motivo}`);
    lineas.push('');
  }
  if (resultado.menores.length > 0) {
    lineas.push('Bajo el umbral (no bloquean):');
    for (const a of resultado.menores) lineas.push(linea(a));
    lineas.push('');
  }
  lineas.push(resultado.aprobada ? 'Auditoría aprobada.' : 'Auditoría rechazada.');
  return lineas;
}

function correrNpmAudit(): unknown {
  // `npm audit` sale con código 1 cuando encuentra algo, así que el código no
  // dice nada: lo que vale es el JSON. Si no viene JSON, `JSON.parse` revienta y
  // el paso sale rojo, que es lo correcto.
  const salida = spawnSync('npm', ['audit', '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (salida.error) throw salida.error;
  return JSON.parse(salida.stdout) as unknown;
}

// `exitCode` y no `process.exit()`: en un pipe, `exit` puede cortar el informe
// a la mitad, y el informe es justamente lo que hay que leer cuando sale rojo.
function main(): void {
  let resultado: Resultado;
  try {
    resultado = evaluarAuditoria(correrNpmAudit(), EXCEPCIONES);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
    return;
  }
  console.log(informe(resultado).join('\n'));
  if (!resultado.aprobada) process.exitCode = 1;
}

if (require.main === module) main();
