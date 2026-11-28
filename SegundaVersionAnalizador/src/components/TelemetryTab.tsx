/**
 * @license
 * DSP-LAB Telecom Core v2.4
 * Componente: Vista de Telemetría Avanzada & Curva de Capacidad de Shannon-Hartley.
 */

import React from "react";
import { ChannelMetrics, ChannelSimulationOptions } from "../dsp/telecomCore";

interface TelemetryTabProps {
  metrics: ChannelMetrics;
  options: ChannelSimulationOptions;
}

export const TelemetryTab: React.FC<TelemetryTabProps> = ({ metrics, options }) => {
  // Generar puntos para la curva de Shannon C = B * log2(1 + S/N)
  // en función de SNR de -30 dB a +40 dB
  const snrRange: number[] = [];
  const capacityPoints: { snrDb: number; capacityKbps: number }[] = [];
  const B = options.applyTelephoneFilter ? 3100 : metrics.effectiveBandwidth;

  for (let snr = -20; snr <= 40; snr += 2) {
    snrRange.push(snr);
    const snrLinear = Math.pow(10, snr / 10);
    const capBps = B * (Math.log(1 + snrLinear) / Math.LN2);
    capacityPoints.push({ snrDb: snr, capacityKbps: capBps / 1000 });
  }

  const maxCap = capacityPoints[capacityPoints.length - 1].capacityKbps;

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-[#181b25] p-4 sm:p-5 rounded-xl border border-[#262a34] shadow-lg">
        <div className="flex items-center justify-between pb-3 border-b border-[#262a34]">
          <div>
            <h3 className="text-base font-bold text-[#dfe2ef]">
              Curva de Capacidad de Shannon-Hartley: C vs SNR
            </h3>
            <p className="text-xs font-mono text-[#849396]">
              C = B · log₂(1 + S/N) con Ancho de Banda B = {B.toLocaleString()} Hz
            </p>
          </div>
          <span className="font-mono text-xs text-[#00e5ff] bg-[#00e5ff]/10 px-2 py-1 rounded border border-[#00e5ff]/30">
            Punto Operativo Actual: {metrics.outputSnrDb.toFixed(1)} dB → {metrics.shannonCapacityKbps.toFixed(1)} Kbps
          </span>
        </div>

        {/* Gráfico SVG de la curva de Shannon */}
        <div className="relative w-full h-64 bg-[#0a0e17] rounded-lg mt-3 p-3 overflow-hidden border border-[#1c1f29]">
          <svg className="w-full h-full" viewBox="0 0 600 200" preserveAspectRatio="none">
            {/* Cuadrícula */}
            <line x1="50" y1="20" x2="50" y2="170" stroke="#1c2230" strokeWidth="1" />
            <line x1="180" y1="20" x2="180" y2="170" stroke="#1c2230" strokeWidth="1" />
            <line x1="310" y1="20" x2="310" y2="170" stroke="#1c2230" strokeWidth="1" />
            <line x1="440" y1="20" x2="440" y2="170" stroke="#1c2230" strokeWidth="1" />
            <line x1="570" y1="20" x2="570" y2="170" stroke="#1c2230" strokeWidth="1" />

            <line x1="50" y1="170" x2="570" y2="170" stroke="#3b494c" strokeWidth="1.5" />
            <line x1="50" y1="120" x2="570" y2="120" stroke="#1c2230" strokeWidth="1" strokeDasharray="2,2" />
            <line x1="50" y1="70" x2="570" y2="70" stroke="#1c2230" strokeWidth="1" strokeDasharray="2,2" />
            <line x1="50" y1="20" x2="570" y2="20" stroke="#1c2230" strokeWidth="1" strokeDasharray="2,2" />

            {/* Trazo de la curva de capacidad */}
            <path
              d={capacityPoints
                .map((p, idx) => {
                  const x = 50 + ((p.snrDb - (-20)) / (40 - (-20))) * (570 - 50);
                  const y = 170 - (p.capacityKbps / maxCap) * (170 - 20);
                  return `${idx === 0 ? "M" : "L"} ${x} ${y}`;
                })
                .join(" ")}
              fill="none"
              stroke="#00e5ff"
              strokeWidth="2.5"
            />

            {/* Punto de trabajo actual */}
            {(() => {
              const currentX = Math.max(
                50,
                Math.min(570, 50 + ((metrics.outputSnrDb - (-20)) / (40 - (-20))) * (570 - 50))
              );
              const currentY = Math.max(
                20,
                Math.min(170, 170 - (metrics.shannonCapacityKbps / maxCap) * (170 - 20))
              );
              return (
                <g>
                  <circle cx={currentX} cy={currentY} r="6" fill="#ff4d6d" stroke="#ffffff" strokeWidth="2" />
                  <line
                    x1={currentX}
                    y1={currentY}
                    x2={currentX}
                    y2="170"
                    stroke="#ff4d6d"
                    strokeDasharray="2,2"
                    strokeWidth="1.5"
                  />
                  <line
                    x1="50"
                    y1={currentY}
                    x2={currentX}
                    y2={currentY}
                    stroke="#ff4d6d"
                    strokeDasharray="2,2"
                    strokeWidth="1.5"
                  />
                  <text
                    x={Math.min(480, currentX + 8)}
                    y={Math.max(35, currentY - 8)}
                    fill="#ff4d6d"
                    fontSize="9"
                    fontFamily="monospace"
                    fontWeight="bold"
                  >
                    OP: {metrics.outputSnrDb.toFixed(1)}dB, {metrics.shannonCapacityKbps.toFixed(1)}k
                  </text>
                </g>
              );
            })()}
          </svg>

          {/* Ejes y Etiquetas */}
          <div className="flex justify-between font-mono text-[10px] text-[#849396] px-12 mt-1">
            <span>-20 dB</span>
            <span>-5 dB</span>
            <span>+10 dB</span>
            <span>+25 dB</span>
            <span>+40 dB (SNR)</span>
          </div>
        </div>
      </div>

      {/* Matriz Comparativa Detallada de Enlace */}
      <div className="bg-[#181b25] p-4 rounded-xl border border-[#262a34]">
        <h4 className="text-sm font-bold text-[#dfe2ef] mb-3">
          Balance de Potencia y Presupuesto de Enlace (Link Budget)
        </h4>
        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs border border-[#262a34]">
            <thead className="bg-[#1c1f29] text-[#00e5ff]">
              <tr>
                <th className="p-2 border border-[#262a34]">Parámetro</th>
                <th className="p-2 border border-[#262a34]">Valor Canal A (Fuente)</th>
                <th className="p-2 border border-[#262a34]">Valor Canal B (Salida)</th>
                <th className="p-2 border border-[#262a34]">Delta / Impacto</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#262a34] text-[#bac9cc]">
              <tr>
                <td className="p-2 text-[#dfe2ef] font-semibold">Potencia de Señal</td>
                <td className="p-2">{metrics.dbfs.toFixed(1)} dBFS</td>
                <td className="p-2">{(metrics.dbfs - metrics.attenuationDb).toFixed(1)} dBFS</td>
                <td className="p-2 text-[#ff8097]">-{metrics.attenuationDb.toFixed(1)} dB (Atenuación)</td>
              </tr>
              <tr>
                <td className="p-2 text-[#dfe2ef] font-semibold">Ruido de Fondo</td>
                <td className="p-2">&lt; -84.0 dBFS (Piso PCM)</td>
                <td className="p-2">{(metrics.dbfs - metrics.attenuationDb - metrics.outputSnrDb).toFixed(1)} dBFS</td>
                <td className="p-2 text-[#ff8097]">Inyección AWGN activa</td>
              </tr>
              <tr>
                <td className="p-2 text-[#dfe2ef] font-semibold">Ancho de Banda (B)</td>
                <td className="p-2">22,050 Hz (Nyquist completo)</td>
                <td className="p-2">{options.applyTelephoneFilter ? "3,100 Hz (PSTN)" : `${metrics.effectiveBandwidth} Hz`}</td>
                <td className="p-2 text-[#00e5ff]">{options.applyTelephoneFilter ? "Filtro 300-3400 Hz" : "Banda base"}</td>
              </tr>
              <tr>
                <td className="p-2 text-[#dfe2ef] font-semibold">Capacidad Máxima (C)</td>
                <td className="p-2">&gt; 350.0 Kbps</td>
                <td className="p-2">{metrics.shannonCapacityKbps.toFixed(1)} Kbps</td>
                <td className="p-2 text-[#c3f5ff]">Límite Shannon-Hartley</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
