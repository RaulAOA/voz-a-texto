// Preparación del audio: decodificar a 16 kHz mono y trocear en fragmentos que acaben en silencio.

export const SAMPLE_RATE = 16000; // lo que espera Whisper

/** Mezcla varios canales en uno (media). */
export function mixToMono(channels) {
  if (channels.length === 1) return channels[0];
  const out = new Float32Array(channels[0].length);
  for (const ch of channels) for (let i = 0; i < out.length; i++) out[i] += ch[i] / channels.length;
  return out;
}

/** Energía (RMS) de samples[from, to). */
export function rms(samples, from, to) {
  let sum = 0;
  const end = Math.min(to, samples.length);
  for (let i = from; i < end; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / Math.max(1, end - from));
}

/**
 * Divide el audio en fragmentos de como mucho `maxSeconds`. Cada corte se hace en el
 * momento más silencioso de los últimos `searchSeconds` del fragmento, para no partir
 * palabras por la mitad. Devuelve [{start, end}] en muestras.
 */
export function splitAtSilence(samples, sampleRate = SAMPLE_RATE, { maxSeconds = 28, searchSeconds = 4, windowMs = 40 } = {}) {
  const max = Math.floor(maxSeconds * sampleRate);
  const search = Math.floor(searchSeconds * sampleRate);
  const win = Math.max(1, Math.floor((windowMs / 1000) * sampleRate));
  const parts = [];
  let start = 0;
  while (samples.length - start > max) {
    let cut = start + max;
    let best = Infinity;
    for (let pos = start + max - search; pos + win <= start + max; pos += win) {
      const energy = rms(samples, pos, pos + win);
      if (energy < best) {
        best = energy;
        cut = pos + Math.floor(win / 2);
      }
    }
    parts.push({ start, end: cut });
    start = cut;
  }
  if (samples.length > start) parts.push({ start, end: samples.length });
  return parts;
}

/** Decodifica un archivo de audio o vídeo a Float32Array mono a 16 kHz (solo navegador). */
export async function decodeToMono16k(arrayBuffer) {
  const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
  try {
    const buffer = await ctx.decodeAudioData(arrayBuffer);
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
    return mixToMono(channels);
  } finally {
    ctx.close();
  }
}
