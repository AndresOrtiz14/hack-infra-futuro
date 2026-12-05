import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { PrecioClienteRepository } from '../../domain/repositories/precio-cliente.repository';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';

export interface ConsultaPrecioResult {
  precio: Money;
  tasaIva: TasaIva;
  nombre: string;
}

@Injectable()
export class ConsultaPrecioProductoService {
  constructor(
    private readonly productoRepo: ProductoRepository,
    private readonly precioClienteRepo: PrecioClienteRepository,
  ) {}

  async execute(productoIdStr: string, clienteIdStr?: string): Promise<ConsultaPrecioResult> {
    const productoId = UniqueEntityId.desde(productoIdStr);
    
    const producto = await this.productoRepo.buscarPorId(productoId);
    if (!producto) {
      throw new ProductoNoEncontradoException(productoIdStr);
    }
    
    if (clienteIdStr) {
      const clienteId = UniqueEntityId.desde(clienteIdStr);
      const precioEspecial = await this.precioClienteRepo.precioPara(productoId, clienteId);
      if (precioEspecial) {
        return {
          precio: precioEspecial.precio,
          tasaIva: producto.tasaIvaDefault,
          nombre: producto.nombre
        };
      }
    }
    
    return {
      precio: producto.precio,
      tasaIva: producto.tasaIvaDefault,
      nombre: producto.nombre
    };
  }
}
