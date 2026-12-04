// Tests de la lógica pura. Se ejecutan en Node (tests/run-node.mjs, en CI) y en el navegador (tests/run.html).
import { mixToMono, rms, splitAtSilence } from "../src/audio.js";
import { cleanText, formatClock, formatTimestamp, normalizeSegments, segmentAt, toSRT, toTXT, toVTT } from "../src/formats.js";

export const tests = [];
const test = (name, fn) => tests.push({ name, fn });

function eq(actual, expected, label = "") {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${label} esperado ${e}, obtenido ${a}`);
}
function ok(cond, label) {
  if (!cond) throw new Error(label);
}

const SEGMENTS = [
  { start: 4.2, end: 7.95, text: " Y segundo   fragmento. " },
  { start: 0, end: 4.2, text: "Hola y bienvenidos." },
  { start: 8, end: 8, text: " [BLANK_AUDIO] " },
];

// ---------- formatos ----------

test("formatTimestamp para SRT y VTT", () => {
  eq(formatTimestamp(0), "00:00:00,000");
  eq(formatTimestamp(62.3456), "00:01:02,346");
  eq(formatTimestamp(3725.5, "."), "01:02:05.500");
  eq(formatTimestamp(-3), "00:00:00,000");
});

test("formatClock corto y con horas", () => {
  eq(formatClock(5), "0:05");
  eq(formatClock(125.9), "2:05");
  eq(formatClock(3725), "1:02:05");
});

test("cleanText quita marcas de silencio y espacios", () => {
  eq(cleanText("  hola   [BLANK_AUDIO]  mundo "), "hola mundo");
  eq(cleanText("[Música]"), "");
  eq(cleanText(undefined), "");
});

test("normalizeSegments ordena, limpia y descarta vacíos", () => {
  const n = normalizeSegments(SEGMENTS);
  eq(n.map((s) => s.text), ["Hola y bienvenidos.", "Y segundo fragmento."]);
  eq(n[0].start, 0);
});

test("normalizeSegments corrige fines anteriores al inicio", () => {
  eq(normalizeSegments([{ start: 5, end: 2, text: "x" }])[0].end, 5);
});

test("toSRT numera y usa coma en los milisegundos", () => {
  eq(toSRT(SEGMENTS), "1\n00:00:00,000 --> 00:00:04,200\nHola y bienvenidos.\n\n2\n00:00:04,200 --> 00:00:07,950\nY segundo fragmento.\n");
});

test("toVTT empieza con la cabecera y usa punto", () => {
  const vtt = toVTT(SEGMENTS);
  ok(vtt.startsWith("WEBVTT\n\n00:00:00.000 --> 00:00:04.200\n"), "cabecera o primera línea incorrecta");
});

test("toTXT junta el texto o lo pone con marcas de tiempo", () => {
  eq(toTXT(SEGMENTS), "Hola y bienvenidos. Y segundo fragmento.\n");
  eq(toTXT(SEGMENTS, { timestamps: true }), "[0:00] Hola y bienvenidos.\n[0:04] Y segundo fragmento.\n");
});

test("segmentAt encuentra el segmento que suena", () => {
  const n = normalizeSegments(SEGMENTS);
  eq(segmentAt(n, 1), 0);
  eq(segmentAt(n, 5), 1);
  eq(segmentAt(n, 30), -1);
});

// ---------- audio ----------

function tone(seconds, sr, amplitude = 0.5) {
  const out = new Float32Array(Math.round(seconds * sr));
  for (let i = 0; i < out.length; i++) out[i] = amplitude * Math.sin((2 * Math.PI * 220 * i) / sr);
  return out;
}

function concat(...arrays) {
  const out = new Float32Array(arrays.reduce((s, a) => s + a.length, 0));
  let o = 0;
  for (const a of arrays) { out.set(a, o); o += a.length; }
  return out;
}

test("mixToMono hace la media de los canales", () => {
  eq(Array.from(mixToMono([new Float32Array([1, 0]), new Float32Array([0, 1])])), [0.5, 0.5]);
});

test("rms de un silencio es 0", () => {
  eq(rms(new Float32Array(100), 0, 100), 0);
});

test("splitAtSilence no corta un audio corto", () => {
  const sr = 1000;
  eq(splitAtSilence(tone(10, sr), sr), [{ start: 0, end: 10000 }]);
});

test("splitAtSilence corta en el silencio, no a mitad de una palabra", () => {
  const sr = 1000;
  // 26 s de voz, 1 s de silencio y 20 s más de voz: el corte debe caer en ese silencio
  const audio = concat(tone(26, sr), new Float32Array(sr), tone(20, sr));
  const parts = splitAtSilence(audio, sr, { maxSeconds: 28, searchSeconds: 4, windowMs: 40 });
  eq(parts.length, 2);
  ok(parts[0].end >= 26000 && parts[0].end <= 27000, `corte en ${parts[0].end}, fuera del silencio`);
  eq(parts[1].end, audio.length);
});

test("splitAtSilence cubre todo el audio sin huecos ni solapes", () => {
  const sr = 1000;
  const audio = tone(200, sr);
  const parts = splitAtSilence(audio, sr);
  eq(parts[0].start, 0);
  eq(parts[parts.length - 1].end, audio.length);
  for (let i = 1; i < parts.length; i++) eq(parts[i].start, parts[i - 1].end, `parte ${i}`);
  ok(parts.every((p) => p.end - p.start <= 28 * sr), "alguna parte supera los 28 s");
});

export function runAll() {
  const results = [];
  for (const t of tests) {
    try {
      t.fn();
      results.push({ name: t.name, ok: true });
    } catch (e) {
      results.push({ name: t.name, ok: false, error: e.message });
    }
  }
  return results;
}
