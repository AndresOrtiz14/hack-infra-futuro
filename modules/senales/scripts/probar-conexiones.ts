// Prueba cada API de verdad con las credenciales del .env y dice si anda. No muestra datos ni secretos.
//   npm run conexiones                 → todas
//   npm run conexiones -- fapro croma  → solo esas
//   npm run conexiones -- higestio     → las ventas de HIGESTIO_SUBDOMINIO_PRUEBA y su cruce con el SII (en %, sin montos)
//   npm run conexiones -- fapro --grabar  → además guarda lo que responde Fapro (para FAPRO_RUT_PRUEBA o la primera
//                                          empresa conectada). Con datos reales, usa GRABADOS_DIR fuera del repo:
//                                          nada real va a la demo ni a demo/fixtures.
import { fapro, payku, fintoc, croma, elevenlabs, higestio } from '../src/index.ts';
import type { Resultado } from '../src/index.ts';

const args = process.argv.slice(2);
const grabar = args.includes('--grabar');
const pedidas = args.filter((a) => !a.startsWith('--'));
const todas = ['fapro', 'payku', 'fintoc', 'croma', 'elevenlabs', 'higestio'];
const fuentes = pedidas.length ? pedidas : todas;
for (const f of fuentes) process.env[`MODO_${f.toUpperCase()}`] = 'real';

function contar(nombre: string, r: Resultado<unknown>, detalle = '') {
  if (r.ok && !r.respaldo) console.log(`✓ ${nombre} anda (${r.ms} ms)${detalle ? ` · ${detalle}` : ''}`);
  else console.log(`✗ ${nombre}: ${r.respaldo ?? r.error}`);
  return r.ok && !r.respaldo;
}

const hoy = new Date().toISOString().slice(0, 10);
const haceUnaSemana = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);

if (fuentes.includes('fapro')) {
  const cuenta = await fapro.probarCuenta();
  if (contar('Fapro, la cuenta', cuenta, cuenta.data ? `el token dura hasta ${cuenta.data.venceEn}` : '')) {
    let rut = process.env.FAPRO_RUT_PRUEBA;
    if (!rut) {
      const empresas = await fapro.listarEmpresas();
      contar('Fapro, empresas conectadas', empresas, empresas.data ? `${empresas.data.length} en la cuenta` : '');
      rut = empresas.data?.[0]?.identifier;
      if (rut) console.log('  Pruebo con la primera empresa conectada (para elegir otra, pon FAPRO_RUT_PRUEBA en el .env).');
    }
    if (!rut) console.log('  No hay empresas conectadas en la cuenta: conecta una en Fapro o pon FAPRO_RUT_PRUEBA en el .env.');
    else {
      if (grabar) process.env.GRABAR = '1';
      const e = await fapro.estado(rut);
      contar('Fapro, estado de la empresa', e, e.data ? `conectada: ${e.data.conectada}` : '');
      const s = await fapro.socios(rut);
      contar('Fapro, socios', s, s.data ? `${s.data.length} socios` : '');
      const v = await fapro.ventasPorMes(rut);
      contar('Fapro, ventas por mes', v, v.data ? `${v.data.length} filas` : '');
      if (grabar) {
        const ultimo = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1)).toISOString().slice(0, 7).replace('-', '');
        const resto: [string, () => Promise<Resultado<unknown>>][] = [
          ['representantes', () => fapro.representantes(rut!)],
          ['deuda con Tesorería', () => fapro.deudaTgr(rut!)],
          ['categoría', () => fapro.categoria(rut!)],
          [`boletas de ${ultimo}`, () => fapro.boletasMes(rut!, ultimo)],
          ['carpeta tributaria (tarda unos 20 s)', () => fapro.carpetaTributaria(rut!)],
        ];
        for (const [n, hacer] of resto) contar(`Fapro, ${n}`, await hacer());
        console.log(`  Lo que respondió quedó en ${process.env.GRABADOS_DIR ?? 'grabados'}/fapro/.`);
      }
    }
  }
}
if (fuentes.includes('payku')) {
  const r = await payku.listarCobros('sandbox', haceUnaSemana, hoy);
  contar('Payku sandbox', r, r.data ? `${r.data.length} cobros en la última semana` : '');
}
if (fuentes.includes('fintoc')) {
  const r = await fintoc.crearIntentoDeConexion();
  contar('Fintoc (modo de prueba)', r, r.data?.widgetToken ? 'entregó el token del widget' : '');
  if (r.ok && !r.respaldo && !process.env.FINTOC_SECRET_KEY?.startsWith('sk_test_')) console.log('  Ojo: la llave secreta no es de prueba (sk_test_). Para la demo usa la de prueba.');
}
if (fuentes.includes('croma')) {
  const r = await croma.buscarSanciones('Banco Ficticio de Prueba');
  contar('Croma, sanciones CMF', r, r.data ? `${r.data.total} resultados · quedan ${r.data.creditosRestantes ?? '?'} créditos` : '');
}
if (fuentes.includes('elevenlabs')) {
  const r = await elevenlabs.tokenDeConversacion();
  contar('ElevenLabs, token de conversación', r, r.data?.token ? 'entregó un token' : '');
}
if (fuentes.includes('higestio')) {
  const sub = process.env.HIGESTIO_SUBDOMINIO_PRUEBA;
  if (!sub) console.log('✗ HiGestio: falta HIGESTIO_SUBDOMINIO_PRUEBA (un negocio cuyo dueño dio permiso)');
  else {
    const r = await higestio.ventasDelNegocio(sub);
    const d = r.data;
    const conVentas = d ? d.meses.filter((m) => m.ventas > 0).length : 0;
    if (contar('HiGestio, ventas por mes', r, d ? `${d.meses.length} meses (${d.desde} a ${d.hasta}), ${conVentas} con ventas, medios: ${Object.keys(d.promedio.porMedio).join(', ') || 'ninguno'}` : '') && d) {
      if (!d.negocio.rut) console.log('  El negocio no tiene RUT en sus datos de HiGestio: no se puede cruzar con el SII.');
      else {
        // El cruce lee el SII de verdad: sin la cuenta de Fapro no tiene sentido compararlo con lo grabado.
        process.env.MODO_FAPRO = 'real';
        const v = await fapro.ventasPorMes(d.negocio.rut);
        if (contar('Cruce con el SII (Fapro)', v) && v.data) {
          const cruce = higestio.cruzarConSii(d, fapro.ventasSii(v.data, d.hasta, d.meses.length));
          for (const c of cruce) {
            const parte = c.sii ? `${Math.round((c.erp / c.sii) * 100)} % de lo declarado` : c.erp ? 'sin nada declarado ese mes' : 'sin ventas en ninguno';
            console.log(`  ${c.mes}: HiGestio registra ${parte}`);
          }
        }
      }
    }
  }
}
