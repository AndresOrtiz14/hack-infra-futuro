// Pruebas del dataset del Banco Simulado: sin red, todo inventado.
// Correr: npm run probar
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BANCO_SIMULADO, CLIENTES_BANCO, MES_INICIAL_CARGADO, PRIMER_MES, ULTIMO_MES, mesesDe, parteEfectivoSii } from '../src/banco-simulado.ts';
import { NEGOCIOS_DE_PRUEBA, dv } from '../src/negocios-de-prueba.ts';

const RUBROS = ['Almacén o minimarket', 'Panadería o pastelería', 'Restaurante o cafetería', 'Comercio', 'Servicios', 'Otro'];
const suma = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('banco simulado: datos', () => {
  test('es un banco ficticio con 8 clientes y los 3 negocios de prueba primero', () => {
    assert.equal(BANCO_SIMULADO.nombre, 'Banco Simulado');
    assert.equal(CLIENTES_BANCO.length, 8);
    assert.deepEqual(CLIENTES_BANCO.map((c) => c.id), ['CL-01', 'CL-02', 'CL-03', 'CL-04', 'CL-05', 'CL-06', 'CL-07', 'CL-08']);
    NEGOCIOS_DE_PRUEBA.forEach((n, i) => assert.equal(CLIENTES_BANCO[i].rut, n.rut));
    assert.equal(PRIMER_MES, '2024-12');
    assert.equal(ULTIMO_MES, '2026-11');
    assert.equal(MES_INICIAL_CARGADO, '2026-10');
  });

  test('es determinista: dos veces da lo mismo', async () => {
    const otra = await import(`../src/banco-simulado.ts?otra=${Date.now()}`);
    for (const c of CLIENTES_BANCO) assert.deepEqual(otra.mesesDe(c.id), mesesDe(c.id), c.id);
    assert.deepEqual(otra.CLIENTES_BANCO, CLIENTES_BANCO);
  });

  test('RUT con dígito verificador válido, rubros del onboarding y regiones de Chile', () => {
    for (const c of CLIENTES_BANCO) {
      const [cuerpo, d] = c.rut.split('-');
      assert.equal(dv(Number(cuerpo)), d, c.rut);
      assert.ok(RUBROS.includes(c.rubro), c.rubro);
      assert.ok(['Biobío', 'Metropolitana', 'Ñuble', 'Valparaíso'].includes(c.region), c.region);
      assert.ok(c.perfil.length > 3);
    }
    assert.equal(new Set(CLIENTES_BANCO.map((c) => c.rut)).size, 8);
  });

  test('24 meses por cliente (2024-12 a 2026-11); el cliente nuevo CL-08 parte en 2026-06 y tiene 6', () => {
    for (const c of CLIENTES_BANCO) {
      const m = mesesDe(c.id);
      if (c.id === 'CL-08') {
        assert.equal(m.length, 6);
        assert.equal(m[0].mes, '2026-06');
        assert.equal(c.clienteDesde, '2026-06');
      } else {
        assert.equal(m.length, 24, c.id);
        assert.equal(m[0].mes, PRIMER_MES);
      }
      assert.equal(m[m.length - 1].mes, ULTIMO_MES);
    }
    assert.deepEqual(mesesDe('no-existe'), []);
  });

  test('las categorías suman lo mismo que los movimientos y neto = ingresos − egresos', () => {
    for (const c of CLIENTES_BANCO) {
      for (const m of mesesDe(c.id)) {
        assert.ok(m.movimientos.length >= 15 && m.movimientos.length <= 40, `${c.id} ${m.mes}: ${m.movimientos.length} movimientos`);
        const ing = suma(m.movimientos.filter((x) => x.monto > 0).map((x) => x.monto));
        const eg = suma(m.movimientos.filter((x) => x.monto < 0).map((x) => -x.monto));
        assert.equal(m.ingresos, ing, `${c.id} ${m.mes}`);
        assert.equal(m.egresos, eg, `${c.id} ${m.mes}`);
        assert.equal(m.neto, m.ingresos - m.egresos);
        assert.equal(suma(Object.values(m.porCategoria.ingresos)), m.ingresos);
        assert.equal(suma(Object.values(m.porCategoria.egresos)), m.egresos);
        for (const [cat, monto] of Object.entries(m.porCategoria.ingresos)) {
          assert.equal(suma(m.movimientos.filter((x) => x.monto > 0 && x.categoria === cat).map((x) => x.monto)), monto);
        }
        for (const [cat, monto] of Object.entries(m.porCategoria.egresos)) {
          assert.equal(suma(m.movimientos.filter((x) => x.monto < 0 && x.categoria === cat).map((x) => -x.monto)), monto);
        }
        assert.equal(m.efectivoDepositado, m.porCategoria.ingresos['Depósitos en efectivo'] ?? 0);
        for (const x of m.movimientos) {
          assert.ok(Number.isInteger(x.monto) && x.monto !== 0);
          assert.match(x.fecha, /^\d{4}-\d{2}-\d{2}$/);
          assert.equal(x.fecha.slice(0, 7), m.mes);
        }
      }
    }
  });

  test('los números del banco calzan con lo declarado al SII, salvo el cliente con ruido (CL-06)', () => {
    for (const c of CLIENTES_BANCO) {
      const m = mesesDe(c.id);
      const razon = suma(m.map((x) => x.ingresos)) / suma(m.map((x) => x.declaradoSii));
      if (c.id === 'CL-06') assert.ok(razon < 0.75, `${c.id}: ${razon}`);
      else assert.ok(razon > 0.85 && razon < 1.05, `${c.id}: ${razon}`);
    }
    // Los 3 negocios de prueba usan las mismas ventas que el SII simulado.
    NEGOCIOS_DE_PRUEBA.forEach((n, i) => {
      assert.deepEqual(mesesDe(`CL-0${i + 1}`).map((x) => x.declaradoSii), n.meses.map((x) => x.sii.bruto));
    });
  });

  test('CL-06 deposita en efectivo mucho menos de lo que declara al SII', () => {
    const m = mesesDe('CL-06').slice(-12);
    const esperado = suma(m.map((x) => x.declaradoSii)) * parteEfectivoSii('CL-06');
    assert.ok(suma(m.map((x) => x.efectivoDepositado)) < esperado * 0.5);
    // Otro cliente sano deposita casi todo.
    const s = mesesDe('CL-01').slice(-12);
    assert.ok(suma(s.map((x) => x.efectivoDepositado)) > suma(s.map((x) => x.declaradoSii)) * parteEfectivoSii('CL-01') * 0.8);
  });

  test('los perfiles se ven en los números', () => {
    const ing = (id: string, mes: string) => mesesDe(id).find((x) => x.mes === mes)!.ingresos;
    assert.ok(ing('CL-04', '2026-10') <= ing('CL-04', '2025-10') * 0.8, 'CL-04 cae');
    assert.ok(ing('CL-03', '2026-10') > ing('CL-03', '2025-10'), 'CL-03 crece');
    assert.ok(ing('CL-07', '2025-12') > ing('CL-07', '2025-10') * 1.7, 'CL-07 sube en diciembre');
    const m5 = mesesDe('CL-05');
    for (const mes of ['2026-09', '2026-10']) assert.ok(m5.find((x) => x.mes === mes)!.neto < 0, mes);
    assert.ok(mesesDe('CL-02').every((x) => (x.porCategoria.egresos['Cuota de crédito'] ?? 0) > 500_000));
    assert.equal(mesesDe('CL-01')[0].porCategoria.egresos['Cuota de crédito'], undefined);
    assert.equal(mesesDe('CL-06').every((x) => x.ventasSistema === null), true);
  });
});
