import { crearApp } from './app.js';
import { configurarEntrega } from './avisos.js';
import { migrar } from './migrar.js';
import { iniciarProcesos } from './procesos.js';
import { crearSesion } from './seguridad.js';
import { entregarEnWallets } from './wallet/entrega.js';

crearSesion('comprobar-secreto'); // falla al partir si falta SESSION_SECRET
await migrar();
configurarEntrega(entregarEnWallets);
// En una sola copia del servicio basta; si hay varias, las tareas igual no se repiten.
if (process.env.PROCESOS !== 'apagados') iniciarProcesos();
const puerto = Number(process.env.PORT ?? 4600);
crearApp().listen(puerto, () => console.log(`Fidelización en http://localhost:${puerto}`));
