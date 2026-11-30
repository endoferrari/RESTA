-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 026 · Las retas ya no llevan rondas
-- ═══════════════════════════════════════════════════════════════════════════
--  Rosendo, 30-nov-2026: «solo pagan su entrada y juegan todo lo que puedan
--  durante ese tiempo, así que tampoco se necesita llevar las rondas; solo es
--  ver las tres canchas, acomodarlos y que pasen el mayor tiempo jugando».
--
--  Desde aquí toda reta nueva es de canchas en vivo (`organiza = 'libre'`).
--  Las que todavía no terminan pasan también: sus partidos YA JUGADOS (con
--  marcador) se quedan para la tabla, el historial y el ranking; las rondas
--  futuras que RESTA había armado y nadie jugó se quitan, porque ya no son un
--  plan que alguien vaya a seguir.
-- ═══════════════════════════════════════════════════════════════════════════

DELETE FROM retas_partidos
 WHERE puntos1 IS NULL
   AND reta_id IN (SELECT id FROM retas WHERE organiza = 'resta' AND estado IN ('abierta','jugando'));

UPDATE retas SET organiza = 'libre', marcadores = 1
 WHERE organiza = 'resta' AND estado IN ('abierta','jugando');
