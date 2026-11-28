import React, { useEffect, useState } from "react";
import { Pause, Play, Volume2 } from "lucide-react";
import { globalAudioEngine } from "../dsp/audioEngine";

interface AudioPlayerDualProps {
  originalSignal: Float32Array;
  degradedSignal: Float32Array;
  sampleRate: number;
}

export const AudioPlayerDual: React.FC<AudioPlayerDualProps> = ({
  originalSignal,
  degradedSignal,
  sampleRate,
}) => {
  const [playingChannel, setPlayingChannel] = useState<"A" | "B" | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const durationSec = originalSignal.length / sampleRate;

  useEffect(() => {
    return () => globalAudioEngine.stopAllPlayback();
  }, [originalSignal, degradedSignal]);

  const playChannel = async (channel: "A" | "B") => {
    if (playingChannel === channel) {
      if (channel === "A") globalAudioEngine.stopPlaybackA();
      else globalAudioEngine.stopPlaybackB();
      setPlayingChannel(null);
      return;
    }

    if (channel === "A") globalAudioEngine.stopPlaybackB();
    else globalAudioEngine.stopPlaybackA();
    setPlayingChannel(null);
    setPlaybackError(null);

    try {
      await globalAudioEngine.resumeAudioContext();
      const onEnded = () => setPlayingChannel(null);
      if (channel === "A") {
        globalAudioEngine.playChannelA(originalSignal, sampleRate, onEnded);
      } else {
        globalAudioEngine.playProcessedChannelB(degradedSignal, sampleRate, onEnded);
      }
      setPlayingChannel(channel);
    } catch (error) {
      console.error(`No se pudo reproducir el Canal ${channel}:`, error);
      setPlaybackError("No se pudo iniciar la reproducción de audio.");
    }
  };

  return (
    <section className="grid w-full min-w-0 grid-cols-1 gap-3 md:grid-cols-2" aria-label="Reproductores de audio">
      <article className="min-w-0 rounded-xl border border-[#00e5ff]/40 bg-[#181b25] p-4 shadow-lg">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-mono text-xs font-bold tracking-wide text-[#00e5ff]">
            CANAL A · VOZ ORIGINAL
          </h3>
          <span className="font-mono text-[10px] text-[#849396]">PCM · {(sampleRate / 1000).toFixed(1)} kHz</span>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void playChannel("A")}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#00e5ff] text-[#00363d] transition-transform hover:scale-105"
            aria-label={playingChannel === "A" ? "Detener Canal A" : "Reproducir Canal A"}
          >
            {playingChannel === "A" ? <Pause className="h-5 w-5 fill-current" /> : <Play className="ml-0.5 h-5 w-5 fill-current" />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex h-8 items-center gap-1 overflow-hidden rounded border border-[#262a34] bg-[#0a0e17] px-2">
              {Array.from({ length: 28 }, (_, index) => (
                <span
                  key={index}
                  className="h-2 flex-1 rounded-full bg-[#00e5ff] opacity-60"
                />
              ))}
            </div>
            <div className="mt-1 flex justify-between font-mono text-[10px] text-[#849396]">
              <span>{playingChannel === "A" ? "REPRODUCIENDO" : "LISTO"}</span>
              <span>{durationSec.toFixed(2)} s</span>
            </div>
          </div>
          <Volume2 className="h-4 w-4 shrink-0 text-[#00e5ff]" />
        </div>
      </article>

      <article className="min-w-0 rounded-xl border border-[#ff4d6d]/40 bg-[#181b25] p-4 shadow-lg">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-mono text-xs font-bold tracking-wide text-[#ff8097]">
            CANAL B · SEÑAL PROCESADA
          </h3>
          <span className="font-mono text-[10px] text-[#849396]">Atenuación · AWGN · Filtro</span>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void playChannel("B")}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#ff4d6d] text-[#40000f] transition-transform hover:scale-105"
            aria-label={playingChannel === "B" ? "Detener Canal B" : "Reproducir Canal B"}
          >
            {playingChannel === "B" ? <Pause className="h-5 w-5 fill-current" /> : <Play className="ml-0.5 h-5 w-5 fill-current" />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex h-8 items-center gap-1 overflow-hidden rounded border border-[#262a34] bg-[#0a0e17] px-2">
              {Array.from({ length: 28 }, (_, index) => (
                <span
                  key={index}
                  className="h-2 flex-1 rounded-full bg-[#ff4d6d] opacity-60"
                />
              ))}
            </div>
            <div className="mt-1 flex justify-between font-mono text-[10px] text-[#849396]">
              <span>{playingChannel === "B" ? "REPRODUCIENDO" : "LISTO"}</span>
              <span>{durationSec.toFixed(2)} s</span>
            </div>
          </div>
          <Volume2 className="h-4 w-4 shrink-0 text-[#ff8097]" />
        </div>
      </article>

      {playbackError && (
        <p className="col-span-full text-xs text-[#ff8097]" role="alert">
          {playbackError}
        </p>
      )}
    </section>
  );
};
