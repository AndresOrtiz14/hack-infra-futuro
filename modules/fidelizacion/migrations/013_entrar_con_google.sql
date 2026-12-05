-- Entrar con Google. La cuenta de Google se reconoce por su identificador (sub), que no cambia aunque cambie el correo.
ALTER TABLE usuarios ADD COLUMN google_sub text;
-- El correo de esa cuenta de Google, solo para mostrarlo en Tu cuenta.
ALTER TABLE usuarios ADD COLUMN google_correo text;
-- Quien desvinculó Google no vuelve a quedar vinculado solo por entrar con el mismo correo.
ALTER TABLE usuarios ADD COLUMN google_apagado boolean NOT NULL DEFAULT false;
-- Una cuenta de Google entra a una sola persona.
CREATE UNIQUE INDEX usuarios_google ON usuarios (google_sub) WHERE google_sub IS NOT NULL;

-- Un local creado con Google no tiene clave. La clave del negocio ya no se usa para entrar: cada persona tiene la suya.
ALTER TABLE negocios ALTER COLUMN clave_panel DROP NOT NULL;
