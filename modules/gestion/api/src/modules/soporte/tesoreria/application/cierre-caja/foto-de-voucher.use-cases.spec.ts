import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { CierreCaja } from '../../domain/entities/cierre-caja.entity';
import { ResumenCierre } from '../../domain/value-objects/resumen-cierre.vo';
import { InMemoryCierreCajaRepository } from '../../infrastructure/persistence/in-memory/in-memory-cierre-caja.repository';
import { FotoDeVoucherYaGuardadaException } from '../../tesoreria.exceptions';
import { FotoDeVoucherPort } from '../ports/foto-de-voucher.port';
import { GuardarFotoDeVoucherUseCase } from './foto-de-voucher.use-cases';

/** Un JPEG mínimo: lo único que se mira son los tres primeros bytes. */
const jpeg = (marca: number) => Buffer.from([0xff, 0xd8, 0xff, marca]);

/**
 * LA FOTO DEL VOUCHER DE UN CIERRE YA CERRADO NO SE CAMBIA (#77 de la lista del
 * 29-11). Subir otra reemplazaba la anterior sin dejar rastro.
 */
describe('La foto del voucher', () => {
  let cierres: InMemoryCierreCajaRepository;
  let fotos: Map<string, Buffer>;
  let guardar: GuardarFotoDeVoucherUseCase;

  beforeEach(() => {
    cierres = new InMemoryCierreCajaRepository();
    fotos = new Map();
    const puerto: FotoDeVoucherPort = {
      guardar: (id, foto) => Promise.resolve(void fotos.set(id, foto)),
      obtener: (id) => Promise.resolve(fotos.get(id) ?? null),
      tieneFoto: (id) => Promise.resolve(fotos.has(id)),
    };
    guardar = new GuardarFotoDeVoucherUseCase(cierres, puerto);
  });

  async function turno(cerrado: boolean): Promise<string> {
    const cierre = CierreCaja.crear({ cuentaId: UniqueEntityId.crear(), fecha: new Date('2026-11-28T12:00:00Z'), saldoAlAbrir: Money.desdePesos(0) });
    if (cerrado) {
      cierre.cerrar(
        ResumenCierre.crear({
          cobros: Money.desdePesos(0),
          egresos: Money.desdePesos(0),
          ventasDelDia: Money.desdePesos(0),
          saldoInicial: Money.desdePesos(0),
          saldoFinal: Money.desdePesos(0),
        }),
        { cerradoEn: new Date('2026-11-28T22:00:00Z') },
      );
    }
    await cierres.guardar(cierre);
    return cierre.id.toString();
  }

  it('con el turno abierto, otra foto reemplaza la anterior', async () => {
    const id = await turno(false);

    await guardar.execute({ cierreId: id, foto: jpeg(1) });
    await guardar.execute({ cierreId: id, foto: jpeg(2) });

    expect(fotos.get(id)).toEqual(jpeg(2));
  });

  it('recién cerrado, entra la primera foto (la pantalla la sube justo después de cerrar)', async () => {
    const id = await turno(true);

    await guardar.execute({ cierreId: id, foto: jpeg(1) });

    expect(fotos.get(id)).toEqual(jpeg(1));
  });

  it('con el cierre ya cerrado y su foto guardada, no se puede cambiar', async () => {
    const id = await turno(true);
    await guardar.execute({ cierreId: id, foto: jpeg(1) });

    await expect(guardar.execute({ cierreId: id, foto: jpeg(2) })).rejects.toThrow(FotoDeVoucherYaGuardadaException);
    expect(fotos.get(id)).toEqual(jpeg(1));
  });
});
