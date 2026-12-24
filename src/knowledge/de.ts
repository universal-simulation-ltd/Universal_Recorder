import type { Article } from './types'

const articles: Article[] = [
  {
    id: 'how-digital-audio-works',
    title: 'Wie digitales Audio funktioniert',
    summary: 'Abtastrate, Bittiefe und Kanäle, einfach erklärt.',
    group: 'Grundlagen',
    body: `Schall ist eine Welle aus wechselndem Luftdruck. Ein Mikrofon wandelt diese Welle in ein wechselndes elektrisches Signal um, und dein Gerät verwandelt das Signal in Zahlen, damit es gespeichert werden kann.

## Abtastrate

Dazu misst das Gerät das Signal viele tausend Mal pro Sekunde. Jede Messung heißt Abtastwert, und die Zahl der Messungen pro Sekunde ist die Abtastrate, gemessen in Hertz (Hz) oder Kilohertz (kHz).

- 44,1 kHz, also 44.100 Abtastwerte pro Sekunde, ist die Rate von Audio-CDs.
- 48 kHz ist die übliche Rate für Video und für die meiste Audio-Hardware in Computern.

Eine Abtastrate kann Töne bis etwa zur Hälfte ihres eigenen Werts erfassen. Das menschliche Gehör reicht bis ungefähr 20 kHz, deshalb genügen Raten knapp über 40 kHz zum Zuhören.

## Bittiefe

Jeder Abtastwert wird als Zahl gespeichert, und die Bittiefe bestimmt, wie genau diese Zahl sein kann. 16-Bit-Audio, wie auf CDs, erlaubt 65.536 verschiedene Stufen pro Abtastwert. Mehr Bits bedeuten weniger Grundrauschen und mehr Abstand zwischen den leisesten und lautesten Tönen, was im Studio mehr zählt als bei einer Sprachnotiz.

## Kanäle

Mono hat einen Kanal, Stereo zwei. Eine Stereoaufnahme enthält doppelt so viele Daten wie eine gleich lange Monoaufnahme.

## Warum das die Dateigröße beeinflusst

Unkomprimiertes Audio wird schnell groß. Eine Minute Stereo mit 48 kHz und 16 Bit ergibt etwa 11,5 MB. Deshalb komprimieren die meisten Formate Audio, wie der nächste Artikel erklärt.

In Universal Recorder behält ein WAV-Download die Abtastrate, mit der deine Aufnahme dekodiert wurde. Diese hängt von der Audio-Hardware deines Geräts ab und beträgt meist 48 kHz. Gespeichert wird mit 16 Bit.`,
  },
  {
    id: 'audio-formats',
    title: 'Audio- und Videoformate erklärt',
    summary: 'WebM, MP3, WAV und MP4, und welches du wählen solltest.',
    group: 'Grundlagen',
    body: `Universal Recorder kann dir eine Aufnahme in mehreren Formaten geben. Sie unterscheiden sich in Größe, Qualität und darin, wo sie sich abspielen lassen.

## Komprimiert und unkomprimiert

Unkomprimiertes Audio bewahrt jeden Abtastwert genau so, wie er ist, und ist deshalb groß. Komprimierte Formate lassen mithilfe eines Codecs schwer hörbare Details weg, wodurch Dateien um ein Vielfaches kleiner werden. Das nennt man verlustbehaftete Kompression: Weggelassene Details lassen sich nicht zurückholen.

## Die Formate

- **WebM** ist das Format, in dem die meisten Browser Audio direkt aufnehmen, mit einem Codec namens Opus. Es ist das kleinste der drei. Opus klingt auch bei niedriger Bitrate sehr gut, besonders bei Sprache. Moderne Browser und viele Mediaplayer spielen es ab, manche ältere Software jedoch nicht.
- **MP3** ist das am weitesten unterstützte Audioformat überhaupt. Fast jedes Gerät, Autoradio und Schnittprogramm spielt es ab. Die App erzeugt es mit 128 kbit/s, einer guten Alltagsqualität, allerdings größer als WebM beim gleichen Klang.
- **WAV** ist unkomprimiertes 16-Bit-Audio. Es ist mit Abstand am größten, lässt sich aber in praktisch jedem Audio-Editor öffnen. Wähle es, wenn du die Aufnahme bearbeiten möchtest.

## Woher MP3 und WAV kommen

Dein Browser nimmt direkt nur in einem Format auf. Wenn du als MP3 oder WAV herunterlädst, dekodiert die App die Originalaufnahme und kodiert sie neu, auf deinem Gerät, im Moment des Herunterladens.

Daraus folgt zweierlei:
- Eine Umwandlung in WAV fügt keine Qualität hinzu, die die Originalaufnahme nicht hatte. Sie macht die Aufnahme leichter bearbeitbar, nicht besser.
- MP3 ist eine zweite verlustbehaftete Kompression zusätzlich zur ersten. Bei den meisten Sprachaufnahmen hörst du das nicht, doch das Original bleibt immer die getreueste Fassung.

## Bildschirm- und Webcam-Aufnahmen

Aufnahmen mit Video werden als Videodateien gespeichert. Wo der Browser es kann, ist das MP4 mit H.264-Video und AAC-Ton, das sich in den meisten Videoplayern und Präsentationsprogrammen abspielen lässt. Sonst ist die Aufnahme WebM. MP3 und WAV werden nur für Aufnahmen ohne Video angeboten.`,
  },
  {
    id: 'permissions',
    title: 'Berechtigungen für Mikrofon, Kamera und Bildschirm',
    summary: 'Warum dein Browser fragt und was zu tun ist, wenn du abgelehnt hast.',
    group: 'So funktioniert es',
    body: `Eine Website kann dein Mikrofon, deine Kamera oder deinen Bildschirm erst nutzen, wenn du es erlaubst. Dein Browser fragt dich beim ersten Mal, wenn Universal Recorder etwas davon braucht, und zeigt während der Nutzung einen Hinweis an.

## Was wann abgefragt wird

- **Mikrofon**: wenn du eine Aufnahme mit Mikrofon startest.
- **Kamera**: wenn du eine Aufnahme mit Webcam in der Vorschau ansiehst oder startest.
- **Bildschirm**: jedes Mal, wenn du deinen Bildschirm oder den Systemton in der Vorschau ansiehst oder aufnimmst, zeigt der Browser eine eigene Auswahl, in der du einen ganzen Bildschirm, ein Fenster oder einen einzelnen Tab wählst. Die App kann diese Wahl nicht für dich treffen.

Solange du Mikrofon oder Kamera nicht erlaubt hast, zeigen die Gerätelisten womöglich nur allgemeine Namen. Browser verraten die echten Namen deiner Geräte nur Websites, denen du die Berechtigung erteilt hast.

## Systemton aufnehmen

Systemton ist der Klang, den dein Computer gerade abspielt, etwa ein Anruf oder ein Video. In Chrome und Edge kommt er über die Bildschirmfreigabe: Setze vor dem Bestätigen das Häkchen für die Audiofreigabe. Firefox und Safari bieten in ihrer Bildschirmauswahl keinen Ton an, daher können sie dein Mikrofon aufnehmen, aber nicht den Systemton. Wenn du nur den Systemton anforderst, zeigt der Browser trotzdem die Bildschirmauswahl, weil er den Ton nur auf diesem Weg anbietet, doch die App behält das Bild nicht.

Auf Telefonen und Tablets bieten Browser keine Aufnahme von Bildschirm oder Systemton an, dort lässt sich also das Mikrofon aufnehmen.

## Wenn du abgelehnt hast

Hast du eine Berechtigung blockiert, merkt sich der Browser diese Entscheidung, und die App kann nicht erneut fragen. Um das zu ändern, öffne in deinem Browser die Website-Einstellungen, meist über das Symbol links neben der Webadresse, erlaube Mikrofon oder Kamera für diese Website und lade die Seite neu.

Auf einem Computer muss unter Umständen auch das Betriebssystem deinem Browser den Zugriff erlauben:
- **macOS**: Öffne die Systemeinstellungen, dann Datenschutz & Sicherheit, dann Mikrofon, Kamera oder Bildschirmaufnahme, und aktiviere deinen Browser.
- **Windows**: Öffne die Einstellungen, dann Datenschutz und Sicherheit, dann Mikrofon oder Kamera, und stelle sicher, dass Desktop-Apps Zugriff haben.`,
  },
  {
    id: 'how-recording-works',
    title: 'So läuft eine Aufnahme ab',
    summary: 'Was zwischen dem Druck auf Aufnahme und der fertigen Datei passiert.',
    group: 'So funktioniert es',
    body: `In Universal Recorder geschieht alles in deinem Browser, auf deinem Gerät.

## Auswählen, was aufgenommen wird

Du kannst vier Quellen beliebig kombinieren: dein Mikrofon, den Systemton, deinen Bildschirm und deine Webcam. Nimmst du mehr als eine Tonquelle auf, werden sie zu einer einzigen Tonspur gemischt.

Nimmst du Bildschirm und Webcam zusammen auf, wird das Kamerabild als kleines Bild-im-Bild über den Bildschirm gelegt. Du kannst Ecke, Größe und Form wählen oder es an die gewünschte Stelle ziehen. Mit der Webcam allein füllt das Kamerabild den ganzen Rahmen.

## Während der Aufnahme

Der eingebaute Rekorder deines Browsers erfasst die Quellen und kodiert sie fortlaufend. Du kannst pausieren und fortsetzen, mit einer Live-Pegelanzeige prüfen, ob das Mikrofon dich erfasst, und eine Vorschau jedes Videos sehen.

Lass den Tab geöffnet, bis du auf Stopp drückst. Wenn du die Seite schließt oder neu lädst, endet die Aufnahme. Passiert das oder stürzt der Browser ab, bietet dir derselbe Tab beim nächsten Öffnen von Recorder an, was bis auf die letzten paar Sekunden aufgenommen wurde. Ein neuer Tab tut das nicht, falls jemand anderes diesen Browser benutzt.

## Nach dem Stoppen

Die fertige Aufnahme wird im Speicher deines Browsers auf diesem Gerät abgelegt. Dort kannst du sie abspielen, umbenennen, herunterladen oder löschen. In deinem Download-Ordner ist sie erst, wenn du sie herunterlädst.

Ein Download als WebM, oder als MP4 bei einer Videoaufnahme, liefert dir die Datei genau so, wie sie aufgenommen wurde. Mit MP3 oder WAV wird sie in diesem Moment auf deinem Gerät umgewandelt.

## Tipps für eine bessere Aufnahme

- Wähle vor dem Start das richtige Mikrofon aus der Liste. Ein Headset oder ein Mikrofon nah am Mund klingt meist klarer als das eingebaute Mikrofon eines Laptops.
- Nimm ein paar Sekunden auf und hör sie dir an, bevor es um etwas Wichtiges geht.
- Wenn du Mikrofon und Systemton zusammen aufnimmst, trag Kopfhörer, damit das Mikrofon nicht zusätzlich den Ton deiner Lautsprecher aufnimmt.
- Bildschirmaufnahmen werden schnell groß. Reine Audioaufnahmen bleiben klein.`,
  },
  {
    id: 'where-recordings-are-kept',
    title: 'Wo deine Aufnahmen gespeichert werden',
    summary: 'In deinem Browser, auf diesem Gerät, bis du sie löschst.',
    group: 'Datenschutz und Sicherheit',
    body: `Wenn du eine Aufnahme beendest, wird sie im eigenen Speicher deines Browsers auf diesem Gerät abgelegt, mithilfe einer Funktion namens IndexedDB. Sie wird nirgendwohin hochgeladen.

## Was das bedeutet

- **Sie gehört zu diesem Browser auf diesem Gerät.** Eine Aufnahme, die du in Chrome auf deinem Laptop gemacht hast, erscheint nicht in einem anderen Browser, auf deinem Telefon oder auf einem anderen Computer.
- **Sie ist noch keine Datei in deinen Ordnern.** Um eine Kopie zu erhalten, die du versenden, bearbeiten oder sichern kannst, nutze die Download-Schaltfläche und wähle ein Format.
- **Das Löschen von Browserdaten entfernt sie.** Wenn du die gespeicherten Daten dieser Website löschst oder ein Aufräumprogramm das tut, verschwinden deine Aufnahmen mit. Private oder Inkognito-Fenster verwerfen ihren Speicher in der Regel beim Schließen.
- **Browser begrenzen den Speicher.** Jede Website darf einen Anteil deines freien Speicherplatzes nutzen, und lange Bildschirmaufnahmen können viel davon belegen.

## Löschen

Du kannst jede Aufnahme aus der Liste löschen oder **Delete all** (alle löschen) verwenden, das vorher eine Bestätigung verlangt. Da diese Aufnahmen nur auf deinem Gerät existieren, lässt sich eine gelöschte Aufnahme nicht wiederherstellen.

## Eine Kopie sicher aufbewahren

Der Browserspeicher ist praktisch, aber keine Sicherung. Lade alles, was dir wichtig ist, herunter und bewahre die Datei an einem sicheren Ort auf.`,
  },
  {
    id: 'what-leaves-your-device',
    title: 'Was dein Gerät verlässt',
    summary: 'Nichts, was du aufnimmst.',
    group: 'Datenschutz und Sicherheit',
    body: `Mikrofon, Kamera und Bildschirm werden von deinem eigenen Browser erfasst, aufgenommen und gespeichert. Nichts davon wird irgendwohin gesendet: kein Ton, kein Video, keine Vorschau und kein Bildschirmfoto.

Die App transkribiert oder analysiert deine Aufnahmen nicht und hat keine Spracherkennung.

## Wofür die App das Internet nutzt

- **Das Laden der App** sowie die Hinweise, was sich mit jedem Update geändert hat.

## Formate umwandeln

Auch die Umwandlung einer Aufnahme in MP3 oder WAV findet auf deinem Gerät statt. Sie läuft in der Seite, und dafür wird nichts hochgeladen.

## Selbst überprüfen

Dein Browser zeigt einen Hinweis an, sobald eine Website dein Mikrofon, deine Kamera oder deinen Bildschirm nutzt, und dort kannst du die Freigabe jederzeit beenden. Wenn du sichergehen möchtest, dass nichts gesendet wird, öffne die Entwicklertools deines Browsers, wechsle zum Tab Netzwerk und mach eine Aufnahme. Sie taucht dort nie auf.`,
  },
]

export default articles
