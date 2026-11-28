/**
 * @license
 * Analizador de Voces - Simulador de Canal de Comunicaciones
 * Ejecución 100% en el cliente con Web Audio API, Canvas 2D y
 * algoritmos analíticos (FFT Cooley-Tukey, Hamming, Autocorrelación f0, AWGN Box-Muller,
 * Filtro Telefónico ITU-T G.711 y Teorema de Shannon-Hartley).
 */

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Activity,
  Sliders,
  TrendingUp,
  BarChart3,
  Radio,
} from "lucide-react";
import {
  simulatePhysicalChannel,
  ChannelSimulationOptions,
  ChannelMetrics,
  FFTResult,
} from "./dsp/telecomCore";
import { globalAudioEngine } from "./dsp/audioEngine";
import { OscilloscopeCanvas } from "./components/OscilloscopeCanvas";
import { SpectrumAnalyzerCanvas } from "./components/SpectrumAnalyzerCanvas";
import { WaterfallSpectrogramCanvas } from "./components/WaterfallSpectrogramCanvas";
import { MetricCards } from "./components/MetricCards";
import { ChannelControls } from "./components/ChannelControls";
import { AudioPlayerDual } from "./components/AudioPlayerDual";
import { TelemetryTab } from "./components/TelemetryTab";

type TabMode = "analizador" | "parametros" | "cascada" | "telemetria";

export default function App() {
  // Pestaña activa en la navegación lateral
  const [activeTab, setActiveTab] = useState<TabMode>("analizador");

  // Estado del canal simulado (habilitar/deshabilitar)
  const [channelSimulationEnabled, setChannelSimulationEnabled] = useState<boolean>(false);

  // Parámetros de captura
  const [durationSec, setDurationSec] = useState<number>(5.0);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [processingError, setProcessingError] = useState<string | null>(null);
  const durationSecRef = useRef(durationSec);

  // Parámetros del modelo físico de canal
  const [channelOptions, setChannelOptions] = useState<ChannelSimulationOptions>({
    distanceKm: 10.0,
    alphaDbPerKm: 1.5,
    injectedSnrDb: -20.0,
    applyTelephoneFilter: true,
    fadingModel: "none",
    sampleRate: 44100,
  });

  // Búferes de audio (estado inicial vacío = línea plana)
  const [originalSignal, setOriginalSignal] = useState<Float32Array>(() => new Float32Array(0));
  const [degradedSignal, setDegradedSignal] = useState<Float32Array>(() => new Float32Array(0));
  const [metrics, setMetrics] = useState<ChannelMetrics | null>(null);
  const [inputFft, setInputFft] = useState<FFTResult | null>(null);
  const [outputFft, setOutputFft] = useState<FFTResult | null>(null);

  // Monitor en tiempo real para AnalyserNode conectado a canvas
  const [isLiveMonitoring, setIsLiveMonitoring] = useState(false);
  const [liveBuffer, setLiveBuffer] = useState<Float32Array>(() => new Float32Array(2048));
  const [liveFreqBuffer, setLiveFreqBuffer] = useState<Float32Array>(() => new Float32Array(1024));

  // Temporizador para el reloj de grabación
  const recordIntervalRef = useRef<number | null>(null);
  const captureAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    durationSecRef.current = durationSec;
  }, [durationSec]);

  /**
   * Ejecuta el pipeline matemático DSP para simular el canal físico y calcular la FFT.
   */
  const runDspPipeline = useCallback(
    (signalToProcess: Float32Array, opts: ChannelSimulationOptions, isSimEnabled: boolean) => {
      if (signalToProcess.length === 0) return;

      try {
        if (!Number.isFinite(opts.sampleRate) || opts.sampleRate <= 0) {
          throw new RangeError(`Frecuencia de muestreo inválida: ${opts.sampleRate}`);
        }

        if (!isSimEnabled) {
          // Simulación apagada: paso directo (loopback puro)
          const directOpts: ChannelSimulationOptions = {
            ...opts,
            distanceKm: 0,
            injectedSnrDb: 60,
            applyTelephoneFilter: false,
            fadingModel: "none",
          };
          const result = simulatePhysicalChannel(signalToProcess, directOpts);
          setDegradedSignal(new Float32Array(signalToProcess));
          setMetrics(result.metrics);
          setInputFft(result.inputFft);
          setOutputFft(result.inputFft);
        } else {
          const result = simulatePhysicalChannel(signalToProcess, opts);
          setDegradedSignal(result.degradedSignal);
          setMetrics(result.metrics);
          setInputFft(result.inputFft);
          setOutputFft(result.outputFft);
        }
        setProcessingError(null);
      } catch (err) {
        console.error("Error al calcular FFT o métricas DSP:", err);
        setMetrics(null);
        setInputFft(null);
        setOutputFft(null);
        setProcessingError(
          `No se pudieron calcular las métricas de audio: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    },
    []
  );

  // Actualizar opciones de canal y re-ejecutar pipeline si hay señal
  const handleOptionsChange = (newOpts: Partial<ChannelSimulationOptions>) => {
    const updated = { ...channelOptions, ...newOpts };
    setChannelOptions(updated);
    if (originalSignal.length > 0) {
      runDspPipeline(originalSignal, updated, channelSimulationEnabled);
    }
  };

  const handleToggleSimulation = (enabled: boolean) => {
    setChannelSimulationEnabled(enabled);
    if (originalSignal.length > 0) {
      runDspPipeline(originalSignal, channelOptions, enabled);
    }
  };

  const handleDurationChange = (nextDurationSec: number) => {
    durationSecRef.current = nextDurationSec;
    setDurationSec(nextDurationSec);
  };

  // Limpiar temporizador y liberar micrófono al desmontar
  useEffect(() => {
    return () => {
      if (recordIntervalRef.current) {
        clearInterval(recordIntervalRef.current);
      }
      captureAbortRef.current?.abort();
      globalAudioEngine.stopMicrophoneMonitoring();
      globalAudioEngine.stopAllPlayback();
    };
  }, []);

  /**
   * Inicia o finaliza la captura de voz real desde el micrófono.
   */
  const handleToggleRecording = async () => {
    if (isRecording) {
      // Detener captura en curso
      setIsRecording(false);
      setIsLiveMonitoring(false);
      captureAbortRef.current?.abort();
      captureAbortRef.current = null;
      globalAudioEngine.stopMicrophoneMonitoring();
      if (recordIntervalRef.current) {
        clearInterval(recordIntervalRef.current);
        recordIntervalRef.current = null;
      }
    } else {
      const captureDurationSec = Math.max(1, Math.min(10, durationSecRef.current));
      const captureController = new AbortController();
      captureAbortRef.current = captureController;
      setIsRecording(true);
      setElapsedSec(0);
      setProcessingError(null);

      globalAudioEngine.stopAllPlayback();
      setOriginalSignal(new Float32Array(0));
      setDegradedSignal(new Float32Array(0));
      setMetrics(null);
      setInputFft(null);
      setOutputFft(null);
      setLiveBuffer(new Float32Array(2048));
      setLiveFreqBuffer(new Float32Array(1024));

      try {
        // resume() se invoca sincrónicamente en el evento de clic, antes de cualquier await.
        await globalAudioEngine.resumeAudioContext();
      } catch (err) {
        console.error("No se pudo reanudar AudioContext:", err);
        alert("No se pudo iniciar el audio. Verifica que el navegador permita la reproducción de audio.");
        setIsRecording(false);
        captureAbortRef.current = null;
        setProcessingError(
          `No se pudo iniciar el audio: ${err instanceof Error ? err.message : String(err)}`
        );
        return;
      }

      // Conectar AnalyserNode real para visualización en tiempo real durante captura
      setIsLiveMonitoring(true);
      const micConnected = await globalAudioEngine.startMicrophoneMonitoring((timeData, freqData) => {
        setLiveBuffer(new Float32Array(timeData));
        setLiveFreqBuffer(new Float32Array(freqData));
      });

      if (!micConnected) {
        alert("No se pudo acceder al micrófono. Por favor permite los permisos de audio en tu navegador.");
        globalAudioEngine.stopMicrophoneMonitoring();
        setIsRecording(false);
        setIsLiveMonitoring(false);
        captureAbortRef.current = null;
        setProcessingError("No se pudo acceder al micrófono. Comprueba los permisos del navegador.");
        return;
      }

      if (captureController.signal.aborted) {
        globalAudioEngine.stopMicrophoneMonitoring();
        setIsRecording(false);
        setIsLiveMonitoring(false);
        captureAbortRef.current = null;
        return;
      }

      const captureOptions = {
        ...channelOptions,
        sampleRate: globalAudioEngine.sampleRate,
      };
      if (captureOptions.sampleRate !== channelOptions.sampleRate) {
        setChannelOptions(captureOptions);
      }

      // La duración se consulta durante la captura para respetar cambios del slider.
      recordIntervalRef.current = window.setInterval(() => {
        setElapsedSec((s) => {
          const currentDuration = Math.max(1, Math.min(10, durationSecRef.current));
          if (s >= currentDuration) {
            return currentDuration;
          }
          return Math.min(currentDuration, s + 0.1);
        });
      }, 100);

      try {
        const recorded = await globalAudioEngine.recordMicrophoneBuffer(
          captureDurationSec,
          captureController.signal
        );
        // Copia propia: el DSP nunca depende de buffers reutilizados por Web Audio.
        const capturedSignal = new Float32Array(recorded);
        // Captura completada con éxito
        setIsRecording(false);
        setIsLiveMonitoring(false);
        captureAbortRef.current = null;
        globalAudioEngine.stopMicrophoneMonitoring();

        if (recordIntervalRef.current) {
          clearInterval(recordIntervalRef.current);
          recordIntervalRef.current = null;
        }

        setOriginalSignal(capturedSignal);
        if (capturedSignal.length > 0) {
          setElapsedSec(capturedSignal.length / captureOptions.sampleRate);
          runDspPipeline(capturedSignal, captureOptions, channelSimulationEnabled);
        } else if (!captureController.signal.aborted) {
          setProcessingError("La captura terminó sin muestras de audio. Comprueba el micrófono e inténtalo de nuevo.");
        }
      } catch (err) {
        console.error("Error al capturar buffer de audio del micrófono:", err);
        setIsRecording(false);
        setIsLiveMonitoring(false);
        captureAbortRef.current = null;
        globalAudioEngine.stopMicrophoneMonitoring();
        if (recordIntervalRef.current) {
          clearInterval(recordIntervalRef.current);
          recordIntervalRef.current = null;
        }
        setProcessingError(
          `Error al capturar el audio: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  };

  return (
    <div className="bg-[#0f131c] text-[#dfe2ef] min-h-screen flex selection:bg-[#00e5ff] selection:text-[#00363d]">
      {/* ========================================================= */}
      {/* BARRA LATERAL IZQUIERDA DE NAVEGACIÓN (RACK CHASSIS)      */}
      {/* ========================================================= */}
      <aside className="fixed left-0 top-0 h-full w-64 bg-[#0a0e17] z-50 flex flex-col justify-between py-4 border-r border-[#1c1f29] hidden lg:flex">
        <div className="flex flex-col gap-6">
          {/* Logo y Título Principal */}
          <div className="px-5 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#00e5ff] flex items-center justify-center text-[#00363d] shadow-md shadow-[#00e5ff]/20">
              <Radio className="w-5 h-5" />
            </div>
            <div>
              <span className="font-bold text-lg text-[#00e5ff] tracking-tight block">
                Analizador de Voces
              </span>
              <span className="font-mono text-[10px] text-[#849396] block uppercase tracking-wider">
                Simulador de Canal
              </span>
            </div>
          </div>

          {/* Menú de Navegación de Pestañas */}
          <nav className="flex flex-col gap-1 px-3 font-mono text-xs">
            <button
              onClick={() => setActiveTab("analizador")}
              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg transition-colors text-left ${
                activeTab === "analizador"
                  ? "bg-[#262a34] text-[#00e5ff] font-semibold border-l-2 border-[#00e5ff]"
                  : "text-[#849396] hover:bg-[#181b25] hover:text-[#dfe2ef]"
              }`}
              type="button"
            >
              <Activity className="w-4 h-4" />
              <span>Analizador Principal</span>
            </button>

            <button
              onClick={() => setActiveTab("parametros")}
              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg transition-colors text-left ${
                activeTab === "parametros"
                  ? "bg-[#262a34] text-[#00e5ff] font-semibold border-l-2 border-[#00e5ff]"
                  : "text-[#849396] hover:bg-[#181b25] hover:text-[#dfe2ef]"
              }`}
              type="button"
            >
              <Sliders className="w-4 h-4" />
              <span>Parámetros Canal</span>
            </button>

            <button
              onClick={() => setActiveTab("cascada")}
              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg transition-colors text-left ${
                activeTab === "cascada"
                  ? "bg-[#262a34] text-[#00e5ff] font-semibold border-l-2 border-[#00e5ff]"
                  : "text-[#849396] hover:bg-[#181b25] hover:text-[#dfe2ef]"
              }`}
              type="button"
            >
              <TrendingUp className="w-4 h-4" />
              <span>Cascada FFT 3D</span>
            </button>

            <button
              onClick={() => setActiveTab("telemetria")}
              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg transition-colors text-left ${
                activeTab === "telemetria"
                  ? "bg-[#262a34] text-[#00e5ff] font-semibold border-l-2 border-[#00e5ff]"
                  : "text-[#849396] hover:bg-[#181b25] hover:text-[#dfe2ef]"
              }`}
              type="button"
            >
              <BarChart3 className="w-4 h-4" />
              <span>Telemetría & SNR</span>
            </button>
          </nav>
        </div>
      </aside>

      {/* ========================================================= */}
      {/* CONTENEDOR PRINCIPAL DERECHO                              */}
      {/* ========================================================= */}
      <div className="lg:pl-64 flex-1 flex flex-col min-h-screen">
        {/* Cabecera Superior Limpia */}
        <header className="fixed top-0 left-0 lg:left-64 right-0 h-16 bg-[#181b25]/95 backdrop-blur-md z-40 border-b border-[#262a34]">
          <div className="h-full px-4 sm:px-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h1 className="font-bold text-base sm:text-lg text-[#dfe2ef]">
                Analizador de Voces
              </h1>
              <div className="hidden sm:flex items-center gap-2 bg-[#0a0e17] px-3 py-1 rounded border border-[#262a34] font-mono text-xs">
                <span className="text-[10px] text-[#849396] uppercase">Fs:</span>
                <span className="text-[#00e5ff] font-semibold">44.1 kHz</span>
                <span className="text-[#3b494c]">|</span>
                <span className="text-[#bac9cc]">PCM Web Audio</span>
              </div>
            </div>

            <div className="flex items-center gap-2 font-mono text-xs">
              <span
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded border ${
                  isRecording
                    ? "bg-[#ff4d6d]/20 text-[#ff8097] border-[#ff4d6d]/50 animate-pulse font-bold"
                    : "bg-[#1c1f29] text-[#849396] border-[#262a34]"
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    isRecording ? "bg-[#ff4d6d]" : "bg-[#849396]"
                  }`}
                />
                <span>{isRecording ? "MICRÓFONO EN VIVO" : "EN ESPERA"}</span>
              </span>
            </div>
          </div>
        </header>

        {/* ========================================================= */}
        {/* ÁREA DE CONTENIDO CENTRAL                                 */}
        {/* ========================================================= */}
        <main className="flex-1 min-w-0 px-3 pt-24 pb-3 sm:px-5 sm:pt-24 sm:pb-5 flex flex-col gap-4 max-w-7xl mx-auto w-full">
          {processingError && (
            <div
              role="alert"
              className="rounded-lg border border-[#ff4d6d]/50 bg-[#ff4d6d]/10 px-3 py-2 font-mono text-xs text-[#ff8097]"
            >
              {processingError}
            </div>
          )}

          {/* Navegación móvil para pantallas pequeñas */}
          <div className="flex lg:hidden overflow-x-auto pb-1 gap-1 font-mono text-xs">
            <button
              onClick={() => setActiveTab("analizador")}
              className={`px-3 py-1.5 rounded whitespace-nowrap ${
                activeTab === "analizador" ? "bg-[#00e5ff] text-[#00363d] font-bold" : "bg-[#181b25] text-[#bac9cc]"
              }`}
            >
              Analizador
            </button>
            <button
              onClick={() => setActiveTab("parametros")}
              className={`px-3 py-1.5 rounded whitespace-nowrap ${
                activeTab === "parametros" ? "bg-[#00e5ff] text-[#00363d] font-bold" : "bg-[#181b25] text-[#bac9cc]"
              }`}
            >
              Parámetros
            </button>
            <button
              onClick={() => setActiveTab("cascada")}
              className={`px-3 py-1.5 rounded whitespace-nowrap ${
                activeTab === "cascada" ? "bg-[#00e5ff] text-[#00363d] font-bold" : "bg-[#181b25] text-[#bac9cc]"
              }`}
            >
              Cascada 3D
            </button>
            <button
              onClick={() => setActiveTab("telemetria")}
              className={`px-3 py-1.5 rounded whitespace-nowrap ${
                activeTab === "telemetria" ? "bg-[#00e5ff] text-[#00363d] font-bold" : "bg-[#181b25] text-[#bac9cc]"
              }`}
            >
              Telemetría
            </button>
          </div>

          {/* Disposición en Grid: Panel de Control (4 cols) + Visores DSP (8 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Panel de Control de Entrada y Canal */}
            <div className="min-w-0 lg:col-span-4 xl:col-span-4 flex flex-col gap-4">
              <ChannelControls
                durationSec={durationSec}
                setDurationSec={handleDurationChange}
                isRecording={isRecording}
                onToggleRecording={handleToggleRecording}
                elapsedSec={elapsedSec}
                options={channelOptions}
                onOptionsChange={handleOptionsChange}
                channelSimulationEnabled={channelSimulationEnabled}
                setChannelSimulationEnabled={handleToggleSimulation}
              />
            </div>

            {/* Columna Principal según la Pestaña Activa */}
            <div className="min-w-0 lg:col-span-8 xl:col-span-8 flex flex-col gap-4">
              {activeTab === "analizador" && (
                <>
                  {/* Gráfico 1: Osciloscopio Dominio del Tiempo */}
                  <OscilloscopeCanvas
                    originalSignal={originalSignal}
                    degradedSignal={degradedSignal}
                    sampleRate={channelOptions.sampleRate}
                    durationSec={durationSec}
                    isLiveMonitoring={isLiveMonitoring}
                    liveBuffer={liveBuffer}
                  />

                  {/* FASE 2: Métricas Reubicadas debajo del Osciloscopio */}
                  {metrics && <MetricCards metrics={metrics} />}

                  {/* Gráfico 2: Analizador de Espectro Dominio de la Frecuencia (FFT) */}
                  <SpectrumAnalyzerCanvas
                    inputFft={inputFft}
                    outputFft={outputFft}
                    f0={metrics ? metrics.f0 : 0}
                    telephoneFilterActive={channelSimulationEnabled && channelOptions.applyTelephoneFilter}
                    sampleRate={channelOptions.sampleRate}
                    isLiveMonitoring={isLiveMonitoring}
                    liveFreqBuffer={liveFreqBuffer}
                  />

                  {originalSignal.length > 0 && degradedSignal.length > 0 && (
                    <AudioPlayerDual
                      originalSignal={originalSignal}
                      degradedSignal={degradedSignal}
                      sampleRate={channelOptions.sampleRate}
                    />
                  )}
                </>
              )}

              {activeTab === "parametros" && (
                <div className="flex flex-col gap-4">
                  <div className="bg-[#181b25] p-5 rounded-xl border border-[#262a34] shadow-lg">
                    <h3 className="text-base font-bold text-[#dfe2ef] mb-2">
                      Análisis Paramétrico del Canal de Transmisión
                    </h3>
                    <p className="text-xs text-[#bac9cc] leading-relaxed mb-4">
                      Ajusta los deslizadores del panel de control para simular atenuación por distancia, ruido blanco gaussiano y filtrado telefónico ITU-T G.711. Observa el impacto sobre la relación señal/ruido (SNR) y la capacidad de Shannon-Hartley.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
                      <div className="bg-[#0a0e17] p-3 rounded border border-[#262a34]">
                        <span className="text-[#849396] block text-[10px]">Atenuación:</span>
                        <span className="text-xl font-bold text-[#ff8097]">
                          -{metrics?.attenuationDb.toFixed(1) || "0.0"} dB
                        </span>
                      </div>

                      <div className="bg-[#0a0e17] p-3 rounded border border-[#262a34]">
                        <span className="text-[#849396] block text-[10px]">SNR a la Salida:</span>
                        <span className="text-xl font-bold text-[#00e5ff]">
                          {metrics?.outputSnrDb.toFixed(1) || "0.0"} dB
                        </span>
                      </div>

                      <div className="bg-[#0a0e17] p-3 rounded border border-[#262a34]">
                        <span className="text-[#849396] block text-[10px]">Límite Shannon:</span>
                        <span className="text-xl font-bold text-[#c3f5ff]">
                          {metrics?.shannonCapacityKbps.toFixed(1) || "0.0"} Kbps
                        </span>
                      </div>
                    </div>
                  </div>

                  <SpectrumAnalyzerCanvas
                    inputFft={inputFft}
                    outputFft={outputFft}
                    f0={metrics ? metrics.f0 : 0}
                    telephoneFilterActive={channelSimulationEnabled && channelOptions.applyTelephoneFilter}
                    sampleRate={channelOptions.sampleRate}
                    isLiveMonitoring={isLiveMonitoring}
                    liveFreqBuffer={liveFreqBuffer}
                  />
                </div>
              )}

              {activeTab === "cascada" && (
                <WaterfallSpectrogramCanvas
                  signal={degradedSignal.length > 0 ? degradedSignal : originalSignal}
                  sampleRate={channelOptions.sampleRate}
                  durationSec={durationSec}
                />
              )}

              {activeTab === "telemetria" && (
                metrics ? (
                  <TelemetryTab metrics={metrics} options={channelOptions} />
                ) : (
                  <div className="bg-[#181b25] p-8 rounded-xl border border-[#262a34] text-center font-mono text-sm text-[#849396]">
                    Realiza una captura de voz con el micrófono para calcular la telemetría y curva de Shannon.
                  </div>
                )
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
