// Formatos de salida: texto plano, subtítulos SRT y WebVTT. Funciones puras (se prueban en tests/).

/** Segundos → "HH:MM:SS,mmm" (SRT) o "HH:MM:SS.mmm" (VTT). */
export function formatTimestamp(seconds, separator = ",") {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const ms = totalMs % 1000;
  const totalS = Math.floor(totalMs / 1000);
  const s = totalS % 60;
  const m = Math.floor(totalS / 60) % 60;
  const h = Math.floor(totalS / 3600);
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(h)}:${p(m)}:${p(s)}${separator}${p(ms, 3)}`;
}

/** Segundos → "m:ss" o "h:mm:ss", para mostrar en pantalla. */
export function formatClock(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Quita espacios sobrantes y marcas que Whisper a veces devuelve en silencios. */
export function cleanText(text) {
  return String(text ?? "")
    .replace(/\[(?:música|music|blank_audio|silencio|inaudible)\]/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Deja solo segmentos con texto, ordenados y con fin ≥ inicio. */
export function normalizeSegments(segments) {
  return segments
    .map((s) => ({ start: Number(s.start) || 0, end: Number(s.end ?? s.start) || 0, text: cleanText(s.text) }))
    .filter((s) => s.text)
    .map((s) => ({ ...s, end: Math.max(s.end, s.start) }))
    .sort((a, b) => a.start - b.start);
}

export function toTXT(segments, { timestamps = false } = {}) {
  return normalizeSegments(segments)
    .map((s) => (timestamps ? `[${formatClock(s.start)}] ${s.text}` : s.text))
    .join(timestamps ? "\n" : " ")
    .trim() + "\n";
}

export function toSRT(segments) {
  return normalizeSegments(segments)
    .map((s, i) => `${i + 1}\n${formatTimestamp(s.start)} --> ${formatTimestamp(s.end)}\n${s.text}\n`)
    .join("\n");
}

export function toVTT(segments) {
  const body = normalizeSegments(segments)
    .map((s) => `${formatTimestamp(s.start, ".")} --> ${formatTimestamp(s.end, ".")}\n${s.text}\n`)
    .join("\n");
  return `WEBVTT\n\n${body}`;
}

/** Índice del segmento que suena en `time` (o -1). */
export function segmentAt(segments, time) {
  for (let i = segments.length - 1; i >= 0; i--) {
    if (time >= segments[i].start) return time <= segments[i].end + 0.5 ? i : -1;
  }
  return -1;
}
