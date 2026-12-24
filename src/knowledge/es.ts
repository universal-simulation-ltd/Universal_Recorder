import type { Article } from './types'

const articles: Article[] = [
  {
    id: 'how-digital-audio-works',
    title: 'Cómo funciona el audio digital',
    summary: 'Frecuencia de muestreo, profundidad de bits y canales, explicados con sencillez.',
    group: 'Lo básico',
    body: `El sonido es una onda de presión del aire que va cambiando. Un micrófono convierte esa onda en una señal eléctrica variable, y tu dispositivo convierte la señal en números para poder guardarla.

## Frecuencia de muestreo

Para ello, el dispositivo mide la señal miles de veces por segundo. Cada medición se llama muestra, y el número de muestras por segundo es la frecuencia de muestreo, que se mide en hercios (Hz) o kilohercios (kHz).

- 44,1 kHz, es decir, 44.100 muestras por segundo, es la frecuencia de los CD de audio.
- 48 kHz es la frecuencia habitual en vídeo y en la mayoría del hardware de audio de los ordenadores.

Una frecuencia de muestreo puede captar sonidos de hasta aproximadamente la mitad de su propio valor. El oído humano llega a unos 20 kHz como máximo, y por eso una frecuencia de algo más de 40 kHz basta para escuchar.

## Profundidad de bits

Cada muestra se guarda como un número, y la profundidad de bits decide lo preciso que puede ser ese número. El audio de 16 bits, el de los CD, permite 65.536 niveles distintos por muestra. Más bits suponen menos ruido de fondo y más margen entre los sonidos más suaves y los más fuertes, algo que importa más en un estudio que en una nota de voz.

## Canales

El mono tiene un canal y el estéreo, dos. Una grabación en estéreo contiene el doble de datos que una en mono de la misma duración.

## Por qué influye en el tamaño del archivo

El audio sin comprimir ocupa mucho enseguida. Un minuto en estéreo a 48 kHz y 16 bits ocupa unos 11,5 MB. Por eso la mayoría de los formatos comprimen el audio, como explica el artículo siguiente.

En Universal Recorder, una descarga en WAV mantiene la frecuencia con la que se descodificó tu grabación, que depende del hardware de audio de tu dispositivo y suele ser de 48 kHz, y la guarda en 16 bits.`,
  },
  {
    id: 'audio-formats',
    title: 'Formatos de audio y vídeo',
    summary: 'WebM, MP3, WAV y MP4, y cuál elegir.',
    group: 'Lo básico',
    body: `Universal Recorder puede darte una grabación en varios formatos. Se diferencian en tamaño, calidad y en dónde se pueden reproducir.

## Comprimido y sin comprimir

El audio sin comprimir conserva cada muestra tal cual, lo que lo hace pesado. Los formatos comprimidos usan un códec para descartar detalles difíciles de oír, y así los archivos ocupan muchas veces menos. Se llama compresión con pérdida: una vez descartado el detalle, no se puede recuperar.

## Los formatos

- **WebM** es el formato en el que la mayoría de los navegadores graban el audio directamente, con un códec llamado Opus. Es el más ligero de los tres. Opus suena muy bien con tasas de bits bajas, sobre todo con la voz. Los navegadores modernos y muchos reproductores lo admiten, aunque algunos programas antiguos no.
- **MP3** es el formato de audio más compatible que existe. Casi cualquier dispositivo, equipo de coche o programa de edición lo reproduce. La aplicación lo genera a 128 kbps, una buena calidad para el día a día, aunque ocupa más que el WebM para el mismo sonido.
- **WAV** es audio de 16 bits sin comprimir. Es con diferencia el más pesado, pero se abre en prácticamente cualquier editor de audio, así que es el que conviene elegir si piensas editar la grabación.

## De dónde salen el MP3 y el WAV

Tu navegador solo graba directamente en un formato. Cuando descargas en MP3 o WAV, la aplicación descodifica la grabación original y la vuelve a codificar, en tu dispositivo, en el momento de la descarga.

De ahí se derivan dos cosas:
- Convertir a WAV no añade una calidad que la grabación original no tenía. La hace más fácil de editar, no mejor.
- El MP3 añade una segunda compresión con pérdida sobre la primera. En la mayoría de las grabaciones de voz no lo notarás, pero el original es siempre la copia más fiel.

## Grabaciones de pantalla y de cámara web

Las grabaciones con vídeo se guardan como archivos de vídeo. Cuando el navegador lo permite, se trata de MP4 con vídeo H.264 y sonido AAC, que se reproduce en la mayoría de reproductores de vídeo y programas de presentaciones. Si no, la grabación es WebM. El MP3 y el WAV solo se ofrecen para grabaciones sin vídeo.`,
  },
  {
    id: 'permissions',
    title: 'Permisos de micrófono, cámara y pantalla',
    summary: 'Por qué pregunta tu navegador y qué hacer si dijiste que no.',
    group: 'Cómo funciona',
    body: `Un sitio web no puede usar tu micrófono, tu cámara ni tu pantalla hasta que tú lo permitas. Tu navegador te lo pregunta la primera vez que Universal Recorder necesita cada uno, y muestra un indicador mientras están en uso.

## Qué se pide y cuándo

- **Micrófono**: al iniciar una grabación que incluya el micrófono.
- **Cámara**: al previsualizar o iniciar una grabación que incluya la cámara web.
- **Pantalla**: cada vez que previsualizas o grabas tu pantalla o el audio del sistema, el navegador muestra su propio selector para que elijas una pantalla completa, una ventana o una sola pestaña. La aplicación no puede elegir por ti.

Hasta que permitas el micrófono o la cámara, las listas de dispositivos pueden mostrar nombres genéricos. Los navegadores solo revelan el nombre real de tus dispositivos a los sitios a los que has dado permiso.

## Grabar el audio del sistema

El audio del sistema es el sonido que reproduce tu ordenador, como una llamada o un vídeo. En Chrome y Edge llega a través del selector para compartir pantalla: marca la opción de compartir el audio antes de confirmar. Firefox y Safari no ofrecen sonido en su selector de pantalla, así que pueden grabar tu micrófono, pero no el audio del sistema. Si solo pides el audio del sistema, el navegador muestra igualmente el selector de pantalla, porque es la única vía que ofrece para el sonido, pero la aplicación no guarda la imagen.

En teléfonos y tabletas, los navegadores no permiten capturar la pantalla ni el audio del sistema, así que allí lo que se puede grabar es el micrófono.

## Si dijiste que no

Si bloqueaste un permiso, el navegador recuerda esa decisión y la aplicación no puede volver a pedirlo. Para cambiarlo, abre la configuración del sitio en tu navegador, normalmente desde el icono a la izquierda de la dirección web, permite el micrófono o la cámara para este sitio y vuelve a cargar la página.

En un ordenador, puede que el sistema operativo también tenga que permitir que tu navegador los use:
- **macOS**: abre Ajustes del Sistema, luego Privacidad y seguridad, luego Micrófono, Cámara o Grabación de pantalla, y activa tu navegador.
- **Windows**: abre Configuración, luego Privacidad y seguridad, luego Micrófono o Cámara, y comprueba que las aplicaciones de escritorio tienen acceso.`,
  },
  {
    id: 'how-recording-works',
    title: 'Cómo funciona la grabación',
    summary: 'Qué ocurre entre pulsar grabar y tener un archivo.',
    group: 'Cómo funciona',
    body: `Todo en Universal Recorder ocurre dentro de tu navegador, en tu dispositivo.

## Elegir qué grabar

Puedes grabar cualquier combinación de cuatro fuentes: tu micrófono, el audio del sistema, tu pantalla y tu cámara web. Si grabas más de una fuente de sonido, se mezclan en una sola pista.

Si grabas la pantalla y la cámara web a la vez, la imagen de la cámara se coloca sobre la pantalla en un pequeño recuadro. Puedes elegir su esquina, su tamaño y su forma, o arrastrarlo a donde quieras. Con la cámara web sola, la cámara ocupa todo el encuadre.

## Mientras grabas

La grabadora integrada en tu navegador capta las fuentes y las codifica sobre la marcha. Puedes pausar y reanudar, vigilar un medidor de nivel en directo para comprobar que el micrófono te capta y ver una vista previa de cualquier vídeo.

Mantén la pestaña abierta hasta que pulses detener. Cerrar o recargar la página termina la grabación. Si eso ocurre, o si el navegador falla, la misma pestaña te ofrece lo que se grabó, salvo los últimos segundos, cuando vuelve a abrir Recorder. Una pestaña nueva no lo hace, por si otra persona usa este navegador.

## Al detener

La grabación terminada se guarda en el almacenamiento de tu navegador, en este dispositivo. Desde ahí puedes reproducirla, cambiarle el nombre, descargarla o eliminarla. No estará en tu carpeta de descargas hasta que la descargues.

Descargar en WebM, o en MP4 si es una grabación de vídeo, te da el archivo exactamente como se grabó. Elegir MP3 o WAV lo convierte en tu dispositivo en ese momento.

## Consejos para grabar mejor

- Elige el micrófono adecuado en la lista antes de empezar. Unos auriculares con micrófono o un micrófono cerca de la boca suelen sonar más claros que el integrado de un portátil.
- Graba unos segundos y escúchalos antes de algo importante.
- Si grabas a la vez tu micrófono y el audio del sistema, usa auriculares para que el micrófono no capte también el sonido de tus altavoces.
- Las grabaciones de pantalla crecen deprisa. Las grabaciones solo de audio siguen siendo pequeñas.`,
  },
  {
    id: 'where-recordings-are-kept',
    title: 'Dónde se guardan tus grabaciones',
    summary: 'En tu navegador, en este dispositivo, hasta que las elimines.',
    group: 'Privacidad y seguridad',
    body: `Cuando detienes la grabación, esta se guarda en el almacenamiento propio de tu navegador, en este dispositivo, mediante una función llamada IndexedDB. No se sube a ninguna parte.

## Qué significa

- **Pertenece a este navegador en este dispositivo.** Una grabación hecha en Chrome en tu portátil no aparecerá en otro navegador, en tu teléfono ni en otro ordenador.
- **Todavía no es un archivo en tus carpetas.** Para tener una copia que puedas enviar, editar o guardar como respaldo, usa el botón de descarga y elige un formato.
- **Borrar los datos del navegador la elimina.** Si borras los datos almacenados de este sitio, o lo hace una herramienta de limpieza, tus grabaciones se van con ellos. Las ventanas privadas o de incógnito suelen descartar su almacenamiento al cerrarse.
- **Los navegadores limitan el almacenamiento.** Cada sitio dispone de una parte de tu espacio libre en disco, y las grabaciones de pantalla largas pueden ocupar mucho.

## Eliminar

Puedes eliminar cualquier grabación de la lista, o usar **Delete all** (eliminar todo), que primero te pide confirmación. Como estas grabaciones solo existen en tu dispositivo, una grabación eliminada no se puede recuperar.

## Guardar una copia segura

El almacenamiento del navegador es cómodo, pero no es una copia de seguridad. Para todo lo que te importe, descárgalo y guarda el archivo en un lugar seguro.`,
  },
  {
    id: 'what-leaves-your-device',
    title: 'Qué sale de tu dispositivo',
    summary: 'Nada de lo que grabas.',
    group: 'Privacidad y seguridad',
    body: `Tu micrófono, tu cámara y tu pantalla los capta, graba y guarda tu propio navegador. Nada se envía a ninguna parte: ni audio, ni vídeo, ni vista previa, ni captura de pantalla.

La aplicación no transcribe ni analiza tus grabaciones, y no tiene reconocimiento de voz.

## Para qué usa internet la aplicación

- **Cargar la aplicación**, y las notas sobre las novedades de cada actualización.

## Convertir formatos

Convertir una grabación a MP3 o WAV también ocurre en tu dispositivo. La conversión se ejecuta en la página y no se sube nada para hacerla.

## Compruébalo tú mismo

Tu navegador muestra un indicador siempre que un sitio usa tu micrófono, tu cámara o tu pantalla, y desde ahí puedes dejar de compartir en cualquier momento. Si quieres asegurarte de que no se envía nada, abre las herramientas para desarrolladores de tu navegador, ve a la pestaña Red y haz una grabación: nunca aparece allí.`,
  },
]

export default articles
