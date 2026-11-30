-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 028 · Dos personas con el mismo nombre en las retas
-- ═══════════════════════════════════════════════════════════════════════════
--  «Llegó» abre la cuenta «Reta · Carlos», y en Mesas sólo puede haber una
--  cuenta abierta con cada nombre: si ya había otra «Reta · Carlos» (de otra
--  reta u otro día), los dos Carlos acababan en la misma cuenta. Ahora caja
--  decide (30-nov-2026, Rosendo): es el mismo y se juntan, o es otro y se le
--  pone apellido o apodo («Carlos Luna»).
--
--  Cuando se le cambia el nombre, en el grupo de WhatsApp sigue escribiendo
--  como «Carlos». `nombre_chat` guarda ese nombre (sin acentos ni mayúsculas)
--  para que volver a pegar el chat lo reconozca, en vez de anotar a un
--  «Carlos» nuevo que nunca llega. Vacío = se llama igual que en el chat.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE retas_jugadores ADD COLUMN nombre_chat TEXT;
