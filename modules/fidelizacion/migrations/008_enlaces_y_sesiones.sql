-- Quién mandó la invitación, para decirlo en la pantalla ("Daniela te invitó").
ALTER TABLE enlaces_usuario ADD COLUMN creado_por text;
-- Las sesiones abiertas antes de este momento dejan de servir: se marca al cambiar la clave.
ALTER TABLE usuarios ADD COLUMN sesion_minima timestamptz;
