-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 029 · Quitar una cuenta de «Por cobrar»
-- ═══════════════════════════════════════════════════════════════════════════
--  Rosendo, 24-dic-2026: «revisar la manera de eliminar, que aun cuando ya se
--  cancelaron siguen saliendo». Las canceladas con «se lo tomaron» se quedaban
--  en la lista para siempre, aunque el motivo dijera «se cobró con nota».
--
--  `quitada` guarda cuándo se quitó de la lista. NO se borra nada: la cuenta,
--  su motivo y el corte de su noche siguen igual, y se puede regresar a la
--  lista desde Corte de caja. NULL = sigue en la lista.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE cuentas ADD COLUMN quitada TEXT;
