// Respuestas grabadas (D-004): con USE_MOCKS=1 las lecturas salen de archivos en vez de la red.
// Grabar una respuesta real nueva: GRABAR_FIXTURES=1 USE_MOCKS=0 y llamar la herramienta una vez.
//   FIXTURES_DIR por defecto es fixtures/ de esta carpeta; en el monolito, demo/fixtures/<modulo>.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = process.env.FIXTURES_DIR ?? fileURLToPath(new URL('../fixtures', import.meta.url));

export async function grabadoOReal<T>(ruta: string, mock: boolean, real: () => Promise<T>): Promise<T> {
  const archivo = join(DIR, `${ruta}.json`);
  if (mock) {
    if (!existsSync(archivo)) throw new Error(`no hay respuesta grabada en ${archivo}: grábala con GRABAR_FIXTURES=1 USE_MOCKS=0`);
    return JSON.parse(readFileSync(archivo, 'utf8')) as T;
  }
  const r = await real();
  if (process.env.GRABAR_FIXTURES === '1') {
    mkdirSync(dirname(archivo), { recursive: true });
    writeFileSync(archivo, JSON.stringify(r, null, 2));
  }
  return r;
}
