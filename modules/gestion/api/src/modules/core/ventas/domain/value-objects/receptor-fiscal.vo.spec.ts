import { Rut } from '@shared/domain/value-objects/rut.vo';
import { ReceptorFiscal } from './receptor-fiscal.vo';
import { ReceptorInvalidoParaFacturaException } from '../../ventas.exceptions';

describe('ReceptorFiscal', () => {
  it('consumidorFinal(): RUT genérico 66666666-6, sin datos fiscales', () => {
    const cf = ReceptorFiscal.consumidorFinal();
    expect(cf.rut.valor).toBe('66666666-6');
    expect(cf.razonSocial).toBeNull();
    expect(cf.giro).toBeNull();
    expect(cf.esConsumidorFinal()).toBe(true);
  });

  it('el consumidor final NO sirve para factura (exige receptor real)', () => {
    expect(ReceptorFiscal.consumidorFinal().sirveParaFactura()).toBe(false);
  });

  it('crear() con RUT real y razón social sirve para factura', () => {
    const receptor = ReceptorFiscal.crear({
      rut: Rut.crear('11111111-1'),
      razonSocial: 'Acme SpA',
      giro: 'Servicios informáticos',
      direccion: 'Av. Siempreviva 742',
      comuna: 'Concepción',
    });
    expect(receptor.esConsumidorFinal()).toBe(false);
    expect(receptor.sirveParaFactura()).toBe(true);
    expect(receptor.rut.valor).toBe('11111111-1');
    expect(receptor.comuna).toBe('Concepción');
  });

  it('un RUT real SIN razón social no sirve para factura', () => {
    const receptor = ReceptorFiscal.crear({ rut: Rut.crear('11111111-1') });
    expect(receptor.sirveParaFactura()).toBe(false);
    expect(receptor.razonSocial).toBeNull();
  });

  it('DICE QUÉ FALTA, no "RUT y razón social" siempre: al que solo le falta el giro se le pide el giro', () => {
    const sinGiro = ReceptorFiscal.crear({
      rut: Rut.crear('11111111-1'),
      razonSocial: 'Acme SpA',
      direccion: 'Av. Siempreviva 742',
      comuna: 'Concepción',
    });
    expect(sinGiro.faltaParaFactura()).toEqual(['giro']);
    expect(new ReceptorInvalidoParaFacturaException('v-1', sinGiro.faltaParaFactura()).message).toBe(
      'Para facturar falta el giro del cliente: completa su ficha o cambia la venta a boleta.',
    );
  });

  it('y cuando falta más de uno, los nombra todos y el verbo concuerda', () => {
    const aMedias = ReceptorFiscal.crear({ rut: Rut.crear('11111111-1'), razonSocial: 'Acme SpA' });
    expect(aMedias.faltaParaFactura()).toEqual(['giro', 'dirección', 'comuna']);
    expect(new ReceptorInvalidoParaFacturaException('v-1', aMedias.faltaParaFactura()).message).toBe(
      'Para facturar faltan el giro, la dirección y la comuna del cliente: completa su ficha o cambia la venta a boleta.',
    );
  });

  it('SIN RUT NO SE MANDA A COMPLETAR UNA FICHA: el Consumidor Final no tiene datos que completar, hay que elegir otro cliente', () => {
    const cf = ReceptorFiscal.consumidorFinal();
    expect(cf.faltaParaFactura()[0]).toBe('RUT');
    const mensaje = new ReceptorInvalidoParaFacturaException('v-1', cf.faltaParaFactura()).message;
    expect(mensaje).toBe('Para facturar hace falta un cliente con RUT: elige el cliente o cambia la venta a boleta.');
    expect(mensaje).not.toContain('ficha');
    // Y no le nombra los otros cuatro datos: sin RUT ninguno se puede cargar.
    expect(mensaje).not.toContain('la comuna');
  });

  it('igualdad estructural: mismo RUT y datos ⇒ iguales', () => {
    const a = ReceptorFiscal.crear({ rut: Rut.crear('11111111-1'), razonSocial: 'Acme SpA' });
    const b = ReceptorFiscal.crear({ rut: Rut.crear('11111111-1'), razonSocial: 'Acme SpA' });
    const c = ReceptorFiscal.consumidorFinal();
    expect(a.equals(b)).toBe(true);
    expect(a.equals(c)).toBe(false);
  });

  it('sobrevive el round-trip JSON del outbox: rut y demás campos legibles tras JSON.parse(JSON.stringify(...))', () => {
    const receptor = ReceptorFiscal.crear({
      rut: Rut.crear('11111111-1'),
      razonSocial: 'Acme SpA',
      giro: 'Servicios informáticos',
      direccion: 'Av. Siempreviva 742',
      comuna: 'Concepción',
    });
    const rehidratado = JSON.parse(JSON.stringify(receptor));
    expect(rehidratado.rut.valor).toBe('11111111-1');
    expect(rehidratado.razonSocial).toBe('Acme SpA');
    expect(rehidratado.giro).toBe('Servicios informáticos');
  });
});
