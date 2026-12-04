// Interfaz: carga del audio, comunicación con el worker de Whisper y exportación.
import { SAMPLE_RATE, decodeToMono16k, splitAtSilence } from "./audio.js";
import { formatClock, normalizeSegments, segmentAt, toSRT, toTXT, toVTT } from "./formats.js";

const $ = (id) => document.getElementById(id);
const state = { audio: null, name: "audio", segments: [], device: "wasm", busy: false, recorder: null };

/* ---------- worker ---------- */

const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
const pending = new Map();
let nextId = 0;
let onDownload = () => {};
let onReady = null;

worker.addEventListener("message", ({ data }) => {
  if (data.type === "download") onDownload(data);
  else if (data.type === "warning") showWarning(data.message);
  else if (data.type === "ready") onReady?.resolve(data.device);
  else if (data.type === "result") pending.get(data.id)?.resolve(data.chunks);
  else if (data.type === "error") {
    if (pending.has(data.id)) pending.get(data.id).reject(new Error(data.message));
    else onReady?.reject(new Error(data.message));
  }
  if (data.id !== undefined && (data.type === "result" || data.type === "error")) pending.delete(data.id);
});

function loadModel(model, device) {
  return new Promise((resolve, reject) => {
    onReady = { resolve, reject };
    worker.postMessage({ type: "load", model, device });
  });
}

function transcribePart(samples, offset, language) {
  const id = nextId++;
  const copy = samples.slice(); // copia propia para poder transferirla al worker
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ type: "transcribe", id, audio: copy, offset, language }, [copy.buffer]);
  });
}

/* ---------- aceleración ---------- */

async function detectDevice() {
  try {
    if (navigator.gpu && (await navigator.gpu.requestAdapter())) return "webgpu";
  } catch { /* sin WebGPU */ }
  return "wasm";
}

function showDevice(device) {
  $("device-badge").textContent = device === "webgpu" ? "⚡ Acelerado con la GPU (WebGPU)" : "🧮 En la CPU (WebAssembly)";
}

/* ---------- carga del audio ---------- */

async function loadAudio(arrayBuffer, name, blob) {
  try {
    showWarning("");
    const audio = await decodeToMono16k(arrayBuffer.slice(0));
    if (!audio.length) throw new Error("el archivo no tiene audio");
    state.audio = audio;
    state.name = name.replace(/\.[^.]+$/, "") || "audio";
    $("audio-name").textContent = name;
    $("audio-meta").textContent = `${formatClock(audio.length / SAMPLE_RATE)} · listo para transcribir`;
    const player = $("player");
    if (player.dataset.url) URL.revokeObjectURL(player.dataset.url);
    player.dataset.url = URL.createObjectURL(blob);
    player.src = player.dataset.url;
    $("loaded").hidden = false;
    $("go").disabled = false;
  } catch (err) {
    showWarning(`No se ha podido leer el audio (${err.message}). Prueba con otro formato, como MP3 o WAV.`);
  }
}

async function loadFile(file) {
  if (!file) return;
  await loadAudio(await file.arrayBuffer(), file.name, file);
}

async function loadSample() {
  const res = await fetch(new URL("../public/ejemplo.wav", import.meta.url));
  const blob = await res.blob();
  await loadAudio(await blob.arrayBuffer(), "ejemplo.wav", blob);
}

async function toggleRecording() {
  const btn = $("record");
  if (state.recorder) {
    state.recorder.stop();
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    showWarning("No hay permiso para usar el micrófono. Puedes subir un archivo en su lugar.");
    return;
  }
  const chunks = [];
  const recorder = new MediaRecorder(stream);
  recorder.addEventListener("dataavailable", (e) => chunks.push(e.data));
  recorder.addEventListener("stop", async () => {
    stream.getTracks().forEach((t) => t.stop());
    state.recorder = null;
    btn.textContent = "🎙 Grabar con el micrófono";
    btn.classList.remove("rec");
    const blob = new Blob(chunks, { type: recorder.mimeType });
    const stamp = new Date().toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }).replace(/[/:, ]+/g, "-");
    await loadAudio(await blob.arrayBuffer(), `grabacion-${stamp}.webm`, blob);
  });
  recorder.start();
  state.recorder = recorder;
  btn.textContent = "⏹ Parar la grabación";
  btn.classList.add("rec");
}

/* ---------- transcripción ---------- */

function setProgress(text, fraction, stats = "") {
  $("progress").hidden = false;
  $("progress-text").textContent = text;
  $("progress-pct").textContent = fraction == null ? "" : `${Math.round(fraction * 100)} %`;
  $("bar").style.width = `${Math.round((fraction ?? 0) * 100)}%`;
  $("stats").textContent = stats;
}

function showWarning(message) {
  $("warn").hidden = !message;
  $("warn").textContent = message;
}

async function transcribe() {
  if (!state.audio || state.busy) return;
  state.busy = true;
  document.body.dataset.status = "working";
  $("go").disabled = true;
  showWarning("");
  state.segments = [];
  renderSegments([]);
  $("result-card").hidden = false;

  const model = $("model").value;
  const language = $("language").value;
  const files = new Map();
  onDownload = (d) => {
    files.set(d.file, { loaded: d.status === "done" ? (files.get(d.file)?.total ?? d.total) : d.loaded, total: d.total || files.get(d.file)?.total || 0 });
    const loaded = [...files.values()].reduce((s, f) => s + f.loaded, 0);
    const total = [...files.values()].reduce((s, f) => s + f.total, 0);
    if (total > 1e6) setProgress("Descargando el modelo (solo la primera vez)…", loaded / total, `${(loaded / 1e6).toFixed(0)} / ${(total / 1e6).toFixed(0)} MB`);
  };

  try {
    setProgress("Preparando el modelo…", null);
    state.device = await loadModel(model, state.device);
    showDevice(state.device);

    const parts = splitAtSilence(state.audio, SAMPLE_RATE);
    const totalSeconds = state.audio.length / SAMPLE_RATE;
    const started = performance.now();
    let done = 0;
    for (const [i, part] of parts.entries()) {
      const pendingStart = part.start / SAMPLE_RATE;
      renderSegments(state.segments, { pendingFrom: pendingStart });
      setProgress(`Transcribiendo fragmento ${i + 1} de ${parts.length}…`, done / totalSeconds, statsText(done, started, totalSeconds));
      const chunks = await transcribePart(state.audio.subarray(part.start, part.end), pendingStart, language);
      state.segments = normalizeSegments([...state.segments, ...chunks]);
      done = part.end / SAMPLE_RATE;
      renderSegments(state.segments);
    }
    setProgress("Transcripción terminada", 1, statsText(totalSeconds, started, totalSeconds, true));
    document.body.dataset.status = "done";
  } catch (err) {
    showWarning(`Algo ha fallado: ${err.message}`);
    document.body.dataset.status = "error";
  } finally {
    state.busy = false;
    $("go").disabled = false;
  }
}

function statsText(doneSeconds, started, totalSeconds, finished = false) {
  const elapsed = (performance.now() - started) / 1000;
  if (!doneSeconds) return `${formatClock(totalSeconds)} de audio`;
  const speed = doneSeconds / elapsed;
  const eta = (totalSeconds - doneSeconds) / speed;
  return finished
    ? `${formatClock(totalSeconds)} de audio en ${formatClock(elapsed)} · ${speed.toFixed(1)}× tiempo real`
    : `${speed.toFixed(1)}× tiempo real · quedan unos ${formatClock(eta)}`;
}

/* ---------- resultado ---------- */

function renderSegments(segments, { pendingFrom = null } = {}) {
  const list = $("segments");
  const items = segments.map((seg, i) => {
    const li = document.createElement("li");
    li.className = "seg";
    li.dataset.index = i;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = formatClock(seg.start);
    btn.title = "Escuchar desde aquí";
    btn.addEventListener("click", () => {
      const player = $("player");
      player.currentTime = seg.start;
      player.play();
    });
    const p = document.createElement("p");
    p.contentEditable = "plaintext-only";
    p.spellcheck = true;
    p.textContent = seg.text;
    p.addEventListener("input", () => { state.segments[i].text = p.textContent; });
    li.append(btn, p);
    return li;
  });
  if (pendingFrom != null) {
    const li = document.createElement("li");
    li.className = "seg pending";
    li.innerHTML = `<button type="button" disabled>${formatClock(pendingFrom)}</button><p>Escuchando…</p>`;
    items.push(li);
  }
  list.replaceChildren(...items);
}

function download(ext) {
  const content = { txt: toTXT, srt: toSRT, vtt: toVTT }[ext](state.segments);
  const type = ext === "vtt" ? "text/vtt" : "text/plain";
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${state.name}.${ext}` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText() {
  const btn = $("copy");
  try {
    await navigator.clipboard.writeText(toTXT(state.segments));
    btn.textContent = "¡Copiado!";
  } catch {
    btn.textContent = "No se pudo copiar";
  }
  setTimeout(() => (btn.textContent = "Copiar texto"), 1800);
}

/* ---------- eventos ---------- */

function init() {
  detectDevice().then((d) => { state.device = d; showDevice(d); });

  $("file").addEventListener("change", (e) => loadFile(e.target.files[0]));
  const drop = $("drop");
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); loadFile(e.dataTransfer.files[0]); });
  $("record").addEventListener("click", toggleRecording);
  $("sample").addEventListener("click", loadSample);
  $("go").addEventListener("click", transcribe);
  $("copy").addEventListener("click", copyText);
  document.querySelectorAll("[data-export]").forEach((b) => b.addEventListener("click", () => download(b.dataset.export)));

  $("player").addEventListener("timeupdate", () => {
    const i = segmentAt(state.segments, $("player").currentTime);
    document.querySelectorAll(".seg").forEach((li) => li.classList.toggle("playing", Number(li.dataset.index) === i));
  });

  // ?demo=1 carga el ejemplo y lo transcribe (por defecto con el modelo rápido; ?demo=1&modelo=base para otro)
  const params = new URLSearchParams(location.search);
  if (params.get("demo") === "1") {
    const size = ["tiny", "base", "small"].includes(params.get("modelo")) ? params.get("modelo") : "tiny";
    $("model").value = `onnx-community/whisper-${size}`;
    loadSample().then(transcribe);
  }
}

init();
