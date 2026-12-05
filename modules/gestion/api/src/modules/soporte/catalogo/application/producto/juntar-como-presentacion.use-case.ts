import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { EventPublisher } from '@shared/application/event-publisher';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { ProductoJuntado } from '../../domain/events/producto-juntado.event';
import { NoSePuedeJuntarException, ProductoNoEncontradoException } from '../../catalogo.exceptions';
import { presentacionAListItem, type PresentacionListItem } from './presentaciones.use-cases';
import { LoQueApuntaALaFichaPort } from '../ports/lo-que-apunta-a-la-ficha.port';

export interface JuntarComoPresentacionInput {
  /** La ficha que estaba aparte (el six-pack con su propio stock). */
  id: string;
  /** El producto del que es presentación (la lata). */
  productoBaseId: string;
  /** Cómo se llama la presentación. Sin nombre, el de la ficha vieja. */
  nombre?: string | null;
  /** Cuánto de la unidad base trae una: el six-pack trae 6 latas. */
  equivalencia: number;
  /** Lo que se cobra por una. Sin precio, el que tenía la ficha vieja. */
  precio?: number | null;
  paraVender: boolean;
  paraComprar: boolean;
}

/**
 * "ESTE PRODUCTO ES UNA PRESENTACIÓN DE OTRO".
 *
 * Antes de las presentaciones, la botillería cargaba la lata, el six-pack y la
 * caja como tres productos, cada uno con su stock. Juntarlos:
 *
 * - suma al producto base una presentación con lo que traía la ficha vieja (su
 *   nombre, su precio y TODOS sus códigos de barras: la pistola sigue leyendo
 *   el six-pack igual que ayer, ahora como presentación);
 * - deja la ficha vieja INACTIVA, sin códigos. No se borra: las ventas de antes
 *   apuntan a ella y se siguen viendo con su nombre;
 * - su SKU pasa al producto base si la base no tiene uno, o se libera: si se
 *   quedaba en la ficha vieja, el Excel que lo trae actualizaba en silencio una
 *   ficha desactivada (revisión del 24-10);
 * - pasa su stock convertido a la unidad base (4 six-packs son 24 latas). Eso
 *   lo hace inventario al escuchar `producto.juntado`, en cada local.
 *
 * Los dos productos se guardan en UNA transacción: los códigos salen del viejo
 * y entran a la presentación juntos, o no se mueve ninguno.
 */
export class JuntarComoPresentacionUseCase {
  constructor(
    private readonly productos: ProductoRepository,
    private readonly publisher: EventPublisher,
    /** Opcional: sin él no se revisan las promociones ni los precios pactados de la ficha vieja. */
    private readonly loQueApunta?: LoQueApuntaALaFichaPort,
  ) {}

  async execute(input: JuntarComoPresentacionInput): Promise<PresentacionListItem> {
    if (input.id === input.productoBaseId) {
      throw new NoSePuedeJuntarException('elige otro producto: uno no puede ser presentación de sí mismo');
    }
    const viejo = await this.productos.buscarPorId(UniqueEntityId.desde(input.id));
    if (viejo === null) throw new ProductoNoEncontradoException(input.id);
    const base = await this.productos.buscarPorId(UniqueEntityId.desde(input.productoBaseId));
    if (base === null) throw new ProductoNoEncontradoException(input.productoBaseId);
    if (!viejo.activo) {
      throw new NoSePuedeJuntarException(`"${viejo.nombre}" ya está desactivado`);
    }
    if (!base.activo) {
      throw new NoSePuedeJuntarException(`"${base.nombre}" está desactivado: actívalo primero`);
    }
    if (viejo.presentaciones.length > 0) {
      // Juntar una ficha que ya tiene sus propias presentaciones las perdería
      // (o haría presentaciones de presentaciones). Que las saque o las pase a
      // mano antes: es raro, y adivinar acá movería precios sin que nadie mire.
      throw new NoSePuedeJuntarException(
        `"${viejo.nombre}" tiene sus propias presentaciones; sácaselas antes de juntarlo`,
      );
    }
    if (viejo.sePrepara || base.sePrepara) {
      throw new NoSePuedeJuntarException('lo que se arma en la cocina no lleva stock propio que pasar');
    }
    await this.asegurarQueNadaQuedaColgando(viejo.id.toString(), viejo.nombre);

    // Los códigos se sacan del viejo ANTES de dárselos a la presentación: el
    // producto base no puede tener un código que todavía es de otro.
    const codigos = viejo.todosLosCodigos;
    for (const codigo of codigos) viejo.quitarCodigo(codigo);
    // El SKU, igual que los códigos: sale de la vieja antes de entrar a la base.
    const sku = viejo.sku;
    if (sku !== null) {
      viejo.definirSku(null);
      if (base.sku === null) base.definirSku(sku);
    }
    const presentacion = base.agregarPresentacion({
      nombre: (input.nombre ?? '').trim() || viejo.nombre,
      equivalencia: input.equivalencia,
      precio: input.precio === null || input.precio === undefined ? viejo.precio : Money.desdePesos(input.precio),
      codigos,
      paraVender: input.paraVender,
      paraComprar: input.paraComprar,
    });
    viejo.juntarEn(base.id.toString(), presentacion.equivalencia);
    base.registrarQueSeJunto(
      new ProductoJuntado(
        base.id.toString(),
        base.nombre,
        viejo.id.toString(),
        viejo.nombre,
        presentacion.id,
        presentacion.nombre,
        presentacion.equivalencia,
        viejo.costo?.pesos ?? null,
      ),
    );

    await this.productos.guardarJuntos([viejo, base]);
    await this.publisher.publish([...viejo.pullDomainEvents(), ...base.pullDomainEvents()]);
    return presentacionAListItem(base, presentacion);
  }

  /**
   * LO QUE NO SE PUEDE PASAR SOLO (revisión del 24-10): la promoción y el
   * precio pactado son precios de la ficha vieja, y no hay dónde ponerlos en
   * una presentación. Se frena el juntar y se dice qué hay que sacar antes.
   */
  private async asegurarQueNadaQuedaColgando(viejoId: string, nombre: string): Promise<void> {
    if (this.loQueApunta === undefined) return;
    const promociones = await this.loQueApunta.promocionesVigentes(viejoId);
    if (promociones.length > 0) {
      const cuales = promociones.slice(0, 3).map((p) => `"${p}"`).join(', ');
      throw new NoSePuedeJuntarException(
        `"${nombre}" está en ${promociones.length === 1 ? 'la promoción' : 'las promociones'} ${cuales}` +
          `${promociones.length > 3 ? ' y otras' : ''}; sácalo de ${promociones.length === 1 ? 'ella' : 'ellas'} ` +
          'en Promociones, júntalo y después arma la promoción con la presentación nueva',
      );
    }
    const clientes = await this.loQueApunta.clientesConPrecioPactado(viejoId);
    if (clientes > 0) {
      throw new NoSePuedeJuntarException(
        `"${nombre}" tiene precio especial para ${clientes === 1 ? 'un cliente' : `${clientes} clientes`}; ` +
          'sácaselo en la ficha del cliente antes de juntarlo, y después vuelve a pactarlo con la lata',
      );
    }
  }
}
