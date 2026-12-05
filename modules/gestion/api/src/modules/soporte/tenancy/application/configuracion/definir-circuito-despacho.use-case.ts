import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import {
  type CircuitoDespacho,
  type FormatoBalanza,
  type PrefijoBalanza,
} from '../../domain/entities/configuracion-tenant.entity';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { ConfiguracionTenantNoEncontradaException } from '../../tenancy.exceptions';

/**
 * Cómo trabaja este negocio: entrega y factura en el mismo acto, o carga el
 * camión con guías y factura después.
 *
 * Son dos formas reales de la distribuidora y ninguna es la correcta. Ver el
 * comentario de `circuitoDespacho` en la entidad para el detalle de cada una.
 */
export class DefinirCircuitoDespachoUseCase {
  constructor(private readonly configuraciones: ConfiguracionTenantRepository) {}

  async execute(input: { tenantId: string; circuito: CircuitoDespacho }): Promise<void> {
    const configuracion = await this.configuraciones.buscarPorTenantId(
      UniqueEntityId.desde(input.tenantId),
    );
    if (configuracion === null) {
      throw new ConfiguracionTenantNoEncontradaException(input.tenantId);
    }
    configuracion.definirCircuitoDespacho(input.circuito);
    await this.configuraciones.guardar(configuracion);
  }
}

/**
 * Qué trae adentro la etiqueta de la balanza de ESTE negocio, y con cuántos
 * dígitos fijos empieza.
 *
 * `null` la apaga: las etiquetas vuelven a leerse como códigos comunes, que es
 * lo correcto para el que no pesa nada.
 */
export class DefinirFormatoBalanzaUseCase {
  constructor(private readonly configuraciones: ConfiguracionTenantRepository) {}

  async execute(input: {
    tenantId: string;
    formato: FormatoBalanza;
    prefijo?: PrefijoBalanza;
  }): Promise<void> {
    const configuracion = await this.configuraciones.buscarPorTenantId(
      UniqueEntityId.desde(input.tenantId),
    );
    if (configuracion === null) {
      throw new ConfiguracionTenantNoEncontradaException(input.tenantId);
    }
    configuracion.definirFormatoBalanza(input.formato, input.prefijo);
    await this.configuraciones.guardar(configuracion);
  }
}

/**
 * SI CADA COMPRA RECALCULA SOLA EL COSTO DEL PRODUCTO.
 *
 * Encendido, ingresar una factura recalcula el costo por promedio ponderado con
 * lo que acaba de entrar, y el margen de los reportes empieza a significar algo.
 *
 * Se puede apagar porque hay negocios que administran el costo a mano —le suman
 * el flete, o lo dejan fijo por temporada— y para esos una compra que les pisa
 * el número es un estorbo, no una ayuda.
 */
export class DefinirSiElCostoLoActualizaLaCompraUseCase {
  constructor(private readonly configuraciones: ConfiguracionTenantRepository) {}

  async execute(input: { tenantId: string; activo: boolean }): Promise<void> {
    const configuracion = await this.configuraciones.buscarPorTenantId(
      UniqueEntityId.desde(input.tenantId),
    );
    if (configuracion === null) {
      throw new ConfiguracionTenantNoEncontradaException(input.tenantId);
    }
    configuracion.definirSiElCostoLoActualizaLaCompra(input.activo);
    await this.configuraciones.guardar(configuracion);
  }
}

/**
 * LA CAJA SIMPLE O CON BANCO Y TARJETAS (24-10-2026). Era el módulo "Caja
 * completa"; ahora es un ajuste adentro de Caja, y solo cambia la pantalla.
 */
export class DefinirCajaConBancoUseCase {
  constructor(private readonly configuraciones: ConfiguracionTenantRepository) {}

  async execute(input: { tenantId: string; conBanco: boolean }): Promise<void> {
    const configuracion = await this.configuraciones.buscarPorTenantId(
      UniqueEntityId.desde(input.tenantId),
    );
    if (configuracion === null) {
      throw new ConfiguracionTenantNoEncontradaException(input.tenantId);
    }
    configuracion.definirCajaConBanco(input.conBanco);
    await this.configuraciones.guardar(configuracion);
  }
}

/**
 * EL DESCUENTO A MANO QUE EL CAJERO DA SOLO. Más que este porcentaje, el
 * mostrador pide la clave de un administrador. `null` = sin tope.
 */
export class DefinirTopeDescuentoManualUseCase {
  constructor(private readonly configuraciones: ConfiguracionTenantRepository) {}

  async execute(input: { tenantId: string; porcentaje: number | null }): Promise<void> {
    const configuracion = await this.configuraciones.buscarPorTenantId(
      UniqueEntityId.desde(input.tenantId),
    );
    if (configuracion === null) {
      throw new ConfiguracionTenantNoEncontradaException(input.tenantId);
    }
    configuracion.definirTopeDescuentoManual(input.porcentaje);
    await this.configuraciones.guardar(configuracion);
  }
}

/**
 * A QUÉ HORA TERMINA EL DÍA DEL NEGOCIO. La botillería que cierra a las 2 elige
 * las 05:00 y la noche del viernes deja de salir partida en dos días.
 */
export class DefinirFinDelDiaUseCase {
  constructor(private readonly configuraciones: ConfiguracionTenantRepository) {}

  async execute(input: { tenantId: string; hora: string }): Promise<void> {
    const configuracion = await this.configuraciones.buscarPorTenantId(
      UniqueEntityId.desde(input.tenantId),
    );
    if (configuracion === null) {
      throw new ConfiguracionTenantNoEncontradaException(input.tenantId);
    }
    configuracion.definirHoraFinDelDia(input.hora);
    await this.configuraciones.guardar(configuracion);
  }
}
