-- ═══════════════════════════════════════════════════════════════════════════
--  MIGRACIÓN 025 · Que jueguen todos los que se pueda
-- ═══════════════════════════════════════════════════════════════════════════
--  Rosendo, 30-nov-2026, al ver una reta de 7 con 3 canchas: RESTA armaba un
--  solo partido de 2 contra 2 y dejaba a 3 sentados con dos canchas vacías.
--  «El chiste de las retas es que todos o la mayoría estén jugando.»
--
--  `singles` = 1: si sobran jugadores y canchas, juegan 1 contra 1 en las
--  canchas que quedan (con 7 y 3 canchas: un 2 contra 2, un 1 contra 1, y
--  descansa uno). De fábrica encendido; se apaga en los ajustes de la reta.
--
--  Y una limpieza: las listas pegadas con raya («- Oscar González») dejaban
--  la raya como parte del nombre. Desde la 2.1.4 ya no pasa; esto arregla
--  los nombres que ya habían entrado así, en la lista y en sus partidos.
--  Sólo donde no choca con otro jugador de la misma reta que ya se llame así.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE retas ADD COLUMN singles INTEGER NOT NULL DEFAULT 1 CHECK (singles IN (0,1));

UPDATE retas_jugadores
   SET nombre = ltrim(nombre, '-–—•*· '), nombre_clave = ltrim(nombre_clave, '-–—•*· ')
 WHERE ltrim(nombre, '-–—•*· ') <> nombre AND ltrim(nombre, '-–—•*· ') <> ''
   AND NOT EXISTS (SELECT 1 FROM retas_jugadores x
                    WHERE x.reta_id = retas_jugadores.reta_id
                      AND x.nombre_clave = ltrim(retas_jugadores.nombre_clave, '-–—•*· '));

UPDATE retas_jugadores SET pareja = ltrim(pareja, '-–—•*· ')
 WHERE pareja IS NOT NULL AND ltrim(pareja, '-–—•*· ') <> pareja AND ltrim(pareja, '-–—•*· ') <> '';

UPDATE retas_partidos
   SET equipo1 = replace(equipo1, '"- ', '"'), equipo2 = replace(equipo2, '"- ', '"')
 WHERE equipo1 LIKE '%"- %' OR equipo2 LIKE '%"- %';

UPDATE retas SET vivo = replace(vivo, '"- ', '"') WHERE vivo LIKE '%"- %';
