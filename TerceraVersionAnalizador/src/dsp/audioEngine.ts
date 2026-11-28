/**
 * @license
 * DSP-LAB Telecom Core v2.4
 * Motor de Web Audio API: Captura de micrófono, generador de señales analíticas,
 * analizador en tiempo real para osciloscopio y reproducción A/B de canales.
 */

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private liveAnalyser: AnalyserNode | null = null;
  private isListeningMic: boolean = false;
  private micRafId: number | null = null;

  // Reproductores de audio para los canales A y B
  private currentSourceA: AudioBufferSourceNode | null = null;
  private currentSourceB: AudioBufferSourceNode | null = null;
  private gainNodeA: GainNode | null = null;
  private gainNodeB: GainNode | null = null;

  public sampleRate: number = 44100;

  constructor() {
    // La inicialización diferida del AudioContext se realiza ante interacción del usuario
  }

  public getAudioContext(): AudioContext {
    if (!this.ctx || this.ctx.state === "closed") {
      const AudioCtx =
        window.AudioContext ??
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        throw new Error("Este navegador no soporta Web Audio API.");
      }

      // Forzamos sampleRate estándar de 44100 Hz para evitar desajustes y pitch shifting
      try {
        this.ctx = new AudioCtx({ sampleRate: 44100 });
      } catch (err) {
        console.warn("No se pudo crear AudioContext a 44.1 kHz; se usará la frecuencia nativa:", err);
        this.ctx = new AudioCtx();
      }
      this.sampleRate = this.ctx.sampleRate;
    }
    return this.ctx;
  }

  public resumeAudioContext(): Promise<void> {
    const ctx = this.getAudioContext();
    // Llamar resume antes de devolver el control conserva el gesto de usuario en iOS Safari.
    const resumePromise = ctx.state === "running" ? Promise.resolve() : ctx.resume();
    return resumePromise.then(() => {
      this.sampleRate = ctx.sampleRate;
    });
  }

  /**
   * Conecta el micrófono del usuario y monta un AnalyserNode en tiempo real
   * para alimentar el osciloscopio dinámico y visor espectral en vivo.
   */
  public async startMicrophoneMonitoring(
    onDataUpdate?: (timeData: Float32Array, freqData: Float32Array) => void
  ): Promise<boolean> {
    try {
      this.stopMicrophoneMonitoring();
      const ctx = this.getAudioContext();
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });

      this.micSource = ctx.createMediaStreamSource(this.micStream);
      this.liveAnalyser = ctx.createAnalyser();
      this.liveAnalyser.fftSize = 2048;
      this.liveAnalyser.smoothingTimeConstant = 0.5;

      this.micSource.connect(this.liveAnalyser);
      this.isListeningMic = true;

      if (onDataUpdate) {
        const timeData = new Float32Array(this.liveAnalyser.fftSize);
        const freqData = new Float32Array(this.liveAnalyser.frequencyBinCount);

        let lastTime = 0;
        const targetInterval = 1000 / 30; // 30 FPS throttle para captura de telemetría a React

        const poll = (time: number) => {
          if (!this.isListeningMic || !this.liveAnalyser) return;
          if (time - lastTime >= targetInterval) {
            this.liveAnalyser.getFloatTimeDomainData(timeData);
            this.liveAnalyser.getFloatFrequencyData(freqData);
            onDataUpdate(timeData, freqData);
            lastTime = time;
          }
          this.micRafId = requestAnimationFrame(poll);
        };
        this.micRafId = requestAnimationFrame(poll);
      }

      return true;
    } catch (err) {
      console.error("No se pudo acceder al micrófono del sistema (bloqueado o no disponible):", err);
      return false;
    }
  }

  public stopMicrophoneMonitoring(): void {
    this.isListeningMic = false;
    if (this.micRafId !== null) {
      cancelAnimationFrame(this.micRafId);
      this.micRafId = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // Ignorar si ya estaba desconectado
      }
      this.micSource = null;
    }
    if (this.liveAnalyser) {
      try {
        this.liveAnalyser.disconnect();
      } catch {
        // Ignorar
      }
      this.liveAnalyser = null;
    }
  }

  /**
   * Graba un búfer de audio continuo desde el micrófono durante 'durationSec' segundos de forma exacta.
   * Limpia y desconecta completamente los recursos al culminar.
   */
  public async recordMicrophoneBuffer(
    durationSec: number,
    signal?: AbortSignal
  ): Promise<Float32Array> {
    const ctx = this.getAudioContext();
    if (signal?.aborted) return new Float32Array(0);

    const targetSamples = Math.round(Math.max(0.1, Math.min(10, durationSec)) * ctx.sampleRate);
    const ownsStream = !this.micStream;
    const stream = this.micStream ?? await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    const source = this.micSource ?? ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;
    const audioBuffer = new Float32Array(targetSamples);
    let sampleOffset = 0;

    return new Promise((resolve) => {
      let isCompleted = false;

      const cleanup = () => {
        if (isCompleted) return;
        isCompleted = true;
        signal?.removeEventListener("abort", handleAbort);
        processor.onaudioprocess = null;
        processor.disconnect();
        silentGain.disconnect();
        if (ownsStream) {
          source.disconnect();
          stream.getTracks().forEach((track) => track.stop());
        }
      };

      const finish = (length: number) => {
        const captured = audioBuffer.slice(0, length);
        cleanup();
        resolve(captured);
      };

      const handleAbort = () => finish(sampleOffset);
      signal?.addEventListener("abort", handleAbort, { once: true });

      processor.onaudioprocess = (e) => {
        if (isCompleted) return;
        const inputData = e.inputBuffer.getChannelData(0);
        const copyLen = Math.min(inputData.length, targetSamples - sampleOffset);

        if (copyLen > 0) {
          audioBuffer.set(inputData.subarray(0, copyLen), sampleOffset);
          sampleOffset += copyLen;
        }

        if (sampleOffset >= targetSamples) {
          finish(targetSamples);
        }
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);
      if (signal?.aborted) handleAbort();
    });
  }

  /**
   * Convierte un Float32Array a un AudioBuffer nativo de la Web Audio API.
   */
  public createAudioBuffer(samples: Float32Array, sampleRate: number): AudioBuffer {
    const ctx = this.getAudioContext();
    // Always use the AudioContext's own sampleRate to avoid pitch-shifting
    // caused by sampleRate mismatches between the buffer and the context.
    // If the requested sampleRate differs from ctx.sampleRate, the Web Audio API
    // will resample automatically, but creating at ctx.sampleRate avoids this.
    const targetRate = ctx.sampleRate;
    if (Math.abs(targetRate - sampleRate) < 1) {
      // Rates match — create directly
      const buffer = ctx.createBuffer(1, samples.length, targetRate);
      // Ensure samples is backed by a standard ArrayBuffer (not SharedArrayBuffer)
      const channelSamples = new Float32Array(samples);
      buffer.copyToChannel(channelSamples, 0);
      return buffer;
    } else {
      // Rates differ — resample by creating at the target rate with adjusted length
      const ratio = targetRate / sampleRate;
      const newLength = Math.round(samples.length * ratio);
      const buffer = ctx.createBuffer(1, newLength, targetRate);
      const channelData = buffer.getChannelData(0);
      for (let i = 0; i < newLength; i++) {
        const srcIdx = i / ratio;
        const idx0 = Math.floor(srcIdx);
        const idx1 = Math.min(idx0 + 1, samples.length - 1);
        const frac = srcIdx - idx0;
        channelData[i] = samples[idx0] * (1 - frac) + samples[idx1] * frac;
      }
      return buffer;
    }
  }

  /**
   * Decodifica un archivo de audio seleccionado por el usuario (WAV, MP3, OGG, etc.).
   */
  public async decodeAudioFile(file: File): Promise<{ samples: Float32Array; sampleRate: number }> {
    const ctx = this.getAudioContext();
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const samples = audioBuffer.getChannelData(0); // Canal izquierdo / mono
    return { samples: new Float32Array(samples), sampleRate: audioBuffer.sampleRate };
  }

  /**
   * Reproduce el búfer del Canal A (Señal original pura).
   */
  public playChannelA(
    samples: Float32Array,
    sampleRate: number,
    onEnded?: () => void
  ): { stop: () => void } {
    this.stopPlaybackA();
    const ctx = this.getAudioContext();
    const buffer = this.createAudioBuffer(samples, sampleRate);

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const gain = ctx.createGain();
    gain.gain.value = 0.9;

    source.connect(gain);
    gain.connect(ctx.destination);

    this.currentSourceA = source;
    this.gainNodeA = gain;

    source.onended = () => {
      this.stopPlaybackA();
      if (onEnded) onEnded();
    };

    source.start(0);

    return {
      stop: () => this.stopPlaybackA(),
    };
  }

  public playProcessedChannelB(
    samples: Float32Array,
    sampleRate: number,
    onEnded?: () => void
  ): { stop: () => void } {
    this.stopPlaybackB();
    const ctx = this.getAudioContext();
    const buffer = this.createAudioBuffer(samples, sampleRate);
    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const gain = ctx.createGain();
    gain.gain.value = 0.9;
    source.connect(gain);
    gain.connect(ctx.destination);

    this.currentSourceB = source;
    this.gainNodeB = gain;
    source.onended = () => {
      this.stopPlaybackB();
      onEnded?.();
    };
    source.start(0);

    return { stop: () => this.stopPlaybackB() };
  }

  /**
   * Reproduce el búfer del Canal B procesándolo a través de una cadena real de nodos Web Audio API:
   * 1. GainNode para atenuación.
   * 2. Inyección de ruido blanco gaussiano (AudioBufferSourceNode) controlado por el slider AWGN.
   * 3. BiquadFilterNode paso-banda (300 Hz a 3400 Hz) si el Filtro Telefónico está activo.
   */
  public playChannelB(
    samples: Float32Array,
    sampleRate: number,
    channelOptions: {
      distanceKm: number;
      alphaDbPerKm: number;
      injectedSnrDb: number;
      applyTelephoneFilter: boolean;
      channelSimulationEnabled?: boolean;
    },
    onEnded?: () => void
  ): { stop: () => void } {
    this.stopPlaybackB();
    const ctx = this.getAudioContext();

    const origBuffer = this.createAudioBuffer(samples, sampleRate);
    const origSource = ctx.createBufferSource();
    origSource.buffer = origBuffer;

    const mainGain = ctx.createGain();

    if (channelOptions.channelSimulationEnabled === false) {
      // Sin simulación de canal: paso directo
      mainGain.gain.value = 0.9;
      origSource.connect(mainGain);
      mainGain.connect(ctx.destination);

      this.currentSourceB = origSource;
      this.gainNodeB = mainGain;

      origSource.onended = () => {
        this.stopPlaybackB();
        if (onEnded) onEnded();
      };
      origSource.start(0);

      return {
        stop: () => this.stopPlaybackB(),
      };
    }

    // 1. Atenuación por distancia: A_dB = alpha * distance; linearGain = 10^(-A_dB / 20)
    const totalAttenuationDb = channelOptions.distanceKm * channelOptions.alphaDbPerKm;
    const linearGain = Math.pow(10, -totalAttenuationDb / 20);
    mainGain.gain.value = Math.max(0.001, linearGain * 0.9);

    // 2. Inyección de Ruido Blanco AWGN
    // Calcular potencia de señal para escalar el ruido según SNR inyectado
    let sumSq = 0;
    for (let i = 0; i < samples.length; i++) {
      sumSq += samples[i] * samples[i];
    }
    const sigPower = sumSq / Math.max(1, samples.length);
    const snrLinear = Math.pow(10, channelOptions.injectedSnrDb / 10);
    const targetNoisePower = Math.max(1e-7, (sigPower * linearGain * linearGain) / (snrLinear + 1e-9));
    const noiseSigma = Math.min(1.0, Math.sqrt(targetNoisePower));

    // Generar buffer de ruido blanco con distribución gaussiana (Box-Muller)
    const noiseBuffer = ctx.createBuffer(1, samples.length, sampleRate);
    const noiseChannel = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseChannel.length; i += 2) {
      let u1 = 0;
      let u2 = 0;
      while (u1 <= 1e-12) u1 = Math.random();
      while (u2 <= 1e-12) u2 = Math.random();
      const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
      const z1 = Math.sqrt(-2.0 * Math.log(u1)) * Math.sin(2.0 * Math.PI * u2);
      noiseChannel[i] = z0 * noiseSigma;
      if (i + 1 < noiseChannel.length) {
        noiseChannel[i + 1] = z1 * noiseSigma;
      }
    }

    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;

    // Mezclador (Sumador)
    const mixerNode = ctx.createGain();
    mixerNode.gain.value = 1.0;

    origSource.connect(mainGain);
    mainGain.connect(mixerNode);
    noiseSource.connect(mixerNode);

    // 3. Filtro telefónico (Paso-banda entre 300 Hz y 3400 Hz)
    if (channelOptions.applyTelephoneFilter) {
      // Highpass a 300 Hz
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 300;
      hp.Q.value = 0.707;

      // Lowpass a 3400 Hz
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 3400;
      lp.Q.value = 0.707;

      mixerNode.connect(hp);
      hp.connect(lp);
      lp.connect(ctx.destination);
    } else {
      mixerNode.connect(ctx.destination);
    }

    this.currentSourceB = origSource;
    this.gainNodeB = mixerNode;

    origSource.onended = () => {
      try {
        noiseSource.stop();
        noiseSource.disconnect();
      } catch {}
      this.stopPlaybackB();
      if (onEnded) onEnded();
    };

    origSource.start(0);
    noiseSource.start(0);

    return {
      stop: () => {
        try {
          noiseSource.stop();
          noiseSource.disconnect();
        } catch {}
        this.stopPlaybackB();
      },
    };
  }

  public stopPlaybackA(): void {
    if (this.currentSourceA) {
      try {
        this.currentSourceA.onended = null;
        this.currentSourceA.stop();
        this.currentSourceA.disconnect();
      } catch {}
      this.currentSourceA = null;
    }
    if (this.gainNodeA) {
      try {
        this.gainNodeA.disconnect();
      } catch {}
      this.gainNodeA = null;
    }
  }

  public stopPlaybackB(): void {
    if (this.currentSourceB) {
      try {
        this.currentSourceB.onended = null;
        this.currentSourceB.stop();
        this.currentSourceB.disconnect();
      } catch {}
      this.currentSourceB = null;
    }
    if (this.gainNodeB) {
      try {
        this.gainNodeB.disconnect();
      } catch {}
      this.gainNodeB = null;
    }
  }

  public stopAllPlayback(): void {
    this.stopPlaybackA();
    this.stopPlaybackB();
  }
}

// Instancia singleton para el ciclo de vida de la aplicación
export const globalAudioEngine = new AudioEngine();
