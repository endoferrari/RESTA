-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 018 · Lo que caja decide a mano en la lista de la reta
-- ═══════════════════════════════════════════════════════════════════════════
--  Encontrado en la revisión del 29-nov-2026: volver a pegar el chat daba de
--  baja a quien caja había agregado a mano (no está en el chat) y regresaba a
--  quien caja había quitado (sigue en el chat con su «yo»). Lo que caja
--  decide a mano pesa más que el chat:
--
--  · `a_mano`      lo agregó caja: pegar el chat no lo da de baja.
--  · `baja_manual` caja lo quitó: pegar el chat no lo regresa (se regresa
--                  agregándolo a mano otra vez).
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE retas_jugadores ADD COLUMN a_mano INTEGER NOT NULL DEFAULT 0;
ALTER TABLE retas_jugadores ADD COLUMN baja_manual INTEGER NOT NULL DEFAULT 0;
