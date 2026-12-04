# Voz a texto

Transcribe audios y vídeos a texto y subtítulos con **Whisper**, directamente en el navegador.
No hay servidor: el modelo se ejecuta en tu equipo y **el audio nunca sale de él**.

**Pruébalo:** https://raulaoa.github.io/voz-a-texto/ · o con el ejemplo ya cargado: https://raulaoa.github.io/voz-a-texto/?demo=1

![Voz a texto transcribiendo el audio de ejemplo](docs/captura.png)

## Funcionalidades

- **Sube un archivo** (MP3, WAV, M4A, OGG, MP4, WEBM…), **graba con el micrófono** o usa el **audio de ejemplo**.
- **Tres modelos** para elegir entre velocidad y precisión: tiny (40 MB), base (75 MB) y small (240 MB). Se descargan una sola vez y quedan en la caché del navegador.
- **Idiomas**: español, inglés, gallego, catalán, euskera, portugués, francés o detección automática.
- **Usa la GPU con WebGPU** si el navegador lo permite y, si no, **WebAssembly** en la CPU, sin hacer nada.
- **Transcripción en directo**: el texto aparece fragmento a fragmento, con progreso, velocidad y tiempo restante.
- **Marcas de tiempo clicables**: saltan a ese punto del audio, y el fragmento que suena se resalta.
- **Texto editable** antes de exportar.
- **Exporta** a `.txt`, subtítulos `.srt` y `.vtt`, o copia el texto.

## Tecnologías

JavaScript sin framework ni compilación (módulos ES) · [Transformers.js](https://huggingface.co/docs/transformers.js) 4 · Whisper en ONNX · Web Workers · Web Audio API · MediaRecorder · WebGPU / WebAssembly · GitHub Actions · GitHub Pages

## Ejecutarlo en local

No hay nada que instalar. Solo hace falta servir la carpeta por HTTP, porque los módulos y el worker no funcionan abriendo el archivo directamente:

```bash
git clone https://github.com/RaulAOA/voz-a-texto.git
cd voz-a-texto
python -m http.server 8000
# abre http://localhost:8000
```

## Cómo probarlo

1. Pulsa **Probar con un audio de ejemplo**: es una conversación de 42 s en español con dos voces.
2. Pulsa **Transcribir**. La primera vez descarga el modelo.
3. Haz clic en las marcas de tiempo, corrige alguna palabra y exporta a `.srt`.

Atajos por URL: `?demo=1` carga y transcribe el ejemplo con el modelo rápido, y `?demo=1&modelo=base` lo hace con otro modelo.

Resultados con el ejemplo en un portátil, solo con la CPU (WebAssembly):

| Modelo | Descarga | Tiempo para 42 s de audio | Velocidad |
|---|---|---|---|
| tiny | 40 MB | 7 s | 5,4× tiempo real |
| base | 75 MB | 14 s | 3,0× tiempo real |

Son cifras solo con CPU; con WebGPU debería ir más rápido. Lo que se ve en la captura está transcrito con tiny.

### Tests

La lógica que no depende del navegador (formatos de subtítulos, corte del audio, limpieza del texto) tiene tests que se ejecutan en Node y en el navegador:

```bash
npm test                     # Node 18 o superior
# o abre http://localhost:8000/tests/run.html
```

## Configuración

No necesita claves ni variables de entorno. Los modelos se descargan del Hub de Hugging Face (`onnx-community/whisper-*`) la primera vez y luego funcionan sin conexión. Para cambiar de modelos o de versión de Transformers.js, edita `src/worker.js`.

## Estructura

```
index.html         interfaz
style.css          estilos (modo claro y oscuro)
src/app.js         carga del audio, grabación, progreso, resultado y exportación
src/worker.js      Web Worker con Transformers.js: carga Whisper y transcribe fragmentos
src/audio.js       decodificación a 16 kHz mono y corte en silencios
src/formats.js     TXT, SRT, VTT y utilidades de tiempo
public/ejemplo.wav audio de ejemplo (voces sintéticas)
tests/             tests de audio.js y formats.js (Node y navegador)
.github/workflows/ tests y despliegue en GitHub Pages
```

## Decisiones técnicas

- **Todo en el navegador.** Sin backend no hay costes, no hay límites de uso y la privacidad es total: sirve para reuniones, clases o entrevistas que no deberían subirse a ningún servicio.
- **Whisper en un Web Worker.** La inferencia es pesada; en un hilo aparte la interfaz sigue respondiendo y se puede mostrar el progreso.
- **Corte en silencios.** Whisper trabaja con ventanas de 30 s. El audio se divide en fragmentos de hasta 28 s y cada corte se hace en el instante más silencioso de sus últimos 4 s, para no partir palabras. Esto permite además mostrar el texto según se transcribe.
- **WebGPU con alternativa.** Se intenta la GPU (codificador en fp32 y decodificador en q4) y, si falla, se pasa a WebAssembly con el modelo cuantizado a 8 bits.
- **Sin compilación.** Módulos ES nativos y Transformers.js desde CDN: el repositorio es exactamente lo que se publica.
- **Audio de ejemplo propio.** Generado con voces sintéticas para no depender de grabaciones con derechos de autor.

## Licencia

MIT. Los modelos Whisper son de OpenAI (licencia MIT) y Transformers.js es de Hugging Face (Apache 2.0).
