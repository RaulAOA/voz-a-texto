// Web Worker: carga Whisper con Transformers.js y transcribe fragmentos sin bloquear la interfaz.
import { pipeline, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";

env.allowLocalModels = false; // los modelos vienen del Hub de Hugging Face y se guardan en la caché del navegador

let transcriber = null;
let loaded = { model: null, device: null };

const DTYPES = {
  webgpu: { encoder_model: "fp32", decoder_model_merged: "q4" },
  wasm: "q8",
};

async function load(model, device) {
  if (transcriber && loaded.model === model && loaded.device === device) return device;
  transcriber = null;
  const progress_callback = (p) => {
    if (p.status === "progress" || p.status === "initiate" || p.status === "done") {
      self.postMessage({ type: "download", file: p.file, loaded: p.loaded ?? 0, total: p.total ?? 0, status: p.status });
    }
  };
  try {
    transcriber = await pipeline("automatic-speech-recognition", model, { device, dtype: DTYPES[device], progress_callback });
  } catch (err) {
    if (device !== "webgpu") throw err;
    // Si WebGPU falla (drivers, memoria…), se sigue con WebAssembly en la CPU.
    self.postMessage({ type: "warning", message: `WebGPU no disponible (${err.message}); se usa la CPU.` });
    device = "wasm";
    transcriber = await pipeline("automatic-speech-recognition", model, { device, dtype: DTYPES.wasm, progress_callback });
  }
  loaded = { model, device };
  return device;
}

self.addEventListener("message", async ({ data }) => {
  try {
    if (data.type === "load") {
      const device = await load(data.model, data.device);
      self.postMessage({ type: "ready", device });
    } else if (data.type === "transcribe") {
      const options = { task: "transcribe", return_timestamps: true, chunk_length_s: 30 };
      if (data.language && data.language !== "auto") options.language = data.language;
      const output = await transcriber(data.audio, options);
      const duration = data.audio.length / 16000;
      const chunks = (output.chunks ?? [{ timestamp: [0, duration], text: output.text }]).map((c) => ({
        start: data.offset + (c.timestamp?.[0] ?? 0),
        end: data.offset + (c.timestamp?.[1] ?? duration),
        text: c.text,
      }));
      self.postMessage({ type: "result", id: data.id, chunks });
    }
  } catch (err) {
    self.postMessage({ type: "error", id: data.id, message: err?.message ?? String(err) });
  }
});
