import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { CierreCaja } from './cierre-caja.entity';
import { ResumenCierre } from '../value-objects/resumen-cierre.vo';
import { Billetaje } from '../value-objects/billetaje.vo';
import {
  CierreNoReabribleException,
  CierreYaCerradoException,
  MotivoObligatorioException,
} from '../../tesoreria.exceptions';

/**
 * El arqueo diario de una cuenta.
 *
 * Las dos reglas que sostienen todo lo demás: lo cerrado no se modifica
 * (RN-16), y reabrir no edita el cierre viejo sino que crea uno nuevo dejando
 * al anterior marcado. Sin la primera, cualquiera puede reescribir un arqueo
 * después de que se contó la plata; sin la segunda, se pierde el rastro de que
 * hubo una segunda versión.
 */
describe('CierreCaja · el arqueo del día', () => {
  const CUENTA = UniqueEntityId.crear();

  const abrir = (saldo = 50000) =>
    CierreCaja.crear({
      cuentaId: CUENTA,
      fecha: new Date('2026-08-17T14:00:00.000Z'),
      saldoAlAbrir: Money.desdePesos(saldo),
    });

  const resumenDelDia = (saldoFinal = 140000) =>
    ResumenCierre.crear({
      cobros: Money.desdePesos(120000),
      egresos: Money.desdePesos(30000),
      ventasDelDia: Money.desdePesos(200000),
      saldoInicial: Money.desdePesos(50000),
      saldoFinal: Money.desdePesos(saldoFinal),
    });

  describe('al abrir', () => {
    it('nace abierto, sin resumen y con el saldo del momento congelado', () => {
      // El saldo al abrir se guarda acá y no se reconstruye después restando
      // movimientos hacia atrás: ese cálculo lo hacía cada consumidor por su
      // cuenta y ninguno igual.
      const cierre = abrir(50000);

      expect(cierre.estado.esAbierto()).toBe(true);
      expect(cierre.resumen).toBeNull();
      expect(cierre.saldoAlAbrir?.pesos).toBe(50000);
    });
  });

  describe('al cerrar', () => {
    it('congela el resumen y queda cerrado', () => {
      const cierre = abrir();

      cierre.cerrar(resumenDelDia());

      expect(cierre.estado.esCerrado()).toBe(true);
      expect(cierre.resumen?.saldoFinal.pesos).toBe(140000);
    });

    it('LO CERRADO NO SE VUELVE A CERRAR', () => {
      // Es la regla que hace que un arqueo signifique algo: si se pudiera
      // cerrar dos veces, el segundo pisaría al primero y no quedaría rastro.
      const cierre = abrir();
      cierre.cerrar(resumenDelDia());

      expect(() => cierre.cerrar(resumenDelDia(999999))).toThrow(CierreYaCerradoException);
    });

    it('publica caja.cerrada con el descuadre ya calculado', () => {
      // El evento lo consume el aviso al dueño: si el descuadre viajara sin
      // calcular, cada consumidor tendría que repetir la resta.
      const cierre = abrir();

      cierre.cerrar(resumenDelDia(135000));

      const [evento] = cierre.domainEvents;
      expect(evento.eventName).toBe('caja.cerrada');
      expect((evento as unknown as { descuadre: number }).descuadre).toBe(-5000);
    });

    it('guarda el billetaje cuando el cajero contó corte por corte', () => {
      const cierre = abrir();
      const conteo = Billetaje.crear({ '20000': 7, '1000': 3 });

      cierre.cerrar(resumenDelDia(143000), { billetaje: conteo });

      expect(cierre.billetaje?.total().pesos).toBe(143000);
    });

    it('y sin billetaje también cierra: contar a ojo sigue valiendo', () => {
      const cierre = abrir();

      cierre.cerrar(resumenDelDia());

      expect(cierre.billetaje).toBeNull();
    });

    it('deja marcado el cierre sin voucher en vez de bloquearlo', () => {
      // La máquina se queda sin papel; eso no puede trabar el cierre del turno.
      // Pero tampoco se disimula.
      const cierre = abrir();

      cierre.cerrar(resumenDelDia(), { sinVoucher: true });

      expect(cierre.sinVoucher).toBe(true);
    });
  });

  describe('al reabrir', () => {
    it('el original NO se edita: queda marcado y apunta al que lo reemplaza', () => {
      const original = abrir();
      original.cerrar(resumenDelDia());

      const nuevo = original.reabrir('el cajero cargó mal el billetaje');

      expect(original.estado.esCerrado()).toBe(false);
      expect(original.reemplazadoPor?.toString()).toBe(nuevo.id.toString());
      expect(original.motivoReapertura).toBe('el cajero cargó mal el billetaje');
      // Y lo que se contó la primera vez sigue ahí, sin tocar.
      expect(original.resumen?.saldoFinal.pesos).toBe(140000);
    });

    it('el nuevo es el MISMO turno: misma cuenta, misma fecha, mismo saldo al abrir', () => {
      const original = abrir(50000);
      original.cerrar(resumenDelDia());

      const nuevo = original.reabrir('se contó de nuevo');

      expect(nuevo.cuentaId.toString()).toBe(original.cuentaId.toString());
      expect(nuevo.fecha).toEqual(original.fecha);
      expect(nuevo.saldoAlAbrir?.pesos).toBe(50000);
      expect(nuevo.estado.esAbierto()).toBe(true);
      expect(nuevo.resumen).toBeNull();
    });

    it('el turno reabierto cuenta lo del local hasta la hora del cierre original, aunque se reabra dos veces', () => {
      // Sin el corte, el arqueo del lunes reabierto esperaba la tarjeta del
      // martes, que es de la caja que abrió después en el mismo local.
      const lunesALas21 = new Date('2026-08-18T01:00:00.000Z');
      const original = abrir();
      original.cerrar(resumenDelDia(), { cerradoEn: lunesALas21 });

      const nuevo = original.reabrir('faltó un retiro');
      expect(nuevo.corteDelLocal).toEqual(lunesALas21);

      nuevo.cerrar(resumenDelDia(), { cerradoEn: new Date('2026-08-20T01:00:00.000Z') });
      expect(nuevo.reabrir('otra vez').corteDelLocal).toEqual(lunesALas21);
      expect(abrir().corteDelLocal).toBeNull();
    });

    it('exige un motivo: reabrir un arqueo sin decir por qué no es reabrirlo', () => {
      const cierre = abrir();
      cierre.cerrar(resumenDelDia());

      expect(() => cierre.reabrir('   ')).toThrow(MotivoObligatorioException);
    });

    it('un cierre abierto no se reabre', () => {
      expect(() => abrir().reabrir('no corresponde')).toThrow(CierreNoReabribleException);
    });

    it('UN REEMPLAZADO NO SE VUELVE A REABRIR: se reabre el vigente', () => {
      // Si se pudiera, dos personas reabriendo el mismo turno dejarían dos
      // cierres nuevos y ninguno sería "el" cierre del día.
      const original = abrir();
      original.cerrar(resumenDelDia());
      original.reabrir('primera corrección');

      expect(() => original.reabrir('segunda corrección')).toThrow(CierreNoReabribleException);
    });
  });
});
