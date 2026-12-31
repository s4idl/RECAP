# recap26

Sube tus fotos, sale tu año: un video 9:16 (1080×1920, 30 fps, MP4) para historia de Instagram,
con las fotos pasando a velocidad de obturador sobre un color plano.

Pensado para celular. Las fotos nunca salen del dispositivo: todo se procesa en el navegador.

## correrlo

No hay build ni dependencias que instalar. Cualquier servidor estático funciona:

```sh
python3 -m http.server 8000
```

Para publicarlo: GitHub → Settings → Pages → Deploy from a branch.
Exportar necesita `https` (o `localhost`), por WebCodecs.

## cómo está armado

| archivo | qué hace |
| --- | --- |
| `js/film.js` | la película: escenas, tiempos y qué se dibuja en cada cuadro |
| `js/photos.js` | lee las fotos, las reduce y saca la fecha del EXIF |
| `js/picker.js` | la subida guiada: cuántas van, cuántas faltan y qué meses están vacíos |
| `js/editor.js` | el modal para acomodar, recortar y ordenar |
| `js/export.js` | dibuja cuadro por cuadro y codifica el MP4 |
| `js/app.js` | la interfaz |

La duración es fija (15, 30 o 60 s). El orden de las escenas está en `SCRIPT` (`js/film.js`):
ráfaga, cuadrícula, carrete, bandas, cascada, túnel y el mosaico final. Con pocas fotos se dan varias
vueltas; con "efectos" apagado queda solo la ráfaga.

Colores: `COLORS` en `js/app.js`. Calidad: `BITRATE` en `js/export.js`.

## créditos

- [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) 5.2.2, MIT
- Recap Black: TeX Gyre Heros Bold (clon libre de Helvetica) engrosada, GUST Font License
