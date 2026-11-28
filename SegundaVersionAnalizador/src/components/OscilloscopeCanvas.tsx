/**
 * @license
 * DSP-LAB Telecom Core v2.4
 * Componente: Osciloscopio Digital Doble Canal (CH1: Original, CH2: Canal Simulado).
 * Renderizado en HTML5 Canvas con retícula milimétrica, cursores delta t y sincronización.
 */

import React, { useRef, useEffect, useState } from "react";
import { Sliders, Timer, Pause, Play } from "lucide-react";

interface OscilloscopeCanvasProps {
  originalSignal: Float32Array;
  degradedSignal: Float32Array;
  sampleRate: number;
  durationSec: number;
  isLiveMonitoring: boolean;
  liveBuffer?: Float32Array;
}

export const OscilloscopeCanvas: React.FC<OscilloscopeCanvasProps> = ({
  originalSignal,
  degradedSignal,
  sampleRate,
  durationSec,
  isLiveMonitoring,
  liveBuffer,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isFrozen, setIsFrozen] = useState(false);
  const [voltageScale, setVoltageScale] = useState<number>(1.0); // 1.0 = 200mV/div base
  const [timeDivMs, setTimeDivMs] = useState<number>(500); // 500 ms/div
  const [cursorX, setCursorX] = useState<number | null>(null);
  const [zoomLevel, setZoomLevel] = useState<number>(1.0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId: number;

    const render = () => {
      const width = canvas.width;
      const height = canvas.height;
      const midY = height / 2;

      // Limpiar fondo estilo rack oscuro
      ctx.fillStyle = "#0a0e17";
      ctx.fillRect(0, 0, width, height);

      // 1. Dibujar Retícula Milimétrica de Laboratorio (Graticule)
      ctx.strokeStyle = "#1c2230";
      ctx.lineWidth = 1;

      // Divisiones verticales (10 divisiones de tiempo)
      const numDivsX = 10;
      const divWidth = width / numDivsX;
      for (let i = 1; i < numDivsX; i++) {
        const x = i * divWidth;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();

        // Puntos de calibración en subdivisiones
        ctx.fillStyle = "#262e40";
        for (let j = 1; j < 8; j++) {
          const py = (j * height) / 8;
          ctx.fillRect(x - 1, py - 1, 2, 2);
        }
      }

      // Divisiones horizontales (8 divisiones de voltaje)
      const numDivsY = 8;
      const divHeight = height / numDivsY;
      for (let j = 1; j < numDivsY; j++) {
        const y = j * divHeight;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // Eje central de referencia (0.00 V) punteado
      ctx.strokeStyle = "#3b494c";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Señales a graficar
      let sig1 = originalSignal;
      let sig2 = degradedSignal;

      if (isLiveMonitoring && liveBuffer && liveBuffer.length > 0 && !isFrozen) {
        sig1 = liveBuffer;
        sig2 = liveBuffer;
      }

      if (sig1 && sig1.length > 0) {
        const totalSamples = sig1.length;
        const step = Math.max(1, Math.floor(totalSamples / width));

        // CH2: Canal Simulado (Coral degradado con AWGN)
        if (sig2 && sig2.length > 0 && !isLiveMonitoring) {
          ctx.strokeStyle = "rgba(255, 77, 109, 0.75)";
          ctx.lineWidth = 1.6;
          ctx.beginPath();

          for (let x = 0; x < width; x++) {
            const idx = Math.min(totalSamples - 1, Math.floor(x * step));
            const val = sig2[idx] * voltageScale;
            const y = midY - val * (height * 0.42);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }

        // CH1: Señal Original Pura (Cyan Phosphor)
        ctx.strokeStyle = "#00e5ff";
        ctx.lineWidth = 2.0;
        ctx.beginPath();

        for (let x = 0; x < width; x++) {
          const idx = Math.min(totalSamples - 1, Math.floor(x * step));
          const val = sig1[idx] * voltageScale;
          const y = midY - val * (height * 0.42);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else {
        // Estado inicial: línea plana (0 V)
        ctx.strokeStyle = "rgba(0, 229, 255, 0.5)";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(width, midY);
        ctx.stroke();
      }

      // 2. Cursor de Medición Interactiva
      if (cursorX !== null && cursorX >= 0 && cursorX <= width) {
        ctx.strokeStyle = "rgba(0, 229, 255, 0.6)";
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(cursorX, 0);
        ctx.lineTo(cursorX, height);
        ctx.stroke();
        ctx.setLineDash([]);

        // Etiqueta del cursor
        const timeFraction = cursorX / width;
        const timeMs = Math.round((timeFraction * durationSec / zoomLevel) * 1000 * 10) / 10;
        ctx.fillStyle = "#1c1f29";
        ctx.fillRect(Math.min(width - 85, cursorX + 6), 12, 78, 18);
        ctx.strokeStyle = "#00e5ff";
        ctx.strokeRect(Math.min(width - 85, cursorX + 6), 12, 78, 18);
        ctx.fillStyle = "#00e5ff";
        ctx.font = "10px 'JetBrains Mono', monospace";
        ctx.fillText(`t: ${timeMs}ms`, Math.min(width - 85, cursorX + 6) + 6, 25);
      }

      if (!isFrozen && isLiveMonitoring) {
        animId = requestAnimationFrame(render);
      }
    };

    render();

    return () => {
      if (animId) cancelAnimationFrame(animId);
    };
  }, [originalSignal, degradedSignal, sampleRate, durationSec, isLiveMonitoring, liveBuffer, isFrozen, voltageScale, cursorX, zoomLevel]);

  const toggleVoltageScale = () => {
    setVoltageScale((prev) => (prev === 1.0 ? 1.8 : prev === 1.8 ? 0.6 : 1.0));
  };

  const toggleTimeDiv = () => {
    setTimeDivMs((prev) => (prev === 500 ? 250 : prev === 250 ? 1000 : 500));
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    const scaleX = canvas.width / rect.width;
    const x = (e.clientX - rect.left) * scaleX;
    setCursorX(x);
  };

  const handleMouseLeave = () => {
    setCursorX(null);
  };

  // Zoom interactivo con rueda del ratón (Wheel)
  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (e.deltaY < 0) {
      // Zoom in (máximo 8x)
      setZoomLevel((z) => Math.min(8.0, Math.round((z + 0.25) * 100) / 100));
    } else {
      // Zoom out (mínimo 1x)
      setZoomLevel((z) => Math.max(1.0, Math.round((z - 0.25) * 100) / 100));
    }
  };

  return (
    <div className="bg-[#181b25] rounded-xl p-3 sm:p-4 shadow-lg flex flex-col gap-2.5 border border-[#262a34]">
      {/* Barra de Herramientas del Osciloscopio */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#00e5ff]"></span>
            <h3 className="font-semibold text-sm sm:text-base text-[#dfe2ef] tracking-tight">
              Dominio del Tiempo
            </h3>
          </div>
          <div className="flex items-center gap-2 text-xs font-mono">
            <span className="flex items-center gap-1 text-[#00e5ff]">
              <span className="w-2 h-0.5 bg-[#00e5ff]"></span> CH1: Voz Original
            </span>
            <span className="flex items-center gap-1 text-[#ff8097]">
              <span className="w-2 h-0.5 bg-[#ff8097]"></span> CH2: Canal Simulado
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-xs font-mono">
          <div className="bg-[#0a0e17] px-2 py-1 rounded text-[#00e5ff] border border-[#262a34]">
            <span>Zoom: {zoomLevel.toFixed(2)}x</span>
          </div>
          {zoomLevel > 1.0 && (
            <button
              onClick={() => setZoomLevel(1.0)}
              className="px-1.5 py-1 rounded bg-[#262a34] text-[#849396] hover:text-[#dfe2ef]"
              type="button"
            >
              Reset
            </button>
          )}
          <button
            onClick={toggleVoltageScale}
            className="px-2 py-1 rounded bg-[#1c1f29] hover:bg-[#262a34] text-[#dfe2ef] flex items-center gap-1 transition-colors border border-[#31353f]"
            type="button"
            title="Cambiar escala vertical de voltaje"
          >
            <Sliders className="w-3.5 h-3.5 text-[#00e5ff]" />
            <span>{voltageScale === 1.0 ? "200 mV/div" : voltageScale === 1.8 ? "100 mV/div" : "500 mV/div"}</span>
          </button>
          <button
            onClick={toggleTimeDiv}
            className="px-2 py-1 rounded bg-[#1c1f29] hover:bg-[#262a34] text-[#dfe2ef] flex items-center gap-1 transition-colors border border-[#31353f]"
            type="button"
            title="Cambiar base temporal horizontal"
          >
            <Timer className="w-3.5 h-3.5 text-[#00e5ff]" />
            <span>{timeDivMs} ms/div</span>
          </button>
          <button
            onClick={() => setIsFrozen((f) => !f)}
            className={`px-2 py-1 rounded font-bold flex items-center gap-1 transition-colors border ${
              isFrozen
                ? "bg-[#ff4d6d]/20 text-[#ffb4ab] border-[#ff4d6d]"
                : "bg-[#262a34] text-[#00e5ff] hover:bg-[#31353f] border-[#31353f]"
            }`}
            type="button"
            title="Congelar oscilograma"
          >
            {isFrozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            <span>{isFrozen ? "RESUME" : "FREEZE"}</span>
          </button>
        </div>
      </div>

      {/* Escala Superior Externa (Fuera de la onda) */}
      <div className="flex justify-between items-center font-mono text-[11px] text-[#849396] px-2 py-1 bg-[#0a0e17] rounded-md border border-[#1c1f29]">
        <span>Voltaje Máx: <strong className="text-[#dfe2ef]">+1.00 V</strong></span>
        <span className="text-[#00e5ff]">BASE TEMPORAL: {timeDivMs} ms/div (Rueda del ratón para Zoom)</span>
        <span>Muestreo: <strong className="text-[#bac9cc]">{sampleRate.toLocaleString()} Hz</strong></span>
      </div>

      {/* Visor Canvas del Osciloscopio (Limpio, sin textos superpuestos en la onda) */}
      <div className="relative w-full h-56 sm:h-64 bg-[#0a0e17] rounded-lg overflow-hidden border border-[#1c1f29]">
        <canvas
          ref={canvasRef}
          width={1000}
          height={260}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          onWheel={handleWheel}
          className="w-full h-full cursor-crosshair block"
        />
      </div>

      {/* Escala Inferior Externa (Fuera de la onda) */}
      <div className="flex justify-between items-center font-mono text-[11px] text-[#849396] px-2 py-1 bg-[#0a0e17] rounded-md border border-[#1c1f29]">
        <span>t = 0.0 s</span>
        <span className="text-[#bac9cc]">Referencia Central: 0.00 V (Trigger: CH1)</span>
        <span>t = {(durationSec / zoomLevel).toFixed(2)} s</span>
      </div>
    </div>
  );
};
