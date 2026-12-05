import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import {
  MODULO_LIBRE_KEY,
  MODULOS_REQUERIDOS_KEY,
} from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { OutboxProcesosController } from './outbox-procesos.controller';

/**
 * LA BANDEJA DE DETENIDOS TIENE QUE PODER ABRIRSE (13-11-2026).
 *
 * El `ModuloGuard` niega toda ruta que no declara módulo ni dice que es libre.
 * Este controlador no declaraba nada, así que respondía 403 a todos, también al
 * dueño: en producción había nueve eventos detenidos que nadie podía ver.
 */
describe('OutboxProcesosController, quién entra', () => {
  it('dice que no va por módulo, para que el ModuloGuard no la cierre', () => {
    expect(Reflect.getMetadata(MODULO_LIBRE_KEY, OutboxProcesosController)).toBe(true);
    expect(Reflect.getMetadata(MODULOS_REQUERIDOS_KEY, OutboxProcesosController)).toBeUndefined();
  });

  it('sigue siendo solo del administrador', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, OutboxProcesosController)).toEqual([AdminGuard]);
  });
});
