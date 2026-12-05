import { Injectable } from '@nestjs/common';
import {
  PRECIOS_ADICIONALES,
  finDelMesGratis,
  montoMensualDeAdicionales,
  precioAnualDe,
  precioDe,
} from '@modules/tenancy/application/plan/precios-por-plan';
import { CantidadesDeAdicionales } from '../../application/ports/adicionales-del-negocio.port';
import { LineaDeAdicional } from '../../application/ports/pasarela-de-cobro.port';
import { TarifasPort } from '../../application/ports/tarifas.port';
import { Periodicidad, PlanContratado } from '../../domain/value-objects/plan-contratado';

/**
 * Cumple `TarifasPort` con `precios-por-plan.ts` de tenancy, la única fuente
 * de la que sale un cobro (O2-RF7). Si allá sube un precio, el próximo plan que
 * se cree en Flow ya lleva el monto nuevo.
 */
@Injectable()
export class TenancyTarifasAdapter extends TarifasPort {
  monto(plan: PlanContratado, periodicidad: Periodicidad): number {
    return periodicidad === 'anual' ? precioAnualDe(plan) : precioDe(plan);
  }

  finDelMesGratis(pruebaHasta: Date | null, ahora: Date): Date {
    return finDelMesGratis(pruebaHasta, ahora);
  }

  mensualDeAdicionales(cantidades: CantidadesDeAdicionales): number {
    return montoMensualDeAdicionales(cantidades);
  }

  lineasDeAdicionales(cantidades: CantidadesDeAdicionales): LineaDeAdicional[] {
    return [
      { tipo: 'sucursal', precio: PRECIOS_ADICIONALES.sucursal, cantidad: cantidades.sucursales },
      { tipo: 'usuario', precio: PRECIOS_ADICIONALES.usuario, cantidad: cantidades.usuarios },
      { tipo: 'pack', precio: PRECIOS_ADICIONALES.packDeUsuarios, cantidad: cantidades.packs },
    ];
  }
}
