// Auditoría: una línea JSON por evento, en archivo y en stdout (lo recogen Docker, Dokploy, Railway).
// Datos personales enmascarados ANTES de escribir: RUT, correos, teléfonos y números de tarjeta.
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const ARCHIVO = process.env.AUDITORIA_ARCHIVO ?? 'registros/auditoria.jsonl';
mkdirSync(dirname(ARCHIVO), { recursive: true });

export function enmascarar(texto: string): string {
  return texto
    .replace(/\b\d{13,19}\b/g, (m) => `****${m.slice(-4)}`)                                   // tarjetas
    .replace(/\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/g, (m) => `**.***.${m.slice(-5)}`)            // RUT
    .replace(/[\w.+-]+@([\w-]+\.)+[\w-]+/g, (m) => `${m[0]}***@${m.split('@')[1]}`)            // correos
    .replace(/(\+?56\s?)?9\s?\d{4}\s?\d{4}\b/g, (m) => `${m.slice(0, -4).replace(/\d/g, '*')}${m.slice(-4)}`); // celulares
}

export type Evento = {
  tipo: 'herramienta' | 'aprobacion_pedida' | 'aprobacion_dada' | 'agente' | 'error';
  sessionId?: string;
  [k: string]: unknown;
};

export function auditar(e: Evento): void {
  const linea = enmascarar(JSON.stringify({ t: new Date().toISOString(), version: process.env.VERSION_AGENTE ?? 'dev', ...e }));
  appendFileSync(ARCHIVO, linea + '\n');
  if (process.env.AUDITORIA_STDOUT !== '0') console.log(linea);
}
