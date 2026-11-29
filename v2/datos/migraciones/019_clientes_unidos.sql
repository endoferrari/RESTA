-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 019 · A quién se unió un cliente
-- ═══════════════════════════════════════════════════════════════════════════
--  Revisión del 29-nov-2026: al unir «Caro» con «Lupita», Caro quedaba
--  archivada, pero si volvía a abrir una mesa como «Caro» (o escribía desde
--  su número) la visita caía en la Caro archivada y no en Lupita. Ahora se
--  apunta a quién se unió y las altas siguen esa flecha.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE clientes ADD COLUMN unido_a INTEGER REFERENCES clientes(id);
