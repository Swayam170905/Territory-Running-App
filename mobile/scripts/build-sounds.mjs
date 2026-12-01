// Sound pack for the three celebration moments. Zero dependencies: pure-maths PCM, written as WAV.
//
// Why WAV and not OGG Vorbis: a Vorbis encoder (MDCT, floor/residue coding, Ogg paging and CRC) is far too much
// to write from scratch for three short cues, and every encoder on npm would be a new dependency. WAV is decoded
// natively by the Android WebView (decodeAudioData), so we write 16-bit mono PCM at 16 kHz (Nyquist 8 kHz, more
// than the highest partial used below) and keep every file under 24 000 bytes (44-byte header + 2 bytes/sample).
//
// Notation: fs = 16 000 Hz sample rate, T = duration, t = k / fs for sample k, rc(x) = raised cosine 0.5 - 0.5 cos(pi x).
// Every cue is deterministic (seeded noise), so rebuilding produces byte-identical files.
//
// whoosh (T = 0.55 s): band-passed white noise whose centre frequency sweeps up then down, like air passing.
//   noise   n[k] = mulberry32(seed 0x7e57)   uniform in [-1, 1]
//   centre  fc(t) = 250 * 9.6^u(t),  u(t) = sin(pi t / T)            (250 Hz -> 2400 Hz -> 250 Hz)
//   filter  Chamberlin state-variable band-pass, F = 2 sin(pi fc / fs), damping q = 0.7 (Q ~ 1.4):
//           low += F band;  high = n - low - q band;  band += F high;  y = band
//   gain    e(t) = sin^2(pi (t / T)^0.75)                            (peaks early, ~0.4 T, then trails off)
//
// chime (T = 0.72 s): two struck bell notes a fifth apart (C6 then G6), inharmonic partials with their own decay.
//   strike(f, t0, a) = a * sum_i A_i sin(2 pi r_i f (t - t0)) exp(-(t - t0) / tau_i)   for t >= t0, with a 3 ms linear attack
//   r = [1, 2, 2.76], A = [1, 0.45, 0.25], tau = [0.30, 0.16, 0.09] s  (highest partial 2.76 * 1568 = 4328 Hz < 8 kHz)
//   y = strike(1046.50, 0, 1) + strike(1567.98, 0.11, 0.8)
//
// swell (T = 0.74 s): a C-major chord that grows then settles, slightly detuned pairs for a soft chorus.
//   for f in [261.63, 329.63, 392.00, 523.25]:  v_f = sum_{d in {-1,+1}} [sin(2 pi f (1 + 0.0035 d) t) + 0.25 sin(4 pi f (1 + 0.0035 d) t)]
//   e(t) = sin^2(pi/2 * t / ta) for t < ta = 0.55 T, then cos^2(pi/2 * (t - ta) / (T - ta))
//   y = e(t) * sum_f v_f
//
// All cues: 4 ms raised-cosine fade at both ends (no clicks), then peak-normalised to 0.7 (about -3 dBFS),
// quantised to signed 16-bit little-endian.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import console from 'node:console';

export const SAMPLE_RATE = 16000;
export const MAX_BYTES = 24000;
export const PEAK = 0.7;
const TAU = 2 * Math.PI;
const rc = x => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)));

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 * 2 - 1;
  };
}

const samples = seconds => Math.round(seconds * SAMPLE_RATE);

export function whoosh(T = 0.55) {
  const n = samples(T), out = new Float64Array(n), noise = mulberry32(0x7e57), q = 0.7;
  let low = 0, band = 0;
  for (let k = 0; k < n; k++) {
    const t = k / SAMPLE_RATE, u = Math.sin(Math.PI * t / T), fc = 250 * 9.6 ** u, F = 2 * Math.sin(Math.PI * fc / SAMPLE_RATE);
    low += F * band; const high = noise() - low - q * band; band += F * high;
    out[k] = band * Math.sin(Math.PI * (t / T) ** 0.75) ** 2;
  }
  return out;
}

export function chime(T = 0.72) {
  const n = samples(T), out = new Float64Array(n), r = [1, 2, 2.76], A = [1, 0.45, 0.25], tau = [0.30, 0.16, 0.09];
  const strike = (f, t0, a, t) => {
    const s = t - t0; if (s < 0) return 0;
    let v = 0; for (let i = 0; i < r.length; i++) v += A[i] * Math.sin(TAU * r[i] * f * s) * Math.exp(-s / tau[i]);
    return a * v * Math.min(1, s / 0.003);
  };
  for (let k = 0; k < n; k++) { const t = k / SAMPLE_RATE; out[k] = strike(1046.5, 0, 1, t) + strike(1567.98, 0.11, 0.8, t); }
  return out;
}

export function swell(T = 0.74) {
  const n = samples(T), out = new Float64Array(n), ta = 0.55 * T, chord = [261.63, 329.63, 392.0, 523.25];
  for (let k = 0; k < n; k++) {
    const t = k / SAMPLE_RATE;
    let v = 0;
    for (const f of chord) for (const d of [-1, 1]) { const g = f * (1 + 0.0035 * d); v += Math.sin(TAU * g * t) + 0.25 * Math.sin(2 * TAU * g * t); }
    const e = t < ta ? Math.sin(Math.PI / 2 * t / ta) ** 2 : Math.cos(Math.PI / 2 * (t - ta) / (T - ta)) ** 2;
    out[k] = v * e;
  }
  return out;
}

// 4 ms raised-cosine fades, then scale so the loudest sample is PEAK.
export function finish(signal) {
  const fade = samples(0.004), n = signal.length, out = Float64Array.from(signal);
  for (let k = 0; k < Math.min(fade, n); k++) { const g = rc(k / fade); out[k] *= g; out[n - 1 - k] *= g; }
  let peak = 0; for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak > 0) for (let k = 0; k < n; k++) out[k] *= PEAK / peak;
  return out;
}

export function wav(signal, rate = SAMPLE_RATE) {
  const data = signal.length * 2, buf = Buffer.alloc(44 + data);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + data, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(data, 40);
  for (let k = 0; k < signal.length; k++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(signal[k] * 32767))), 44 + 2 * k);
  return buf;
}

export const CUES = { whoosh, chime, swell };

// Writes every cue to dir and returns [{name, file, bytes, seconds}]. Throws if any file breaks the size or length cap.
export function buildSounds(dir = fileURLToPath(new URL('../public/sounds/', import.meta.url))) {
  mkdirSync(dir, { recursive: true });
  return Object.entries(CUES).map(([name, make]) => {
    const signal = finish(make()), bytes = wav(signal), seconds = signal.length / SAMPLE_RATE;
    if (bytes.length >= MAX_BYTES || seconds >= 1) throw new Error(`${name}.wav is ${bytes.length} bytes / ${seconds}s; the cap is ${MAX_BYTES} bytes and 1 s.`);
    const file = `${dir.replace(/\/?$/, '/')}${name}.wav`;
    writeFileSync(file, bytes);
    return { name, file, bytes: bytes.length, seconds };
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const s of buildSounds(process.argv[2])) console.log(`sounds: ${s.name}.wav ${s.bytes} bytes, ${s.seconds.toFixed(2)} s`);
}
