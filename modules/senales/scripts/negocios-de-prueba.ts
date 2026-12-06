// Deja en un archivo (o en la salida) lo que la semilla de HiGestio necesita para cargar los negocios de prueba,
// venta a venta: higestio-backend/scripts/semillar-negocios-de-prueba.js. Todo es ficticio.
// Correr: npm run negocios-de-prueba -- <archivo.json>
import { writeFileSync } from 'node:fs';
import { NEGOCIOS_DE_PRUEBA, paraHiGestio } from '../src/negocios-de-prueba.ts';

const destino = process.argv[2];
const texto = JSON.stringify(paraHiGestio(), null, 2) + '\n';
if (destino) {
  writeFileSync(destino, texto);
  for (const n of NEGOCIOS_DE_PRUEBA) {
    const h = n.meses.filter((m) => m.enHiGestio);
    console.log(`${n.subdominio}: RUT ${n.rut}, representante ${n.representante.rut}, ${h.length} meses en HiGestio desde ${n.usaHiGestioDesde}`);
  }
  console.log(`Listo: ${destino}`);
} else {
  process.stdout.write(texto);
}
