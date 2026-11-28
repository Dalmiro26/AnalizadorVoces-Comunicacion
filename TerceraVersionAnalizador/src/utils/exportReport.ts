/**
 * @license
 * DSP-LAB Telecom Core v2.4
 * Módulo de Exportación de Resultados Técnicos:
 * - Genera Reporte Técnico de Laboratorio en formato PDF usando jsPDF.
 * - Exporta series temporales y espectro FFT en formato CSV para análisis en Python / MATLAB.
 */

import { jsPDF } from "jspdf";
import { ChannelMetrics, ChannelSimulationOptions, FFTResult } from "../dsp/telecomCore";

export interface ExportReportData {
  metrics: ChannelMetrics;
  options: ChannelSimulationOptions;
  sampleRate: number;
  durationSec: number;
  profileName: string;
  originalSignal: Float32Array;
  degradedSignal: Float32Array;
  inputFft: FFTResult;
  outputFft: FFTResult;
}

/**
 * Genera un reporte técnico formal en formato PDF con diseño de ingeniería.
 */
export function generateTechnicalPdfReport(data: ExportReportData): void {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const { metrics, options, sampleRate, durationSec, profileName } = data;
  const now = new Date();
  const dateStr = now.toLocaleDateString("es-ES", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  // 1. Cabecera Institucional
  doc.setFillColor(15, 19, 28); // #0f131c
  doc.rect(0, 0, 210, 36, "F");

  doc.setTextColor(0, 229, 255); // Cyan #00e5ff
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("DSP-LAB — TELECOM CORE v2.4", 14, 15);

  doc.setTextColor(195, 245, 255);
  doc.setFontSize(11);
  doc.setFont("helvetica", "normal");
  doc.text("Reporte Técnico: Simulación de Canal y Análisis Espectral de Señales", 14, 22);

  doc.setTextColor(132, 147, 150);
  doc.setFontSize(8);
  doc.text(`Fecha de Emisión: ${dateStr}  |  Estación: 04-DSP  |  Fs: ${sampleRate} Hz (16-bit PCM)`, 14, 30);

  // 2. Metadatos de la Prueba
  let y = 46;
  doc.setTextColor(30, 41, 59);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("1. PARÁMETROS DEL ENTORNO Y CANAL FÍSICO", 14, y);

  y += 6;
  doc.setDrawColor(226, 232, 240);
  doc.line(14, y, 196, y);
  y += 6;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);

  const col1 = 14;
  const col2 = 110;

  doc.text(`• Perfil de Canal: ${profileName}`, col1, y);
  doc.text(`• Distancia de Enlace: ${options.distanceKm.toFixed(1)} km (α = ${options.alphaDbPerKm} dB/km)`, col2, y);
  y += 5.5;

  doc.text(`• Duración de Captura: ${durationSec.toFixed(1)} segundos`, col1, y);
  doc.text(`• Atenuación Acumulada: -${metrics.attenuationDb.toFixed(1)} dB (k = ${metrics.linearGain.toFixed(3)})`, col2, y);
  y += 5.5;

  doc.text(`• Filtro Telefónico: ${options.applyTelephoneFilter ? "Activo (300 - 3400 Hz, Butterworth)" : "Bypass (Paso Directo)"}`, col1, y);
  doc.text(`• Ruido AWGN Inyectado: ${options.injectedSnrDb.toFixed(1)} dB SNR (σ² = ${(metrics.noiseSigma * metrics.noiseSigma).toFixed(4)} V²)`, col2, y);
  y += 5.5;

  doc.text(`• Modelo de Desvanecimiento: ${options.fadingModel.toUpperCase()}`, col1, y);
  doc.text(`• Señal Analizada: Formato Linear PCM Mono`, col2, y);
  y += 10;

  // 3. Mediciones y Algoritmos DSP
  doc.setTextColor(30, 41, 59);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("2. TELEMETRÍA Y MÉTRICAS EXTRAÍDAS", 14, y);

  y += 6;
  doc.setDrawColor(226, 232, 240);
  doc.line(14, y, 196, y);
  y += 6;

  // Tabla con recuadros
  const drawMetricBox = (xPos: number, yPos: number, title: string, value: string, subtitle: string) => {
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(xPos, yPos, 42, 20, 1.5, 1.5, "F");
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(xPos, yPos, 42, 20, 1.5, 1.5, "D");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(title.toUpperCase(), xPos + 3, yPos + 4.5);

    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(value, xPos + 3, yPos + 11.5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(subtitle, xPos + 3, yPos + 17);
  };

  drawMetricBox(14, y, "Frec. Fundamental", `${metrics.f0.toFixed(1)} Hz`, `Periodo T₀: ${metrics.periodT0.toFixed(2)} ms`);
  drawMetricBox(59, y, "Clasificación", metrics.classification.category, `Timbre: ${metrics.classification.timbre}`);
  drawMetricBox(104, y, "Ancho Banda (B)", `${metrics.effectiveBandwidth} Hz`, `Rango: ${metrics.bwInf}-${metrics.bwSup} Hz`);
  drawMetricBox(149, y, "Potencia RMS", `${metrics.dbfs.toFixed(1)} dBFS`, `RMS: ${metrics.rms.toFixed(3)} V`);
  y += 24;

  drawMetricBox(14, y, "Capacidad (C)", `${metrics.shannonCapacityKbps.toFixed(1)} Kbps`, `Shannon-Hartley`);
  drawMetricBox(59, y, "Eficiencia (C/B)", `${metrics.spectralEfficiency.toFixed(1)} b/s/Hz`, `Límite Teórico`);
  drawMetricBox(104, y, "SNR Salida", `${metrics.outputSnrDb.toFixed(1)} dB`, `Relación S/N real`);
  drawMetricBox(149, y, "Calidad PESQ", `${metrics.pesqScore.toFixed(2)} / 4.5`, `Puntuación Objetiva`);
  y += 28;

  // 4. Fundamentación Teórica de Telecomunicaciones
  doc.setTextColor(30, 41, 59);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("3. FUNDAMENTO TEÓRICO Y FÓRMULAS APLICADAS", 14, y);

  y += 6;
  doc.setDrawColor(226, 232, 240);
  doc.line(14, y, 196, y);
  y += 6;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);

  const formulas = [
    {
      name: "• Teorema de Shannon-Hartley:",
      desc: "C = B · log₂(1 + S/N) [bps]. Cota teórica de capacidad de información libre de errores sobre canal analógico con ancho de banda B y ruido AWGN.",
    },
    {
      name: "• Atenuación en Líneas de Transmisión:",
      desc: "A_dB = α · d; Factor lineal: k = 10^(-A_dB / 20). Modela la disipación óhmica y dieléctrica acumulada a lo largo del cable o fibra.",
    },
    {
      name: "• Ruido Blanco Gaussiano Aditivo (AWGN):",
      desc: "Generado vía Transformada de Box-Muller: z = √(-2·ln(u₁))·cos(2π·u₂)·σ. Posee densidad espectral de potencia constante N₀/2 y distribución normal N(0, σ²).",
    },
    {
      name: "• Filtro Telefónico Paso-Banda (Norma ITU-T G.711):",
      desc: "Biquad IIR Butterworth de 4to orden con frecuencias de corte fc1 = 300 Hz y fc2 = 3,400 Hz. Limita el ancho de banda útil a B = 3,100 Hz.",
    },
    {
      name: "• Potencia Relativa a Escala Completa (dBFS):",
      desc: "dBFS = 20 · log₁₀(RMS / 1.0). Valor 0 dBFS corresponde a la máxima excursión numérica permitida antes del recorte (clipping).",
    },
  ];

  formulas.forEach((item) => {
    doc.setFont("helvetica", "bold");
    doc.text(item.name, 14, y);
    y += 4;
    doc.setFont("helvetica", "normal");
    const splitText = doc.splitTextToSize(item.desc, 182);
    doc.text(splitText, 18, y);
    y += splitText.length * 3.8 + 2;
  });

  // Pie de página
  doc.setDrawColor(203, 213, 225);
  doc.line(14, 280, 196, 280);
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text("DSP-LAB Telecom Core • Desarrollado para Comunicaciones de Datos • Procesamiento 100% en el Navegador", 14, 285);
  doc.text("Página 1 de 1", 185, 285);

  // Descargar archivo
  doc.save(`DSP_Reporte_Canal_${now.toISOString().slice(0, 10)}.pdf`);
}

/**
 * Exporta los datos numéricos en formato CSV para análisis en Python, Pandas o MATLAB.
 */
export function exportTelemetryCsv(data: ExportReportData): void {
  const { originalSignal, degradedSignal, sampleRate, inputFft, outputFft } = data;

  const rows: string[] = [];
  rows.push("# DSP-LAB TELECOM CORE - EXPORTACIÓN TELEMÉTRICA");
  rows.push(`# Fs: ${sampleRate} Hz`);
  rows.push(`# Fecha: ${new Date().toISOString()}`);
  rows.push("");
  rows.push("Tiempo_s,Amplitud_CH1_Original,Amplitud_CH2_Degradada");

  // Exportar hasta 2000 muestras representativas para evitar archivos gigantescos
  const step = Math.max(1, Math.floor(originalSignal.length / 2000));
  for (let i = 0; i < originalSignal.length; i += step) {
    const t = (i / sampleRate).toFixed(6);
    const s1 = originalSignal[i].toFixed(6);
    const s2 = degradedSignal[i] !== undefined ? degradedSignal[i].toFixed(6) : "0";
    rows.push(`${t},${s1},${s2}`);
  }

  rows.push("");
  rows.push("# ESPECTRO FFT (FRECUENCIA Y MAGNITUD)");
  rows.push("Frecuencia_Hz,Magnitud_CH1_dBFS,Magnitud_CH2_dBFS");

  const fftLen = Math.min(inputFft.frequencies.length, outputFft.frequencies.length);
  for (let k = 0; k < fftLen; k += 2) {
    const f = inputFft.frequencies[k].toFixed(2);
    const m1 = inputFft.magnitudesDb[k].toFixed(2);
    const m2 = outputFft.magnitudesDb[k].toFixed(2);
    rows.push(`${f},${m1},${m2}`);
  }

  const csvContent = "data:text/csv;charset=utf-8," + encodeURIComponent(rows.join("\n"));
  const link = document.createElement("a");
  link.setAttribute("href", csvContent);
  link.setAttribute("download", `telemetria_dsp_${Date.now()}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
