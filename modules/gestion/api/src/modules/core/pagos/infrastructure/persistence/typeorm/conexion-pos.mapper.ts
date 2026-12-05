import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { cifrarTexto, descifrarTexto } from '@shared/infrastructure/crypto/cofre';
import { ConexionPos } from '../../../domain/entities/conexion-pos.entity';
import { CredencialPos } from '../../../domain/value-objects/credencial-pos';
import { EstadoConexionPos } from '../../../domain/value-objects/estado-conexion-pos.vo';
import { ProveedorPos } from '../../../domain/value-objects/proveedor-pos.vo';
import { ConexionPosOrmEntity } from './conexion-pos.orm-entity';

/** Lo que va adentro del bloque cifrado de una credencial OAuth. */
interface TokensGuardados {
  accessToken: string;
  refreshToken: string | null;
}

/**
 * CÓMO SE GUARDA CADA CREDENCIAL.
 *
 * - `api_key`: el texto de la API key, cifrado. Es el MISMO formato que usaba
 *   `pagos_terminales.api_key_cifrada`, y por eso la migración de las
 *   terminales viejas copia los bytes tal cual, sin tener que descifrarlos.
 * - `oauth`: JSON con los dos tokens, cifrado. Las conexiones que nacieron de
 *   una terminal vieja de Mercado Pago traen solo el Access Token pegado a mano
 *   (texto, no JSON): se leen como OAuth sin refresh token.
 * - `ninguna`: sin bloque.
 */
export function conexionAOrm(conexion: ConexionPos, tenantId: string): ConexionPosOrmEntity {
  const fila = new ConexionPosOrmEntity();
  fila.id = conexion.id.toString();
  fila.tenantId = tenantId;
  fila.proveedor = conexion.proveedor.clave;
  fila.estado = conexion.estado.codigo;
  const credencial = conexion.credencial;
  fila.tipoCredencial = credencial.tipo;
  fila.credencialCifrada = cifrarCredencial(credencial);
  fila.tokenVenceEl = credencial.tipo === 'oauth' ? credencial.venceEl : null;
  fila.cuenta = conexion.cuenta;
  fila.cuentaProveedorId = conexion.cuentaProveedorId;
  fila.motivo = conexion.motivo;
  fila.creadaEl = conexion.creadaEl;
  fila.actualizadaEl = conexion.actualizadaEl;
  fila.desconectadaEl = conexion.desconectadaEl;
  fila.version = conexion.version;
  return fila;
}

export function conexionDesdeOrm(fila: ConexionPosOrmEntity): ConexionPos {
  return ConexionPos.desdePersistencia(
    {
      proveedor: ProveedorPos.desdeClave(fila.proveedor),
      estado: EstadoConexionPos.desdeCodigo(fila.estado),
      credencial: descifrarCredencial(fila),
      cuenta: fila.cuenta,
      cuentaProveedorId: fila.cuentaProveedorId,
      motivo: fila.motivo,
      creadaEl: fila.creadaEl,
      actualizadaEl: fila.actualizadaEl,
      desconectadaEl: fila.desconectadaEl,
      version: fila.version,
    },
    UniqueEntityId.desde(fila.id),
  );
}

function cifrarCredencial(credencial: CredencialPos): Buffer | null {
  if (credencial.tipo === 'api_key') {
    return cifrarTexto(credencial.apiKey);
  }
  if (credencial.tipo === 'oauth') {
    const tokens: TokensGuardados = {
      accessToken: credencial.accessToken,
      refreshToken: credencial.refreshToken,
    };
    return cifrarTexto(JSON.stringify(tokens));
  }
  return null;
}

function descifrarCredencial(fila: ConexionPosOrmEntity): CredencialPos {
  if (fila.credencialCifrada === null || fila.tipoCredencial === 'ninguna') {
    return { tipo: 'ninguna' };
  }
  const texto = descifrarTexto(Buffer.from(fila.credencialCifrada));
  if (fila.tipoCredencial === 'api_key') {
    return { tipo: 'api_key', apiKey: texto };
  }
  return { tipo: 'oauth', ...tokensDe(texto), venceEl: fila.tokenVenceEl };
}

function tokensDe(texto: string): TokensGuardados {
  if (texto.startsWith('{')) {
    const tokens = JSON.parse(texto) as Partial<TokensGuardados>;
    if (typeof tokens.accessToken === 'string') {
      return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken ?? null };
    }
  }
  // El Access Token pegado a mano en una terminal vieja: sin refresh token.
  return { accessToken: texto, refreshToken: null };
}
