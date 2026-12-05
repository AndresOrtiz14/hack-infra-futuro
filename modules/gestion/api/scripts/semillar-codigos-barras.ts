/**
 * SEMILLAR EL DICCIONARIO DE CÓDIGOS DE BARRAS CON LOS VOLCADOS ABIERTOS.
 *
 * Uso:
 *   npm run semillar:codigos -- <archivo.jsonl> [<otro.jsonl> ...]
 *
 * Cada línea del archivo es {"ean","nombre","marca","base"} (lo que sale de
 * filtrar los volcados CSV de la familia Open Food Facts a lo chileno: código
 * con prefijo 780 o país Chile). Se inserta con `ON CONFLICT DO NOTHING`:
 * NUNCA pisa lo que ya está, porque lo que ya está puede ser lo que cargó un
 * cliente ("comunidad"), y eso vale más que cualquier volcado. Correrlo dos
 * veces no cambia nada. Contra qué base corre lo dice `DATABASE_URL`.
 *
 * Por qué existe: la consulta en vivo a Open Food Facts es un respaldo con
 * timeout corto; si la base externa está lenta el cajero se queda sin nombre.
 * Con el volcado cargado, todo lo que esas bases saben de Chile responde local
 * y al instante, y la comunidad crece encima.
 */
import 'reflect-metadata';
import * as fs from 'node:fs';
import * as readline from 'node:readline';
import { AppDataSource } from '../src/shared/infrastructure/nest/typeorm-datasource';
import { esEanValido } from '../src/modules/generico/codigos-barras/domain/ean';

interface Fila {
  ean: string;
  nombre: string;
  marca: string | null;
  base?: string;
}

const LOTE = 500;

async function main(): Promise<void> {
  const archivos = process.argv.slice(2);
  if (archivos.length === 0) {
    console.error('Uso: npm run semillar:codigos -- <archivo.jsonl> [...]');
    process.exit(1);
  }
  await AppDataSource.initialize();
  try {
    let leidas = 0;
    let validas = 0;
    let insertadas = 0;
    const vistos = new Set<string>();
    let lote: Fila[] = [];
    const vaciar = async () => {
      if (lote.length === 0) return;
      // Un solo INSERT por lote, sin pisar: la clave primaria es el ean.
      const valores: unknown[] = [];
      const filas = lote
        .map((f, i) => {
          valores.push(f.ean, f.nombre, f.marca, 'off');
          const b = i * 4;
          return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, 0, now())`;
        })
        .join(',');
      const r: unknown[] = await AppDataSource.query(
        `INSERT INTO codigos_barras (ean, nombre, marca, fuente, veces_usado, actualizado_en)
         VALUES ${filas}
         ON CONFLICT (ean) DO NOTHING
         RETURNING ean`,
        valores,
      );
      insertadas += r.length;
      lote = [];
    };
    for (const archivo of archivos) {
      const rl = readline.createInterface({ input: fs.createReadStream(archivo), crlfDelay: Infinity });
      for await (const linea of rl) {
        if (!linea.trim()) continue;
        leidas++;
        let f: Fila;
        try {
          f = JSON.parse(linea) as Fila;
        } catch {
          continue;
        }
        const ean = String(f.ean ?? '').trim();
        const nombre = String(f.nombre ?? '').trim();
        if (!nombre || !esEanValido(ean) || vistos.has(ean)) continue;
        vistos.add(ean);
        validas++;
        lote.push({ ean, nombre: nombre.slice(0, 200), marca: f.marca ? String(f.marca).slice(0, 120) : null });
        if (lote.length >= LOTE) await vaciar();
      }
      await vaciar();
      console.log(`${archivo}: listo`);
    }
    const [{ total }] = (await AppDataSource.query(`SELECT count(*)::int AS total FROM codigos_barras`)) as [{ total: number }];
    console.log(`Leídas ${leidas} · válidas ${validas} · insertadas ${insertadas} (las demás ya estaban) · total en la base: ${total}`);
  } finally {
    await AppDataSource.destroy();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
