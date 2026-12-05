import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * LO QUE LEE EL COMERCIANTE VA EN ESPAÑOL CHILENO: tuteo y "garzón".
 *
 * Los mensajes del servidor llegan tal cual a la pantalla ("volvé a abrirla",
 * "la llama el mozo"), y el cliente es un almacén en Chile. Esto recorre los
 * textos entre comillas del código, simples o invertidas (no los comentarios), buscando las formas
 * del voseo rioplatense y la palabra "mozo" (sin contar nombres de columna
 * como `mozo_id`). Los bordes de palabra van con `\p{L}` y no con `\b`, que no
 * toma la "í" como letra y encontraba "pedí" adentro de "pedírselo".
 */
const VOSEO =
  /(?<!\p{L})(tenés|podés|querés|sabés|probá|intentá|revisá|fijate|decilo|tocalo|marcalo|volvé|mirá|avisá|corregí|elegí|cargá|poné|usá|escribí|pedí|esperá|hacé|andá|acordate|asegurate|sumá|sacale|sacala|cobrale)(?!\p{L})/iu;
const MOZO = /(?<![\p{L}_])mozos?(?![\p{L}_])/iu;

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) return archivos(ruta);
    return ruta.endsWith('.ts') && !ruta.endsWith('.spec.ts') ? [ruta] : [];
  });
}

/** Los textos entre comillas simples o invertidas de las líneas que no son comentario. */
function textosDe(fuente: string): string[] {
  return fuente
    .split('\n')
    .filter((linea) => !/^\s*(\/\/|\*|\/\*)/.test(linea))
    .flatMap((linea) => linea.match(/'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g) ?? []);
}

describe('los mensajes que ve el comerciante', () => {
  const raiz = join(__dirname, '..');
  const conProblemas = archivos(raiz).flatMap((ruta) =>
    textosDe(readFileSync(ruta, 'utf8'))
      .filter((texto) => VOSEO.test(texto) || MOZO.test(texto))
      .map((texto) => `${relative(raiz, ruta)}: ${texto}`),
  );

  it('van con tuteo chileno y dicen garzón, no mozo', () => {
    expect(conProblemas).toEqual([]);
  });
});
