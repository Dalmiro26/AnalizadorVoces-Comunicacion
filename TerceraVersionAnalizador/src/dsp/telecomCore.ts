/**
 * @license
 * DSP-LAB Telecom Core v2.4
 * Motor Matemático de Procesamiento Digital de Señales (DSP) y Teoría de Telecomunicaciones.
 * 
 * Implementa:
 * - Algoritmo FFT Cooley-Tukey Radix-2 en tiempo y frecuencia.
 * - Ventaneo temporal Hamming para reducción de fuga espectral (Spectral Leakage).
 * - Detección de Frecuencia Fundamental (f0) por autocorrelación normalizada (YIN-like).
 * - Clasificación acústica de voz humana (Barítono, Tenor, Mezzo, Soprano, Infantil).
 * - Cálculo de Potencia RMS y conversión a dBFS (Decibels relative to Full Scale).
 * - Modelo físico de canal: Atenuación por distancia (alfa dB/km) y Ruido Blanco Gaussiano Aditivo (AWGN).
 * - Filtro pasabanda IIR Butterworth de 4to/6to orden para canal telefónico PSTN (300 Hz - 3400 Hz).
 * - Teorema de Capacidad de Canal de Shannon-Hartley: C = B * log2(1 + SNR).
 */

export interface FFTResult {
  magnitudes: Float32Array; // Magnitud espectral |X[k]| normalizada
  magnitudesDb: Float32Array; // Magnitud en escala logarítmica dBFS
  frequencies: Float32Array; // Vector de frecuencias en Hertz
  peakIndex: number;
  peakFreq: number;
  peakMagnitude: number;
}

export interface VoiceClassification {
  category: string;
  timbre: string;
  confidence: number;
  description: string;
}

export interface ChannelMetrics {
  f0: number; // Frecuencia fundamental en Hz
  periodT0: number; // Periodo fundamental en ms (T0 = 1 / f0)
  classification: VoiceClassification;
  effectiveBandwidth: number; // Ancho de banda eficaz B en Hz
  bwInf: number; // Frecuencia de corte inferior efectiva
  bwSup: number; // Frecuencia de corte superior efectiva
  rms: number; // Valor eficaz (Root Mean Square)
  dbfs: number; // Potencia en dBFS
  attenuationDb: number; // Atenuación acumulada en dB
  linearGain: number; // Factor de ganancia lineal (k = 10^(-A/20))
  noiseSigma: number; // Desviación estándar del ruido gaussiano
  inputSnrDb: number; // SNR de entrada estimada
  outputSnrDb: number; // SNR a la salida del canal
  shannonCapacityKbps: number; // Capacidad teórica C en Kbps (Shannon-Hartley)
  spectralEfficiency: number; // Eficiencia espectral C / B (bits/s/Hz)
  pesqScore: number; // Estimación perceptual de calidad objetiva (1.0 - 4.5)
}

/**
 * Aplica la ventana de Hamming sobre un bloque de muestras temporales.
 * w(n) = 0.54 - 0.46 * cos(2 * pi * n / (N - 1))
 * Reduce la discontinuidad en los extremos de la ventana temporal,
 * minimizando los lóbulos laterales de fuga espectral (Spectral Leakage).
 */
export function applyHammingWindow(buffer: Float32Array): Float32Array {
  const N = buffer.length;
  const windowed = new Float32Array(N);
  const factor = (2 * Math.PI) / (N - 1);
  for (let n = 0; n < N; n++) {
    const w = 0.54 - 0.46 * Math.cos(factor * n);
    windowed[n] = buffer[n] * w;
  }
  return windowed;
}

// Tablas precalculadas para aceleración de FFT hasta N=4096 puntos
interface FFTLookupTable {
  bitRev: Uint16Array;
  twiddleR: Float32Array;
  twiddleI: Float32Array;
  windowHamming: Float32Array;
}
const fftLookupCache = new Map<number, FFTLookupTable>();

function getFFTLookup(N: number): FFTLookupTable {
  let lookup = fftLookupCache.get(N);
  if (lookup) return lookup;

  const bitRev = new Uint16Array(N);
  let j = 0;
  for (let i = 0; i < N - 1; i++) {
    bitRev[i] = j;
    let k = N >> 1;
    while (k <= j) {
      j -= k;
      k >>= 1;
    }
    j += k;
  }
  bitRev[N - 1] = j;

  const halfN = N >> 1;
  const twiddleR = new Float32Array(halfN);
  const twiddleI = new Float32Array(halfN);
  for (let k = 0; k < halfN; k++) {
    const angle = (-2 * Math.PI * k) / N;
    twiddleR[k] = Math.cos(angle);
    twiddleI[k] = Math.sin(angle);
  }

  const windowHamming = new Float32Array(N);
  const factor = (2 * Math.PI) / (N - 1);
  for (let n = 0; n < N; n++) {
    windowHamming[n] = 0.54 - 0.46 * Math.cos(factor * n);
  }

  lookup = { bitRev, twiddleR, twiddleI, windowHamming };
  fftLookupCache.set(N, lookup);
  return lookup;
}

/**
 * Algoritmo Cooley-Tukey Radix-2 para cálculo rápido de la FFT (Transformada Rápida de Fourier).
 * Convierte la señal de N puntos del Dominio del Tiempo x[n] al Dominio de la Frecuencia X[k].
 * Complejidad: O(N log N) en lugar del O(N^2) de la DFT directa.
 * Requiere que N sea potencia de 2.
 */
export function computeFFT(signal: Float32Array, sampleRate: number): FFTResult {
  // Asegurar que el tamaño sea potencia de 2 (máximo 4096 para rendimiento 60 FPS)
  const maxN = Math.min(signal.length, 4096);
  const N = 1 << Math.floor(Math.log2(maxN));
  if (N <= 0) {
    return {
      magnitudes: new Float32Array(0),
      magnitudesDb: new Float32Array(0),
      frequencies: new Float32Array(0),
      peakIndex: 0,
      peakFreq: 0,
      peakMagnitude: 0,
    };
  }

  const lookup = getFFTLookup(N);
  const real = new Float32Array(N);
  const imag = new Float32Array(N);

  // Copiar, ventanear con Hamming y ordenar por inversión de bits en un solo paso
  const win = lookup.windowHamming;
  const bitRev = lookup.bitRev;
  for (let i = 0; i < N; i++) {
    const targetIdx = bitRev[i];
    real[targetIdx] = signal[i] * win[i];
  }

  // Iteraciones Radix-2 Cooley-Tukey con mariposas (Decimation in Time)
  for (let len = 2; len <= N; len <<= 1) {
    const halfLen = len >> 1;
    const stepTwiddle = N / len;

    for (let i = 0; i < N; i += len) {
      for (let k = 0; k < halfLen; k++) {
        const twiddleIdx = k * stepTwiddle;
        const wR = lookup.twiddleR[twiddleIdx];
        const wI = lookup.twiddleI[twiddleIdx];

        const idxEven = i + k;
        const idxOdd = idxEven + halfLen;

        const uR = real[idxEven];
        const uI = imag[idxEven];
        const vR = real[idxOdd] * wR - imag[idxOdd] * wI;
        const vI = real[idxOdd] * wI + imag[idxOdd] * wR;

        real[idxEven] = uR + vR;
        imag[idxEven] = uI + vI;
        real[idxOdd] = uR - vR;
        imag[idxOdd] = uI - vI;
      }
    }
  }

  // Teorema de Nyquist: espectro unilateral de 0 a Fs/2 (N/2 primeros bins)
  const halfN = N >> 1;
  const magnitudes = new Float32Array(halfN);
  const magnitudesDb = new Float32Array(halfN);
  const frequencies = new Float32Array(halfN);

  const freqStep = sampleRate / N;
  let maxMag = 0;
  let peakIdx = 1;
  const twoOverN = 2.0 / N;

  for (let k = 0; k < halfN; k++) {
    frequencies[k] = k * freqStep;
    // Normalización de energía FFT: magnitud = 2 * sqrt(R^2 + I^2) / N
    const mag = Math.hypot(real[k], imag[k]) * twoOverN;
    magnitudes[k] = mag;

    // Magnitud logarítmica en dBFS relativa a 1.0 (evitando log(0))
    const db = 20 * Math.log10(Math.max(mag, 1e-6));
    magnitudesDb[k] = db;

    // Descartar componente continua DC (k = 0) para el pico fundamental
    if (k > 1 && mag > maxMag && frequencies[k] <= 4500) {
      maxMag = mag;
      peakIdx = k;
    }
  }

  return {
    magnitudes,
    magnitudesDb,
    frequencies,
    peakIndex: peakIdx,
    peakFreq: frequencies[peakIdx],
    peakMagnitude: maxMag,
  };
}

/**
 * Estimación de la Frecuencia Fundamental (f0) mediante Autocorrelación Normalizada (ACF)
 * con interpolación parabólica. Especialmente robusta para la voz humana.
 * Rango típico de voz humana: 60 Hz a 500 Hz.
 */
export function detectFundamentalFrequency(
  buffer: Float32Array,
  sampleRate: number
): { f0: number; confidence: number } {
  const minFreq = 65; // Límite inferior de voz humana
  const maxFreq = 500; // Límite superior de voz humana
  const minLag = Math.floor(sampleRate / maxFreq);
  const maxLag = Math.floor(sampleRate / minFreq);

  const N = Math.min(buffer.length, 4096);
  if (N <= maxLag * 2) {
    return { f0: 120, confidence: 0.5 };
  }

  // Cálculo de autocorrelación r(lag) = sum(x[n] * x[n + lag])
  let maxCorr = -1;
  let bestLag = -1;

  // Energía de referencia para normalizar
  let energy0 = 0;
  for (let i = 0; i < N - maxLag; i++) {
    energy0 += buffer[i] * buffer[i];
  }

  if (energy0 < 1e-5) {
    return { f0: 0, confidence: 0 }; // Silencio
  }

  const corr = new Float32Array(maxLag + 2);

  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    let energyLag = 0;
    for (let i = 0; i < N - maxLag; i++) {
      sum += buffer[i] * buffer[i + lag];
      energyLag += buffer[i + lag] * buffer[i + lag];
    }
    const norm = Math.sqrt(energy0 * energyLag) + 1e-9;
    const r = sum / norm;
    corr[lag] = r;

    if (r > maxCorr) {
      maxCorr = r;
      bestLag = lag;
    }
  }

  if (bestLag <= 0 || maxCorr < 0.25) {
    return { f0: 120, confidence: 0.3 };
  }

  // Refinamiento sub-muestra con interpolación parabólica
  let deltaLag = 0;
  if (bestLag > minLag && bestLag < maxLag) {
    const alpha = corr[bestLag - 1];
    const beta = corr[bestLag];
    const gamma = corr[bestLag + 1];
    const denom = 2 * (2 * beta - alpha - gamma);
    if (Math.abs(denom) > 1e-6) {
      deltaLag = (alpha - gamma) / denom;
    }
  }

  const exactLag = bestLag + deltaLag;
  const f0 = sampleRate / exactLag;
  const confidence = Math.min(1.0, Math.max(0.1, maxCorr));

  return { f0, confidence };
}

/**
 * Clasificación de la voz humana según la teoría acústica y fonética:
 * - Sub-vocal / Infrasonido: < 85 Hz
 * - Voz Masculina (Bajo / Barítono / Tenor): 85 Hz - 165 Hz
 * - Voz Femenina (Contralto / Mezzosoprano / Soprano): 165 Hz - 255 Hz
 * - Voz Infantil (Muy Aguda): 255 Hz - 350 Hz
 * - Frecuencia Atípica / Armónico superior: > 350 Hz
 */
export function classifyVoice(f0: number, confidence: number): VoiceClassification {
  if (f0 <= 0 || confidence < 0.2) {
    return {
      category: "Sin Señal / Silencio",
      timbre: "Nivel Base",
      confidence: 0,
      description: "No se detecta tono periódico en la ventana de análisis.",
    };
  }

  if (f0 < 85) {
    return {
      category: "Frecuencia Sub-vocal",
      timbre: "Bajo Profundo",
      confidence: confidence * 0.95,
      description: "Vibración glotal en registro grave extremo / laringal.",
    };
  } else if (f0 <= 125) {
    return {
      category: "Voz Masculina Grave",
      timbre: "Bajo / Barítono",
      confidence: confidence,
      description: "Apertura glotal masculina estándar con fuerte presencia de formantes graves.",
    };
  } else if (f0 <= 165) {
    return {
      category: "Voz Masculina Media",
      timbre: "Tenor",
      confidence: confidence,
      description: "Registro medio masculino con armónicos prominentes entre 1 kHz y 2 kHz.",
    };
  } else if (f0 <= 215) {
    return {
      category: "Voz Femenina Media",
      timbre: "Mezzosoprano / Contralto",
      confidence: confidence,
      description: "Registro vocal femenino con fundamental bien definida y armónicos claros.",
    };
  } else if (f0 <= 265) {
    return {
      category: "Voz Femenina Aguda",
      timbre: "Soprano",
      confidence: confidence,
      description: "Tono brillante y alta energía en la franja de 2 kHz a 3.4 kHz.",
    };
  } else if (f0 <= 350) {
    return {
      category: "Voz Infantil",
      timbre: "Muy Agudo / Infantil",
      confidence: confidence * 0.92,
      description: "Cuerdas vocales cortas generando longitud de onda reducida.",
    };
  } else {
    return {
      category: "Frecuencia Atípica",
      timbre: "Agudo / Silbido / Tono Puro",
      confidence: confidence * 0.85,
      description: "Frecuencia superior al rango fonatorio humano típico.",
    };
  }
}

/**
 * Cálculo del Ancho de Banda Eficaz (B) según la teoría de telecomunicaciones:
 * Identifica el rango de frecuencias que concentra la energía significativa (> 10% del pico espectral).
 */
export function calculateEffectiveBandwidth(
  fft: FFTResult,
  thresholdFraction: number = 0.1
): { bw: number; bwInf: number; bwSup: number } {
  const { frequencies, magnitudes, peakMagnitude } = fft;
  const threshold = peakMagnitude * thresholdFraction;

  let firstIdx = -1;
  let lastIdx = -1;

  for (let i = 1; i < magnitudes.length; i++) {
    if (frequencies[i] > 6000) break; // Limitar a banda audio útil
    if (magnitudes[i] >= threshold) {
      if (firstIdx === -1) firstIdx = i;
      lastIdx = i;
    }
  }

  if (firstIdx === -1 || lastIdx === -1 || lastIdx <= firstIdx) {
    return { bw: 3100, bwInf: 300, bwSup: 3400 };
  }

  const bwInf = Math.max(50, Math.round(frequencies[firstIdx]));
  const bwSup = Math.min(6000, Math.round(frequencies[lastIdx]));
  const bw = Math.max(100, bwSup - bwInf);

  return { bw, bwInf, bwSup };
}

/**
 * Cálculo de Potencia RMS y conversión a decibelios relativos a escala completa (dBFS):
 * RMS = sqrt( (1/N) * sum(x[n]^2) )
 * dBFS = 20 * log10(RMS + epsilon)
 */
export function calculateRMSandDBFS(buffer: Float32Array): { rms: number; dbfs: number } {
  let sumSq = 0;
  const len = buffer.length;
  for (let i = 0; i < len; i++) {
    sumSq += buffer[i] * buffer[i];
  }
  const rms = Math.sqrt(sumSq / Math.max(1, len));
  const dbfs = 20 * Math.log10(Math.max(rms, 1e-6));
  return { rms, dbfs };
}

/**
 * Generador de Ruido Blanco Gaussiano Aditivo (AWGN) usando la Transformada de Box-Muller.
 * Produce muestras estocásticas con distribución normal N(0, sigma^2).
 */
export function generateGaussianSample(sigma: number = 1.0): number {
  let u1 = 0;
  let u2 = 0;
  while (u1 <= 1e-12) u1 = Math.random();
  while (u2 <= 1e-12) u2 = Math.random();
  const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return z0 * sigma;
}

/**
 * Filtro Biquad Pasabanda Digital IIR de segundo orden (Direct Form II Transposed).
 * Se puede encadenar para formar un filtro de 4to o 6to orden tipo Butterworth.
 */
export class BiquadFilter {
  // Coeficientes de transferencia H(z) = (b0 + b1*z^-1 + b2*z^-2) / (1 + a1*z^-1 + a2*z^-2)
  b0: number = 1;
  b1: number = 0;
  b2: number = 0;
  a1: number = 0;
  a2: number = 0;

  // Estados internos
  x1: number = 0;
  x2: number = 0;
  y1: number = 0;
  y2: number = 0;

  constructor(type: "highpass" | "lowpass" | "bandpass", f0: number, fs: number, Q: number = 0.707) {
    this.configure(type, f0, fs, Q);
  }

  configure(type: "highpass" | "lowpass" | "bandpass", f0: number, fs: number, Q: number = 0.707) {
    const w0 = (2 * Math.PI * f0) / fs;
    const alpha = Math.sin(w0) / (2 * Q);
    const cosw0 = Math.cos(w0);

    let a0 = 1;

    if (type === "highpass") {
      this.b0 = (1 + cosw0) / 2;
      this.b1 = -(1 + cosw0);
      this.b2 = (1 + cosw0) / 2;
      a0 = 1 + alpha;
      this.a1 = -2 * cosw0;
      this.a2 = 1 - alpha;
    } else if (type === "lowpass") {
      this.b0 = (1 - cosw0) / 2;
      this.b1 = 1 - cosw0;
      this.b2 = (1 - cosw0) / 2;
      a0 = 1 + alpha;
      this.a1 = -2 * cosw0;
      this.a2 = 1 - alpha;
    } else {
      // bandpass
      this.b0 = alpha;
      this.b1 = 0;
      this.b2 = -alpha;
      a0 = 1 + alpha;
      this.a1 = -2 * cosw0;
      this.a2 = 1 - alpha;
    }

    // Normalizar por a0
    this.b0 /= a0;
    this.b1 /= a0;
    this.b2 /= a0;
    this.a1 /= a0;
    this.a2 /= a0;

    this.reset();
  }

  reset() {
    this.x1 = 0;
    this.x2 = 0;
    this.y1 = 0;
    this.y2 = 0;
  }

  processSample(x: number): number {
    const y =
      this.b0 * x +
      this.b1 * this.x1 +
      this.b2 * this.x2 -
      this.a1 * this.y1 -
      this.a2 * this.y2;

    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;

    return y;
  }
}

/**
 * Filtro Telefónico PSTN en Cascada (300 Hz - 3400 Hz).
 * Compuesto por dos etapas pasa-altas en 300 Hz y dos etapas pasa-bajas en 3400 Hz (4to orden).
 * Simula el ancho de banda normalizado según ITU-T G.711.
 */
export class TelephonePSTNFilter {
  hp1: BiquadFilter;
  hp2: BiquadFilter;
  lp1: BiquadFilter;
  lp2: BiquadFilter;

  constructor(sampleRate: number) {
    this.hp1 = new BiquadFilter("highpass", 300, sampleRate, 0.707);
    this.hp2 = new BiquadFilter("highpass", 300, sampleRate, 0.707);
    this.lp1 = new BiquadFilter("lowpass", 3400, sampleRate, 0.707);
    this.lp2 = new BiquadFilter("lowpass", 3400, sampleRate, 0.707);
  }

  process(buffer: Float32Array): Float32Array {
    const out = new Float32Array(buffer.length);
    for (let i = 0; i < buffer.length; i++) {
      let s = buffer[i];
      s = this.hp1.processSample(s);
      s = this.hp2.processSample(s);
      s = this.lp1.processSample(s);
      s = this.lp2.processSample(s);
      out[i] = s;
    }
    return out;
  }
}

/**
 * Simulación del Canal Físico de Telecomunicaciones:
 * 1. Atenuación por distancia en cable:
 *    A_dB = alpha * distancia_km
 *    Factor de ganancia lineal k = 10^(-A_dB / 20)
 *    x_attenuated[n] = x[n] * k
 * 
 * 2. Inyección de Ruido AWGN:
 *    Calcula sigma_noise basado en el nivel SNR inyectado deseado o nivel absoluto de ruido.
 * 
 * 3. Filtrado telefónico (si está activo):
 *    Aplica filtro pasabanda 300 Hz - 3400 Hz.
 * 
 * 4. Fading Estocástico (Rayleigh o Rician):
 *    Modula la envolvente de la señal con distribución Rayleigh/Rician.
 */
export interface ChannelSimulationOptions {
  distanceKm: number; // Distancia en kilómetros (0 - 50 km)
  alphaDbPerKm: number; // Atenuación específica en dB/km (ej. 1.5 dB/km)
  injectedSnrDb: number; // SNR inyectado en dB (ej. -24 dB a +20 dB)
  applyTelephoneFilter: boolean; // Pasa-banda 300 - 3400 Hz
  fadingModel: "none" | "rayleigh" | "rician"; // Desvanecimiento por multitrayecto
  sampleRate: number;
}

export function simulatePhysicalChannel(
  inputSignal: Float32Array,
  options: ChannelSimulationOptions
): {
  degradedSignal: Float32Array;
  metrics: ChannelMetrics;
  inputFft: FFTResult;
  outputFft: FFTResult;
} {
  const {
    distanceKm,
    alphaDbPerKm,
    injectedSnrDb,
    applyTelephoneFilter,
    fadingModel,
    sampleRate,
  } = options;

  const N = inputSignal.length;
  const degradedSignal = new Float32Array(N);

  // 1. Atenuación por línea de transmisión
  const totalAttenuationDb = distanceKm * alphaDbPerKm;
  // Factor lineal de amplitud
  const linearGain = Math.pow(10, -totalAttenuationDb / 20);

  // Medir potencia de señal de entrada
  const { rms: inRms, dbfs: inDbfs } = calculateRMSandDBFS(inputSignal);
  const sigPower = inRms * inRms;

  // Potencia del ruido deseada basada en el SNR inyectado
  // SNR_dB = 10 * log10(P_signal / P_noise) => P_noise = P_signal / 10^(SNR/10)
  const snrLinear = Math.pow(10, injectedSnrDb / 10);
  const targetNoisePower = Math.max(1e-8, (sigPower * linearGain * linearGain) / (snrLinear + 1e-9));
  const noiseSigma = Math.sqrt(targetNoisePower);

  // Instanciar filtro si está habilitado
  const filter = applyTelephoneFilter ? new TelephonePSTNFilter(sampleRate) : null;

  // Desvanecimiento Rayleigh/Rician parámetros
  let fadingPhase = 0;
  const dopplerFreq = 2.5; // Frecuencia Doppler lenta en Hz para modulación

  for (let n = 0; n < N; n++) {
    let s = inputSignal[n] * linearGain;

    // Aplicar fading estocástico si está habilitado
    if (fadingModel === "rayleigh") {
      fadingPhase += (2 * Math.PI * dopplerFreq) / sampleRate;
      // Envolvente de Rayleigh aproximada con dos componentes gaussianas en cuadratura
      const r1 = Math.cos(fadingPhase) + 0.3 * Math.sin(fadingPhase * 1.7);
      const r2 = Math.sin(fadingPhase) - 0.2 * Math.cos(fadingPhase * 2.3);
      const rayleighEnv = Math.min(1.5, Math.sqrt(r1 * r1 + r2 * r2) * 0.7 + 0.2);
      s *= rayleighEnv;
    } else if (fadingModel === "rician") {
      fadingPhase += (2 * Math.PI * dopplerFreq) / sampleRate;
      // Componente directa (Line-of-Sight) + multitrayecto
      const los = 0.8;
      const scattered = 0.3 * Math.cos(fadingPhase);
      s *= los + scattered;
    }

    // Inyección de Ruido AWGN
    const noise = generateGaussianSample(noiseSigma);
    degradedSignal[n] = s + noise;
  }

  // Filtrado telefónico si está activo
  const filteredSignal = filter ? filter.process(degradedSignal) : degradedSignal;

  // Medir señales resultantes
  const { rms: outRms, dbfs: outDbfs } = calculateRMSandDBFS(filteredSignal);
  const outSigPower = Math.max(1e-9, outRms * outRms);
  const finalNoisePower = Math.max(1e-9, noiseSigma * noiseSigma);

  // Relación Señal/Ruido a la salida (SNR real medido)
  const outputSnrDb = Math.max(-30, Math.min(60, 10 * Math.log10(outSigPower / finalNoisePower)));

  // Transformadas de Fourier
  const inputFft = computeFFT(inputSignal, sampleRate);
  const outputFft = computeFFT(filteredSignal, sampleRate);

  // Frecuencia fundamental f0 y clasificación
  const { f0, confidence } = detectFundamentalFrequency(inputSignal, sampleRate);
  const periodT0 = f0 > 0 ? (1 / f0) * 1000 : 0; // en ms
  const classification = classifyVoice(f0, confidence);

  // Ancho de banda eficaz B
  const { bw: effBw, bwInf, bwSup } = calculateEffectiveBandwidth(outputFft);

  // ==============================================================
  // TEOREMA DE SHANNON-HARTLEY (CAPACIDAD DE CANAL)
  // C = B * log2(1 + S/N)
  // Donde:
  // - B es el Ancho de Banda en Hertz.
  // - S/N es la relación señal a ruido en escala lineal.
  // - C es la capacidad máxima teórica en bits por segundo (bps).
  // ==============================================================
  const snrLinearOut = Math.max(0.001, Math.pow(10, outputSnrDb / 10));
  // Si el filtro telefónico está activo, el ancho de banda del canal se fija a 3100 Hz (300 a 3400 Hz)
  const channelBw = applyTelephoneFilter ? 3100 : Math.min(8000, Math.max(1000, effBw));
  const shannonCapacityBps = channelBw * (Math.log(1 + snrLinearOut) / Math.LN2);
  const shannonCapacityKbps = Math.round((shannonCapacityBps / 1000) * 10) / 10;
  const spectralEfficiency = Math.round((shannonCapacityBps / channelBw) * 10) / 10;

  // Calidad Perceptual PESQ (Aproximación empírica basada en SNR y distorsión)
  let pesqScore = 1.0 + (3.5 * (outputSnrDb + 10)) / 45;
  if (applyTelephoneFilter) pesqScore = Math.min(pesqScore, 3.8); // Limite códec PSTN
  pesqScore = Math.max(1.0, Math.min(4.5, Math.round(pesqScore * 100) / 100));

  const metrics: ChannelMetrics = {
    f0: Math.round(f0 * 10) / 10,
    periodT0: Math.round(periodT0 * 100) / 100,
    classification,
    effectiveBandwidth: effBw,
    bwInf,
    bwSup,
    rms: Math.round(inRms * 1000) / 1000,
    dbfs: Math.round(inDbfs * 10) / 10,
    attenuationDb: Math.round(totalAttenuationDb * 10) / 10,
    linearGain: Math.round(linearGain * 1000) / 1000,
    noiseSigma: Math.round(noiseSigma * 1000) / 1000,
    inputSnrDb: Math.round(injectedSnrDb * 10) / 10,
    outputSnrDb: Math.round(outputSnrDb * 10) / 10,
    shannonCapacityKbps,
    spectralEfficiency,
    pesqScore,
  };

  return {
    degradedSignal: filteredSignal,
    metrics,
    inputFft,
    outputFft,
  };
}

/**
 * Generador de señales de prueba analíticas para telecomunicaciones:
 * Permite probar el simulador sin necesidad de micrófono.
 */
export function generateTestSignal(
  type: "male_voice" | "female_voice" | "sine_1khz" | "chirp_sweep" | "dtmf",
  durationSec: number = 5,
  sampleRate: number = 44100
): Float32Array {
  const totalSamples = Math.floor(durationSec * sampleRate);
  const signal = new Float32Array(totalSamples);

  if (type === "male_voice") {
    // Síntesis armónica de voz barítono (f0 = 120 Hz) con formantes en 700 Hz, 1200 Hz y 2500 Hz
    const f0 = 120;
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      // Modulación de envolvente silábica (parloteo)
      const envelope = 0.6 + 0.4 * Math.sin(2 * Math.PI * 1.5 * t);
      // Suma de armónicos con ponderación formántica
      let val =
        0.5 * Math.sin(2 * Math.PI * f0 * t) +
        0.35 * Math.sin(2 * Math.PI * 2 * f0 * t) +
        0.25 * Math.sin(2 * Math.PI * 3 * f0 * t) +
        0.4 * Math.sin(2 * Math.PI * 6 * f0 * t) + // Formante F1 (~720Hz)
        0.3 * Math.sin(2 * Math.PI * 10 * f0 * t) + // Formante F2 (~1200Hz)
        0.15 * Math.sin(2 * Math.PI * 21 * f0 * t); // Formante F3 (~2520Hz)
      signal[i] = val * envelope * 0.45;
    }
  } else if (type === "female_voice") {
    // Síntesis armónica de voz soprano/mezzosoprano (f0 = 220 Hz)
    const f0 = 220;
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      const envelope = 0.65 + 0.35 * Math.sin(2 * Math.PI * 1.8 * t);
      let val =
        0.55 * Math.sin(2 * Math.PI * f0 * t) +
        0.4 * Math.sin(2 * Math.PI * 2 * f0 * t) +
        0.35 * Math.sin(2 * Math.PI * 4 * f0 * t) + // Formante F1 (~880Hz)
        0.3 * Math.sin(2 * Math.PI * 8 * f0 * t) + // Formante F2 (~1760Hz)
        0.18 * Math.sin(2 * Math.PI * 13 * f0 * t); // Formante F3 (~2860Hz)
      signal[i] = val * envelope * 0.45;
    }
  } else if (type === "sine_1khz") {
    // Tono puro de referencia para calibración de telecomunicaciones (1.000 Hz)
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      signal[i] = 0.6 * Math.sin(2 * Math.PI * 1000 * t);
    }
  } else if (type === "chirp_sweep") {
    // Barrido en frecuencia (Chirp) de 100 Hz a 4000 Hz para probar la respuesta del filtro
    const fStart = 100;
    const fEnd = 4000;
    const k = (fEnd - fStart) / durationSec;
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      const freq = fStart + 0.5 * k * t;
      signal[i] = 0.5 * Math.sin(2 * Math.PI * freq * t);
    }
  } else if (type === "dtmf") {
    // Tonos de señalización telefónica multifrecuencia DTMF (Dígitos estándar)
    // Tono '9': 852 Hz (baja) + 1477 Hz (alta)
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      const digitMod = Math.floor(t * 2) % 2; // Beep periódico
      const tone = 0.35 * Math.sin(2 * Math.PI * 852 * t) + 0.35 * Math.sin(2 * Math.PI * 1477 * t);
      signal[i] = digitMod === 0 ? tone : 0;
    }
  }

  return signal;
}
