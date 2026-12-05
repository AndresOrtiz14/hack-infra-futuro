import { Injectable, Optional } from '@nestjs/common';
import { PromocionRepository } from '@modules/catalogo/domain/repositories/promocion.repository';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { mismaCategoria } from '@modules/catalogo/domain/entities/promocion.entity';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  AlcanceDelNegocioPort,
  elNegocioUsaElModulo,
} from '@modules/identidad/application/ports/alcance-del-negocio.port';
import {
  LineaParaPromocionar,
  PromocionDeProductoPort,
  RebajaDeLinea,
} from '../../application/ports/promocion-de-producto.port';

/**
 * Cumple `PromocionDeProductoPort` con las promociones del catálogo.
 *
 * EN QUÉ ORDEN SE APLICAN, que es la única decisión de fondo acá: primero los
 * COMBOS y después las promos por producto, sobre lo que quedó sin rebaja.
 *
 * Va así porque el combo es la oferta que el negocio puso en el cartel y la que
 * el cliente pide por su nombre ("dame el combo"): si una promo por cantidad se
 * comiera las cervezas antes, el combo no se armaría y el cliente no recibiría
 * lo que fue a buscar.
 *
 * Después de las del producto van las de una CATEGORÍA ("cualquier lata, 3 por
 * $3.000", 24-10-2026), sobre las líneas que quedaron libres: la promo que el
 * comerciante cargó para ese producto en particular es más específica.
 *
 * Una línea entra en UNA rebaja, nunca en dos. Encadenarlas sería regalar dos
 * veces la misma unidad, y el comerciante que carga dos ofertas sobre lo mismo
 * no está pensando en sumarlas.
 */
@Injectable()
export class CatalogoPromocionAdapter implements PromocionDeProductoPort {
  constructor(
    private readonly promociones: PromocionRepository,
    /** Para saber de qué categoría es cada producto. Sin él, las de categoría no se aplican. */
    @Optional() private readonly productos?: ProductoRepository,
    /**
     * El plan y los módulos del negocio, lo mismo que mira el candado. Sin él
     * (pruebas) las promociones se aplican como siempre.
     */
    @Optional() private readonly alcance?: AlcanceDelNegocioPort,
  ) {}

  /**
   * LAS PROMOCIONES SE COBRAN SOLO SI EL NEGOCIO LAS USA (24-10-2026): en su
   * plan y encendidas. Antes se aplicaban las vigentes igual con el módulo
   * apagado o en el plan Inicio, y el candado ya no deja entrar a
   * /promociones a apagarlas: "llevando 3, $1.000" seguía cobrándose sin que
   * nadie pudiera sacarla. Si no se sabe (el negocio no está o la base no
   * contestó), se decide como el candado: que sí.
   */
  private async seUsanLasPromociones(): Promise<boolean> {
    if (this.alcance === undefined) return true;
    const alcance = await this.alcance.alcanceDe(TenantContext.currentTenantId());
    return elNegocioUsaElModulo(alcance, 'promociones');
  }

  async rebajasPara(
    lineas: LineaParaPromocionar[],
    vigentesEl?: Date,
    opciones?: { todas?: boolean },
  ): Promise<RebajaDeLinea[]> {
    const todas = opciones?.todas === true;
    const aplicables = lineas
      .map((linea, indice) => ({ ...linea, indice }))
      // Sin producto (renglón libre) no hay promo posible, y sin precio bruto la
      // línea va en modo neto, donde el dominio ignora el descuento: prometer
      // ahí una rebaja sería prometer algo que no se cobra.
      .filter(
        (l) => l.productoId !== null && l.precioUnitarioBruto !== null && !l.tieneRebajaManual,
      );
    if (aplicables.length === 0) return [];
    // Con `todas` se mira lo que el negocio tiene cargado, aunque hoy las apagó.
    if (!todas && !(await this.seUsanLasPromociones())) return [];

    const vigentes = todas ? await this.promociones.listar() : await this.promociones.vigentes(vigentesEl);
    if (vigentes.length === 0) return [];

    const rebajas: RebajaDeLinea[] = [];
    /** Las que ya entraron en una rebaja: no entran en otra. */
    const tomadas = new Set<number>();

    // --- 1. Los combos, sobre el carrito entero ---
    // Se valoriza con las unidades de cada renglón, empezando por las más
    // baratas (ver `Promocion.descuentosDelCombo`): antes el precio de cada
    // producto lo ponía el último renglón y la rebaja dependía del orden.
    for (const promocion of vigentes.filter((p) => p.tipo === 'combo')) {
      const partes = promocion.descuentosDelCombo(
        aplicables.map((l) => ({
          productoId: l.productoId as string,
          cantidad: l.cantidad,
          precioUnitario: l.precioUnitarioBruto as number,
        })),
      );
      // La rebaja ya viene repartida a prorrata de lo que cada renglón puso en
      // el combo: cargarla toda en uno lo haría salir con un descuento mayor
      // que su propio valor, que el dominio rechaza con razón.
      partes.forEach((parte, i) => {
        if (parte > 0) {
          rebajas.push({ indice: aplicables[i].indice, descuento: parte, nombre: promocion.nombre });
          tomadas.add(aplicables[i].indice);
        }
      });
    }

    // --- 2. Las promos por producto, sobre lo que quedó libre ---
    // Con los renglones del MISMO producto juntos (#28 de la lista del 29-11):
    // dos six-packs, o el queso pesado dos veces, suman para "llevando 12".
    const libresPorProducto = new Map<string, typeof aplicables>();
    for (const linea of aplicables) {
      if (tomadas.has(linea.indice)) continue;
      const id = linea.productoId as string;
      libresPorProducto.set(id, [...(libresPorProducto.get(id) ?? []), linea]);
    }
    for (const [productoId, delProducto] of libresPorProducto) {
      let mejor: { partes: number[]; suma: number; nombre: string } | null = null;
      for (const promocion of vigentes) {
        if (promocion.tipo === 'combo') continue;
        if (promocion.productoId?.toString() !== productoId) continue;
        const partes = promocion.descuentosDelProducto(
          delProducto.map((l) => ({ cantidad: l.cantidad, precioUnitario: l.precioUnitarioBruto as number })),
        );
        const suma = partes.reduce((a, b) => a + b, 0);
        // La MEJOR y no la primera: que el comerciante haya dejado dos
        // prendidas es su problema, pero cobrarle de más al cliente por eso
        // sería del sistema.
        if (suma > 0 && (mejor === null || suma > mejor.suma)) {
          mejor = { partes, suma, nombre: promocion.nombre };
        }
      }
      if (mejor === null) continue;
      const elegida = mejor;
      delProducto.forEach((linea, i) => {
        if (elegida.partes[i] > 0) {
          rebajas.push({ indice: linea.indice, descuento: elegida.partes[i], nombre: elegida.nombre });
          tomadas.add(linea.indice);
        }
      });
    }

    // --- 3. Las de una categoría entera, sobre lo que todavía quedó libre ---
    const deCategoria = vigentes.filter((p) => p.tipo === 'llevando' && p.categoria !== null);
    if (deCategoria.length > 0 && this.productos !== undefined) {
      const libres = aplicables.filter((l) => !tomadas.has(l.indice));
      const categoriaDe = await this.categoriasDe(libres.map((l) => l.productoId as string));
      // Un producto es de UNA categoría, así que cada línea mira solo las promos
      // de la suya. Si hay dos prendidas para la misma ("3 por $3.000" y "6 por
      // $5.500"), va la que más rebaja: lo mismo que con las del producto.
      const yaVistas = new Set<string>();
      for (const promocion of deCategoria) {
        const clave = (promocion.categoria as string).trim().toLocaleLowerCase('es');
        if (yaVistas.has(clave)) continue;
        yaVistas.add(clave);
        const lineas = libres.filter((l) => mismaCategoria(categoriaDe.get(l.productoId as string), promocion.categoria));
        if (lineas.length === 0) continue;
        let mejor: { partes: number[]; nombre: string } | null = null;
        for (const candidata of deCategoria.filter((p) => mismaCategoria(p.categoria, promocion.categoria))) {
          const partes = candidata.descuentosDeCategoria(
            lineas.map((l) => ({ cantidad: l.cantidad, precioUnitario: l.precioUnitarioBruto as number })),
          );
          const suma = partes.reduce((a, b) => a + b, 0);
          if (suma > 0 && (mejor === null || suma > mejor.partes.reduce((a, b) => a + b, 0))) {
            mejor = { partes, nombre: candidata.nombre };
          }
        }
        if (mejor === null) continue;
        const elegida = mejor;
        lineas.forEach((linea, i) => {
          tomadas.add(linea.indice);
          if (elegida.partes[i] > 0) {
            rebajas.push({ indice: linea.indice, descuento: elegida.partes[i], nombre: elegida.nombre });
          }
        });
      }
    }

    return rebajas;
  }

  /** La categoría de cada producto del carrito, de una vez por producto distinto. */
  private async categoriasDe(ids: string[]): Promise<Map<string, string | null>> {
    const categorias = new Map<string, string | null>();
    for (const id of new Set(ids)) {
      const producto = await this.productos?.buscarPorId(UniqueEntityId.desde(id));
      categorias.set(id, producto?.categoria ?? null);
    }
    return categorias;
  }
}
