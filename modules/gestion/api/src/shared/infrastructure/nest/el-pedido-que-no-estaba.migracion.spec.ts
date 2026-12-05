import type { QueryRunner } from 'typeorm';
import { ElPedidoQueNoEstabaSeReparteOtroDia1788135000000 as Migracion } from './migrations/1788135000000-ElPedidoQueNoEstabaSeReparteOtroDia';

/**
 * LA MIGRACIÓN DEL ÍNDICE DE LAS PARADAS (revisión del 28-11). Subir no choca
 * con lo que hay; bajar se detiene, sin borrar nada, si un pedido ya se
 * repartió en dos rutas.
 */
describe('ElPedidoQueNoEstabaSeReparteOtroDia · la migración', () => {
  function corredor(repetidos: number) {
    const consultas: string[] = [];
    const runner = {
      query: jest.fn((sql: string) => {
        consultas.push(sql.replace(/\s+/g, ' ').trim());
        return Promise.resolve(sql.includes('HAVING count(*) > 1') ? [{ pedidos: repetidos }] : []);
      }),
    } as unknown as QueryRunner;
    return { runner, consultas };
  }

  it('al subir crea el índice nuevo antes de botar el viejo', async () => {
    const { runner, consultas } = corredor(0);
    await new Migracion().up(runner);
    expect(consultas[0]).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS "UQ_despacho_paradas_pedido_en_curso"/);
    expect(consultas[0]).toMatch(/WHERE "estado" IN \('por_entregar', 'entregada'\)/);
    expect(consultas[1]).toBe('DROP INDEX IF EXISTS "UQ_despacho_paradas_pedido"');
  });

  it('al bajar sin pedidos repetidos, vuelve el índice de antes', async () => {
    const { runner, consultas } = corredor(0);
    await new Migracion().down(runner);
    expect(consultas.some((c) => /CREATE UNIQUE INDEX IF NOT EXISTS "UQ_despacho_paradas_pedido" ON/.test(c))).toBe(true);
    expect(consultas.at(-1)).toBe('DROP INDEX IF EXISTS "UQ_despacho_paradas_pedido_en_curso"');
  });

  it('al bajar con un pedido repartido en dos rutas, se detiene y no borra nada', async () => {
    const { runner, consultas } = corredor(2);
    await expect(new Migracion().down(runner)).rejects.toThrow('2 pedido(s) ya se repartieron en más de una ruta');
    expect(consultas.some((c) => /^(DELETE|DROP|CREATE)/.test(c))).toBe(false);
  });
});
