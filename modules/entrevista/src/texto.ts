// Cifras y nombres como se dicen en voz alta. Las herramientas devuelven las cifras ya escritas así,
// para que el agente las copie tal cual y no tenga que hacer cuentas (no inventa datos).

const cl = (n: number, decimales = 0) => n.toLocaleString('es-CL', { minimumFractionDigits: 0, maximumFractionDigits: decimales });

/** 7_894_833 → "7,9 millones de pesos"; 850_000 → "850 mil pesos". Sin signo $: la voz lo puede leer como dólares. */
export function plata(clp: number): string {
  const abs = Math.abs(clp);
  if (abs >= 1_000_000) {
    const m = Math.round(clp / 100_000) / 10;
    return m === 1 ? 'un millón de pesos' : `${cl(m, 1)} millones de pesos`;
  }
  if (abs >= 1_000) return `${cl(Math.round(clp / 1_000))} mil pesos`;
  return `${cl(clp)} pesos`;
}

/** Igual que `plata`, pero sin "de pesos" (para listas cortas: "SII 7,9 millones, Payku 5,5 millones"). */
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "2026-08" → "agosto". */
export function mesNombre(aaaamm: string): string {
  return MESES[Number(aaaamm.slice(5, 7)) - 1] ?? aaaamm;
}

export function millones(clp: number): string {
  return plata(clp).replace(/ de pesos$/, '').replace(/ pesos$/, '');
}

export function numero(n: number): string {
  return cl(n);
}

/** `INVERSIONES DEL SUR LTDA.` → `Inversiones Del Sur Ltda.` */
export function nombrePropio(texto: string): string {
  return texto
    .toLowerCase()
    .split(/(\s+)/)
    .map((p) => (p === 'spa' ? 'SpA' : p.charAt(0).toUpperCase() + p.slice(1)))
    .join('');
}

/** Saca el paréntesis final de un texto de fuente (`… (dato ficticio de la demo)`) para leerlo en voz alta. */
export function sinParentesisFinal(texto: string): string {
  return texto.replace(/\s*\([^)]*\)\s*$/, '');
}

/** Para el trace: corta textos largos y tapa RUT por si alguien los dicta. */
export function resumir(texto: string, max = 160): string {
  const tapado = texto.replace(/\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/g, '<rut>');
  return tapado.length > max ? `${tapado.slice(0, max - 1)}…` : tapado;
}
