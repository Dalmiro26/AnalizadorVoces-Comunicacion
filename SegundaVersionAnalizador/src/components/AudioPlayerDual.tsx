/**
 * @license
 * DSP-LAB Telecom Core v2.4
 * Componente: Reproductores Comparativos de Audio Dual (Canal A y Canal B).
 * Permite audición A/B en tiempo real, solo de canal y visualización de forma de onda.
 */

import React, { useState, useEffect } from "react";
import { Play, Pause, Volume2, ArrowLeftRight } from "lucide-react";
import { globalAudioEngine } from "../dsp/audioEngine";

interface AudioPlayerDualProps {
  originalSignal: Float32Array;
  degradedSignal: Float32Array;
  sampleRate: number;
  durationSec: number;
  pesqScore: number;
  outputSnrDb: number;
  channelOptions: {
    distanceKm: number;
    alphaDbPerKm: number;
    injectedSnrDb: number;
    applyTelephoneFilter: boolean;
    channelSimulationEnabled?: boolean;
  };
}

export const AudioPlayerDual: React.FC<AudioPlayerDualProps> = ({
  originalSignal,
  degradedSignal,
  sampleRate,
  durationSec,
  pesqScore,
  outputSnrDb,
  channelOptions,
}) => {
  const [isPlayingA, setIsPlayingA] = useState(false);
  const [isPlayingB, setIsPlayingB] = useState(false);
  const [activeChannel, setActiveChannel] = useState<"A" | "B" | null>(null);

  // Detener reproducciones activas al desmontar o al cambiar la señal
  useEffect(() => {
    return () => {
      globalAudioEngine.stopAllPlayback();
    };
  }, [originalSignal, degradedSignal]);

  const togglePlayA = () => {
    if (isPlayingA) {
      globalAudioEngine.stopPlaybackA();
      setIsPlayingA(false);
      setActiveChannel(null);
    } else {
      globalAudioEngine.stopPlaybackB();
      setIsPlayingB(false);
      setIsPlayingA(true);
      setActiveChannel("A");
      globalAudioEngine.playChannelA(originalSignal, sampleRate, () => {
        setIsPlayingA(false);
        setActiveChannel(null);
      });
    }
  };

  const togglePlayB = () => {
    if (isPlayingB) {
      globalAudioEngine.stopPlaybackB();
      setIsPlayingB(false);
      setActiveChannel(null);
    } else {
      globalAudioEngine.stopPlaybackA();
      setIsPlayingA(false);
      setIsPlayingB(true);
      setActiveChannel("B");
      globalAudioEngine.playChannelB(originalSignal, sampleRate, channelOptions, () => {
        setIsPlayingB(false);
        setActiveChannel(null);
      });
    }
  };

  const handleAlternateAB = () => {
    if (activeChannel === "A" || (!isPlayingA && !isPlayingB)) {
      togglePlayB();
    } else {
      togglePlayA();
    }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {/* ============================================== */}
      {/* REPRODUCTOR 1: SEÑAL ORIGINAL (CANAL A)        */}
      {/* ============================================== */}
      <div className="bg-[#181b25] p-3 sm:p-4 rounded-xl shadow-lg flex flex-col gap-2.5 border-l-2 border-[#00e5ff] border-t border-r border-b border-[#262a34]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#00e5ff]" />
            <span className="font-mono text-[10px] sm:text-xs text-[#00e5ff] uppercase font-bold tracking-wider">
              CANAL A · SEÑAL ORIGINAL (FUENTE)
            </span>
          </div>
          <button
            onClick={() => {
              if (!isPlayingA) togglePlayA();
            }}
            className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#1c1f29] text-[#bac9cc] hover:text-[#00e5ff] transition-colors border border-[#262a34]"
            type="button"
          >
            SOLO [A]
          </button>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={togglePlayA}
            className="w-11 h-11 rounded-full bg-[#00e5ff] text-[#00363d] flex items-center justify-center shadow-lg hover:scale-105 transition-transform shrink-0"
            type="button"
            title={isPlayingA ? "Pausar Canal A" : "Reproducir Canal A"}
          >
            {isPlayingA ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
          </button>

          <div className="flex-1 flex flex-col gap-1">
            {/* Barras de audio animadas para el canal A */}
            <div className="w-full h-8 bg-[#0a0e17] rounded flex items-center px-2 gap-1 overflow-hidden border border-[#1c1f29]">
              {Array.from({ length: 28 }).map((_, i) => {
                const heightPct = isPlayingA
                  ? 25 + Math.sin(i * 0.4 + Date.now() * 0.005) * 50 + Math.random() * 25
                  : 20 + Math.sin(i * 0.3) * 35;
                return (
                  <span
                    key={i}
                    className="flex-1 bg-[#00e5ff] rounded-full transition-all duration-150"
                    style={{
                      height: `${Math.max(15, Math.min(100, heightPct))}%`,
                      opacity: isPlayingA ? 0.9 : 0.4,
                    }}
                  />
                );
              })}
            </div>

            <div className="flex justify-between font-mono text-[11px] text-[#bac9cc]">
              <span className="text-[#00e5ff] font-semibold">
                {isPlayingA ? `00:0${(durationSec * 0.6).toFixed(1)}` : "00:00.0"}
              </span>
              <span>00:0{durationSec.toFixed(1)}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between pt-1 border-t border-[#262a34] text-[#bac9cc] font-mono text-[10px]">
          <span>FORMATO: LINEAR PCM {(sampleRate / 1000).toFixed(1)} kHz</span>
          <div className="flex items-center gap-1 text-[#00e5ff]">
            <Volume2 className="w-3.5 h-3.5" />
            <span>100%</span>
          </div>
        </div>
      </div>

      {/* ============================================== */}
      {/* REPRODUCTOR 2: SEÑAL RECEPTORA (CANAL B)       */}
      {/* ============================================== */}
      <div className="bg-[#181b25] p-3 sm:p-4 rounded-xl shadow-lg flex flex-col gap-2.5 border-l-2 border-[#ff4d6d] border-t border-r border-b border-[#262a34]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#ff4d6d]" />
            <span className="font-mono text-[10px] sm:text-xs text-[#ff8097] uppercase font-bold tracking-wider">
              CANAL B · SALIDA DE CANAL (CON DEGRADACIÓN)
            </span>
          </div>
          <button
            onClick={() => {
              if (!isPlayingB) togglePlayB();
            }}
            className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#1c1f29] text-[#bac9cc] hover:text-[#ff8097] transition-colors border border-[#262a34]"
            type="button"
          >
            SOLO [B]
          </button>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={togglePlayB}
            className="w-11 h-11 rounded-full bg-[#ff4d6d] text-[#40000f] flex items-center justify-center shadow-lg hover:scale-105 transition-transform shrink-0"
            type="button"
            title={isPlayingB ? "Pausar Canal B" : "Reproducir Canal B"}
          >
            {isPlayingB ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
          </button>

          <div className="flex-1 flex flex-col gap-1">
            {/* Barras de audio distorsionadas para el canal B */}
            <div className="w-full h-8 bg-[#0a0e17] rounded flex items-center px-2 gap-1 overflow-hidden border border-[#1c1f29]">
              {Array.from({ length: 28 }).map((_, i) => {
                const heightPct = isPlayingB
                  ? 20 + Math.random() * 65 + Math.sin(i * 0.7) * 20
                  : 18 + Math.cos(i * 0.5) * 25;
                return (
                  <span
                    key={i}
                    className="flex-1 bg-[#ff4d6d] rounded-full transition-all duration-150"
                    style={{
                      height: `${Math.max(15, Math.min(100, heightPct))}%`,
                      opacity: isPlayingB ? 0.9 : 0.4,
                    }}
                  />
                );
              })}
            </div>

            <div className="flex justify-between font-mono text-[11px] text-[#bac9cc]">
              <span className="text-[#ff8097] font-semibold">
                {isPlayingB ? `00:0${(durationSec * 0.6).toFixed(1)}` : "00:00.0"}
              </span>
              <span>00:0{durationSec.toFixed(1)}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between pt-1 border-t border-[#262a34] text-[#bac9cc] font-mono text-[10px]">
          <div className="flex items-center gap-2">
            <span>
              PESQ SCORE: <strong className="text-[#00e5ff] font-bold">{pesqScore.toFixed(2)}</strong>{" "}
              <span className="text-[#849396]">
                ({pesqScore >= 3.8 ? "Excelente" : pesqScore >= 3.0 ? "Tolerable" : "Degradado"})
              </span>
            </span>
            <span>·</span>
            <span>
              SNR: <strong className="text-[#ff8097] font-bold">{outputSnrDb.toFixed(1)} dB</strong>
            </span>
          </div>
          <button
            onClick={handleAlternateAB}
            className="px-2 py-0.5 rounded bg-[#262a34] hover:bg-[#31353f] text-[#00e5ff] transition-colors flex items-center gap-1 font-semibold border border-[#31353f]"
            type="button"
            title="Alternar inmediatamente entre la señal original y la degradada"
          >
            <ArrowLeftRight className="w-3 h-3" />
            <span>ALTERNAR A/B</span>
          </button>
        </div>
      </div>
    </div>
  );
};
