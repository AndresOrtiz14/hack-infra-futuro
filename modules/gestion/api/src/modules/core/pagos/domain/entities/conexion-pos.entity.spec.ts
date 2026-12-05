import { ConexionPos } from './conexion-pos.entity';
import { ProveedorPos } from '../value-objects/proveedor-pos.vo';
import {
  CredencialPegadaMalFormadaException,
  ConexionNoDisponibleException,
  ProveedorNoSeConectaAsiException,
} from '../../pagos.exceptions';

const AHORA = new Date('2026-09-16T12:00:00.000Z');
const DIA_MS = 24 * 60 * 60 * 1_000;

function conexionMercadoPago(venceEnDias = 180): ConexionPos {
  return ConexionPos.conectarPorOAuth({
    proveedor: ProveedorPos.MERCADO_PAGO,
    tokens: {
      accessToken: 'APP_USR-token',
      refreshToken: 'TG-refresh',
      venceEl: new Date(AHORA.getTime() + venceEnDias * DIA_MS),
    },
    cuenta: 'tienda@correo.cl',
    cuentaProveedorId: '123456',
    ahora: AHORA,
  });
}

describe('ConexionPos', () => {
  it('TUU se conecta con la API key del comercio, sin los espacios del copiar y pegar', () => {
    const conexion = ConexionPos.conectarPegandoCredencial({
      proveedor: ProveedorPos.TUU,
      credencial: '  clave-del-comercio \n',
      ahora: AHORA,
    });

    expect(conexion.estado.codigo).toBe('conectada');
    expect(conexion.secreto).toBe('clave-del-comercio');
    expect(conexion.tieneLaCredencial('clave-del-comercio')).toBe(true);
    expect(conexion.cuenta).toBeNull();
    expect(conexion.conectadaPor()).toBe('credencial');
  });

  it('Mercado Pago también se conecta pegando el Access Token de la cuenta, y esa no se renueva', () => {
    const conexion = ConexionPos.conectarPegandoCredencial({
      proveedor: ProveedorPos.MERCADO_PAGO,
      credencial: ' APP_USR-de-la-cuenta ',
      ahora: AHORA,
    });

    expect(conexion.estado.codigo).toBe('conectada');
    expect(conexion.secreto).toBe('APP_USR-de-la-cuenta');
    expect(conexion.conectadaPor()).toBe('credencial');
    // Sin refresh token no hay nada que renovar, y sin fecha no vence nunca.
    expect(conexion.necesitaRenovar(new Date(AHORA.getTime() + 999 * DIA_MS), 30 * DIA_MS)).toBe(false);
    expect(conexion.vencioEl(new Date(AHORA.getTime() + 999 * DIA_MS))).toBe(false);
    expect(conexion.estadoVisible(new Date(AHORA.getTime() + 999 * DIA_MS)).codigo).toBe('conectada');
  });

  it('volver a pegar la credencial revive la conexión que quedó con error, sin hacer otra', () => {
    const conexion = ConexionPos.conectarPegandoCredencial({
      proveedor: ProveedorPos.MERCADO_PAGO,
      credencial: 'APP_USR-el-viejo',
      ahora: AHORA,
    });
    conexion.marcarConError('Mercado Pago rechazó la conexión.', AHORA);

    conexion.reconectarPegandoCredencial(' APP_USR-el-nuevo ', new Date(AHORA.getTime() + DIA_MS));

    expect(conexion.estado.codigo).toBe('conectada');
    expect(conexion.motivo).toBeNull();
    expect(conexion.secreto).toBe('APP_USR-el-nuevo');
    expect(conexion.conectadaPor()).toBe('credencial');
  });

  it('la desconectada no se revive pegando: el dueño la cortó y se conecta de nuevo, de cero', () => {
    const conexion = ConexionPos.conectarPegandoCredencial({
      proveedor: ProveedorPos.TUU,
      credencial: 'clave-del-comercio',
      ahora: AHORA,
    });
    conexion.desconectar(AHORA);

    expect(() => conexion.reconectarPegandoCredencial('clave-nueva', AHORA)).toThrow(ConexionNoDisponibleException);
  });

  it('la conectada con el botón lo dice, para que la tarjeta lo muestre', () => {
    expect(conexionMercadoPago().conectadaPor()).toBe('boton');
  });

  it('una credencial vacía o con espacios adentro no es una credencial', () => {
    for (const credencial of ['', '   ', 'dos partes']) {
      expect(() =>
        ConexionPos.conectarPegandoCredencial({ proveedor: ProveedorPos.TUU, credencial, ahora: AHORA }),
      ).toThrow(CredencialPegadaMalFormadaException);
    }
  });

  it('cada proveedor se conecta a su manera: la simulada solo con botón, TUU solo pegando', () => {
    expect(() =>
      ConexionPos.conectarPegandoCredencial({ proveedor: ProveedorPos.SIMULADO, credencial: 'x', ahora: AHORA }),
    ).toThrow(ProveedorNoSeConectaAsiException);
    expect(() =>
      ConexionPos.conectarPorOAuth({
        proveedor: ProveedorPos.TUU,
        tokens: { accessToken: 'x', refreshToken: null, venceEl: null },
        cuenta: null,
        cuentaProveedorId: null,
        ahora: AHORA,
      }),
    ).toThrow(ProveedorNoSeConectaAsiException);
  });

  it('desconectar BORRA la credencial y es idempotente', () => {
    const conexion = conexionMercadoPago();

    conexion.desconectar(AHORA);
    conexion.desconectar(new Date(AHORA.getTime() + 1_000));

    expect(conexion.estado.codigo).toBe('desconectada');
    expect(conexion.credencial).toEqual({ tipo: 'ninguna' });
    expect(conexion.secreto).toBeNull();
    expect(conexion.desconectadaEl).toEqual(AHORA);
  });

  it('una desconectada no se renueva: una renovación tardía no resucita la credencial', () => {
    const conexion = conexionMercadoPago();
    conexion.desconectar(AHORA);

    expect(() =>
      conexion.renovar({ accessToken: 'nuevo', refreshToken: 'nuevo', venceEl: null }, AHORA),
    ).toThrow(ConexionNoDisponibleException);
    expect(conexion.credencial).toEqual({ tipo: 'ninguna' });
  });

  it('pide renovar cuando al token le queda el margen o menos, y solo si hay refresh token', () => {
    const margen = 30 * DIA_MS;

    expect(conexionMercadoPago(180).necesitaRenovar(AHORA, margen)).toBe(false);
    expect(conexionMercadoPago(30).necesitaRenovar(AHORA, margen)).toBe(true);
    expect(conexionMercadoPago(-1).necesitaRenovar(AHORA, margen)).toBe(true);

    const sinRefresh = ConexionPos.conectarPorOAuth({
      proveedor: ProveedorPos.MERCADO_PAGO,
      tokens: { accessToken: 'pegado-a-mano', refreshToken: null, venceEl: null },
      cuenta: null,
      cuentaProveedorId: null,
      ahora: AHORA,
    });
    expect(sinRefresh.necesitaRenovar(AHORA, margen)).toBe(false);
  });

  it('un token que pasó su fecha se muestra vencido aunque nadie lo haya marcado', () => {
    const conexion = conexionMercadoPago(-1);

    expect(conexion.estado.codigo).toBe('conectada');
    expect(conexion.estadoVisible(AHORA).codigo).toBe('vencida');
    expect(() => conexion.exigirConectada(AHORA)).toThrow('venció');
  });

  it('el mensaje de una conexión que no sirve dice qué hacer', () => {
    const conError = conexionMercadoPago();
    conError.marcarConError('Quitaste el permiso desde tu cuenta.', AHORA);
    expect(() => conError.exigirConectada(AHORA)).toThrow(
      'Mercado Pago ya no acepta la conexión. Quitaste el permiso desde tu cuenta. Vuelve a conectarla',
    );

    const desconectada = conexionMercadoPago();
    desconectada.desconectar(AHORA);
    expect(() => desconectada.exigirConectada(AHORA)).toThrow('está desconectada');
  });

  it('reconectar la misma cuenta la deja conectada otra vez, con los tokens nuevos', () => {
    const conexion = conexionMercadoPago();
    conexion.marcarVencida('Mercado Pago no aceptó renovar el permiso.', AHORA);

    conexion.reconectarPorOAuth(
      { accessToken: 'otro', refreshToken: 'otro-refresh', venceEl: null },
      null,
      AHORA,
    );

    expect(conexion.estadoVisible(AHORA).codigo).toBe('conectada');
    expect(conexion.secreto).toBe('otro');
    expect(conexion.motivo).toBeNull();
    // Si el proveedor no cuenta el nombre esta vez, se conserva el que había.
    expect(conexion.cuenta).toBe('tienda@correo.cl');
  });
});
