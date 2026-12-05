import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { SucursalRepository } from '../../domain/repositories/sucursal.repository';
import {
  ClaveDeAdminIncorrectaException,
  CodigoSiiPideClaveException,
  SucursalNoEncontradaException,
} from '../../tenancy.exceptions';
import { ConfirmacionDeAdminPort } from '../ports/confirmacion-de-admin.port';

export interface CorregirSucursalInput {
  id: string;
  nombre?: string;
  codigoSii?: string | null;
  direccion?: string | null;
  comuna?: string | null;
  /** C5: "HH:MM" o null para apagar el recordatorio de cierre. */
  horaDeCierre?: string | null;
  /**
   * Quien corrige es administrador. Sin esto (o en `false`), cambiar el código
   * SII pide `claveAdmin`. Ausente en los tests de antes: cuenta como admin.
   */
  esAdmin?: boolean;
  /** La clave de un administrador, para cambiar el código SII sin serlo. */
  claveAdmin?: string | null;
}

/** Corrige los datos del local. Ausente = no se toca; vacío o `null` borra el dato. */
export class CorregirSucursalUseCase {
  constructor(
    private readonly sucursales: SucursalRepository,
    /** Opcional para los tests de antes: sin él, solo un administrador cambia el código SII. */
    private readonly confirmacion?: ConfirmacionDeAdminPort,
  ) {}

  /** `true` si el pedido usó la clave de un administrador (para la bitácora). */
  async execute(input: CorregirSucursalInput): Promise<{ conClaveDeAdmin: boolean }> {
    const sucursal = await this.sucursales.buscarPorId(UniqueEntityId.desde(input.id));
    if (sucursal == null) {
      throw new SucursalNoEncontradaException(input.id);
    }
    const conClaveDeAdmin = await this.autorizarCodigoSii(sucursal.codigoSii, input);
    sucursal.corregir({
      nombre: input.nombre,
      codigoSii: input.codigoSii,
      direccion: input.direccion,
      comuna: input.comuna,
      horaDeCierre: input.horaDeCierre,
    });
    await this.sucursales.guardar(sucursal);
    return { conClaveDeAdmin };
  }

  /**
   * EL CÓDIGO SII LO CAMBIA UN ADMINISTRADOR, O CON SU CLAVE (24-10-2026). Va
   * en cada documento que se emite desde el local, y un código equivocado
   * hace que el SII lo atribuya a otra dirección. Antes lo cambiaba cualquiera
   * con permiso de Configuración. Solo cuenta si cambia de verdad: la pantalla
   * manda todos los campos al guardar el nombre o la hora de cierre.
   */
  private async autorizarCodigoSii(actual: string | null, input: CorregirSucursalInput): Promise<boolean> {
    if (input.codigoSii === undefined) return false;
    const nuevo = (input.codigoSii ?? '').trim() || null;
    if (nuevo === actual) return false;
    const clave = (input.claveAdmin ?? '').trim();
    if (clave === '') {
      if (input.esAdmin !== false) return false;
      throw new CodigoSiiPideClaveException();
    }
    if (this.confirmacion === undefined || !(await this.confirmacion.confirmar(clave))) {
      throw new ClaveDeAdminIncorrectaException();
    }
    return true;
  }
}
