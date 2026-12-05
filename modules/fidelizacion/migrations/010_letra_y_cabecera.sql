-- Arriba de la tarjeta va el logo, el nombre escrito con la letra que elija el local, o los dos.
ALTER TABLE negocios
  ADD COLUMN tarjeta_cabecera text NOT NULL DEFAULT 'logo_nombre' CHECK (tarjeta_cabecera IN ('logo','nombre','logo_nombre')),
  ADD COLUMN tarjeta_letra text NOT NULL DEFAULT 'manrope'
    CHECK (tarjeta_letra IN ('manrope','montserrat','nunito','playfair','lora','fraunces','dmserif','bebas','pacifico','caveat')),
  ADD COLUMN tarjeta_negrita boolean NOT NULL DEFAULT true,
  ADD COLUMN tarjeta_mayusculas boolean NOT NULL DEFAULT false,
  ADD COLUMN logo_fondo boolean NOT NULL DEFAULT false;
