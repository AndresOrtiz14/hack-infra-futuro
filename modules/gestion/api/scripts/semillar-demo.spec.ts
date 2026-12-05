import { problemaDeLaClave } from '../src/shared/domain/politica-de-claves';
import { DEMO } from './semillar-demo';

/**
 * El negocio de demo se da de alta por el mismo `POST /tenants` que el front,
 * así que su clave pasa por la regla de claves nuevas (RN-33). Con
 * `ChangeMe123!` el alta respondía 400 `CLAVE_INSEGURA` y
 * `npm run semillar:demo` no sembraba nada.
 */
describe('semillar:demo', () => {
  it('la clave del admin de demo pasa la política de claves nuevas', () => {
    expect(
      problemaDeLaClave(DEMO.admin.password, {
        username: DEMO.admin.username,
        subdominio: DEMO.subdominio,
      }),
    ).toBeNull();
  });
});
