# recap26

Sube tus fotos, sale tu año: un video 9:16 (1080×1920, 30 fps, MP4) para historia de Instagram,
con las fotos pasando a velocidad de obturador sobre un color plano.

Pensado para celular. Las fotos nunca salen del dispositivo: todo se procesa en el navegador.

## correrlo

No hay build ni dependencias que instalar. Cualquier servidor estático funciona:

```sh
python3 -m http.server 8000
```

Para publicarlo en Vercel: importar el repo, framework **Other**, sin build ni output. Cada push lo actualiza.
Exportar necesita `https` (o `localhost`), por WebCodecs.

## cómo está armado

| archivo | qué hace |
| --- | --- |
| `js/film.js` | la película: escenas, tiempos y qué se dibuja en cada cuadro |
| `js/store.js` | guarda las fotos en el celular (IndexedDB) para que recargar no las borre |
| `js/inapp.js` | avisa si se abrió dentro de instagram, tiktok o facebook |
| `js/photos.js` | lee las fotos, las reduce y saca la fecha del EXIF |
| `js/picker.js` | la subida guiada: cuántas van, cuántas faltan y qué meses están vacíos |
| `js/tempo.js` | marcar el ritmo de la canción tocando |
| `js/editor.js` | el modal para acomodar, recortar y ordenar |
| `js/export.js` | dibuja cuadro por cuadro y codifica el MP4 |
| `js/app.js` | la interfaz |

La duración se adapta a las fotos, de 5 en 5 s, para que ninguna pase muy rápido ni se repita (o se fija en 15, 30, 45 o 60 s) y el año pasa **una sola vez, de enero a diciembre**. Cada mes es
un capítulo: tarjeta, ráfaga y una escena de `SPECIALS` (`js/film.js`). Con pocas fotos se repiten
dentro de su mes. El efecto se puede elegir por mes; en automático se evitan los que recortarían de más. Las que no tienen fecha van al final.

Con "beat", los cortes caen en el tempo (bpm) de la canción que se pondrá después en Instagram.

Colores: `YEAR` y `COLORS` en `js/app.js`. Calidad: `BITRATE` en `js/export.js`.

## créditos

- [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) 5.2.2, MIT
- Recap Black: TeX Gyre Heros Bold (clon libre de Helvetica) engrosada, GUST Font License
