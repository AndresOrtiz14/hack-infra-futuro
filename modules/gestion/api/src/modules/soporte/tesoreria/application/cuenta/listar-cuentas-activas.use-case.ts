import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { CategoriaDeCajaRepository } from '../../domain/repositories/categoria-de-caja.repository';

export interface CuentaListItem {
  id: string;
  nombre: string;
  tipo: string;
  saldo: number;
  activa: boolean;
  /** La caja del uso diario: el POS acredita ahí sin preguntar. */
  esPrincipal: boolean;
  /** La categoría de uso, resuelta a nombre para la pantalla. Null = sin categorizar. */
  categoria: { id: string; nombre: string } | null;
  /** Con cuánto queda el cajón al cerrar. Null = el negocio no usa fondo fijo. */
  fondoFijo: number | null;
  /** Desde cuánto avisar que hay demasiado efectivo. Null = sin aviso. */
  topeDeEfectivo: number | null;
}

/** Una cuenta sin la plata: el nombre para elegirla, y nada que diga cuánto hay. */
export type CuentaSinPlata = Pick<CuentaListItem, 'id' | 'nombre' | 'tipo' | 'activa' | 'esPrincipal' | 'categoria'>;

/**
 * PODER NOMBRAR LA CUENTA NO ES PODER MIRAR CUÁNTA PLATA HAY ADENTRO.
 *
 * El que anota gastos necesita la lista para decir de dónde sale la plata, pero
 * el saldo del banco, el fondo fijo y el tope del cajón son números de Caja. Se
 * sacan acá y no en la pantalla porque esconderlos en la pantalla es comodidad:
 * con el token en un `curl` se veían igual.
 */
export function sinLaPlata(cuenta: CuentaListItem): CuentaSinPlata {
  return {
    id: cuenta.id,
    nombre: cuenta.nombre,
    tipo: cuenta.tipo,
    activa: cuenta.activa,
    esPrincipal: cuenta.esPrincipal,
    categoria: cuenta.categoria,
  };
}

export class ListarCuentasActivasUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly categorias: CategoriaDeCajaRepository,
  ) {}

  async execute(): Promise<CuentaListItem[]> {
    const [cuentas, categorias] = await Promise.all([this.cuentas.listarActivas(), this.categorias.listar()]);
    const nombrePorCategoria = new Map(categorias.map((c) => [c.id.toString(), c.nombre]));
    return cuentas.map((c) => {
      const categoriaId = c.categoriaId?.toString() ?? null;
      const nombre = categoriaId !== null ? nombrePorCategoria.get(categoriaId) : undefined;
      return {
        id: c.id.toString(),
        nombre: c.nombre,
        tipo: c.tipo.codigo,
        saldo: c.saldo.pesos,
        activa: c.activa,
        esPrincipal: c.esPrincipal,
        categoria: categoriaId !== null && nombre !== undefined ? { id: categoriaId, nombre } : null,
        fondoFijo: c.fondoFijo?.pesos ?? null,
        topeDeEfectivo: c.topeDeEfectivo?.pesos ?? null,
      };
    });
  }
}
