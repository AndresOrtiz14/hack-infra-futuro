// Graba respuestas reales para USE_MOCKS=1 (D-004: el wifi de 500 personas puede caerse en el demo).
//   npm run fixtures       graba las herramientas de lectura que no piden parámetros
// Para las demás: levantar el servidor con GRABAR_FIXTURES=1 USE_MOCKS=0 y llamarlas una vez por /tools/:nombre.
process.env.GRABAR_FIXTURES = '1';
process.env.AUDITORIA_STDOUT = '0';
process.env.AUDITORIA_ARCHIVO ??= 'registros/fixtures.jsonl';

const { HERRAMIENTAS } = await import('../src/herramientas/index.ts');
const { ejecutar } = await import('../src/politicas.ts');

let fallas = 0;
for (const h of HERRAMIENTAS.filter((h) => h.riesgo === 'lectura' && h.inputSchema.safeParse({}).success)) {
  const r = await ejecutar(h, {}, { sessionId: 'grabar-fixtures', origen: 'humano', mock: false });
  console.log(`${r.ok ? '✔' : '✘'} ${h.nombre} · ${r.ms} ms · ${r.texto.slice(0, 100)}`);
  if (!r.ok) fallas++;
}
process.exit(fallas ? 1 : 0);
