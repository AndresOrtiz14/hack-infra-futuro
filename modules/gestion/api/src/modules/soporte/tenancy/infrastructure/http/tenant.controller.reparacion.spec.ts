import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { MODULO_LIBRE_KEY } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { TenantController } from './tenant.controller';

/**
 * `POST /tenants/:id/reparacion` no declaraba módulo, y el `ModuloGuard` niega
 * toda ruta que no declara nada: respondía 403 a todos (13-11-2026).
 */
describe('Reparar el negocio se puede llamar', () => {
  it('dice que no va por módulo y sigue siendo del administrador', () => {
    const handler = Object.getOwnPropertyDescriptor(TenantController.prototype, 'repararNegocio')?.value as object;
    expect(Reflect.getMetadata(MODULO_LIBRE_KEY, handler)).toBe(true);
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual([AdminGuard]);
  });
});
