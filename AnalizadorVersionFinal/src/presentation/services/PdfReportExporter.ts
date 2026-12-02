/**
 * @license
 * DSP-LAB Telecom Core - Clean Architecture
 * Capa de Presentación (servicios del navegador): Exportador de Reportes Técnicos en PDF.
 *
 * Genera un reporte HTML editorial A4 vertical con datos 100% dinámicos, estilos
 * autocontenidos (sin dependencia de red), barra superior no imprimible y reglas
 * estrictas @page / @media print para garantizar una única página A4.
 */

import { TelemetryReportData } from "../../application/dtos/TelemetryReportModel";
import { IReportExporter } from "../../application/interfaces/IReportExporter";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function computeDynamicIds(data: TelemetryReportData, captureDate: Date): { docId: string; crc: string } {
  const { metrics, sampleRate, durationSec } = data;
  let hash = 0x811c9dc5;
  const seed = `${captureDate.getTime()}|${sampleRate}|${durationSec.toFixed(2)}|${metrics.f0}|${metrics.outputSnrDb}|${metrics.shannonCapacityKbps}`;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const unsigned = hash >>> 0;
  const code = unsigned.toString(36).toUpperCase().slice(0, 3).padStart(3, "0");
  return {
    docId: `DOC-ID: DSP-${captureDate.getFullYear()}-${code}`,
    crc: `0x${unsigned.toString(16).toUpperCase().padStart(8, "0")}`,
  };
}

export class PdfReportExporter implements IReportExporter {
  public export(data: TelemetryReportData): void {
    const { metrics, options, sampleRate, durationSec, profileName } = data;
    const isSimulationActive =
      data.simulationEnabled !== undefined
        ? data.simulationEnabled
        : profileName.toLowerCase().includes("simulado");

    const captureDate = data.capturedAt ?? new Date();
    const dateStr = captureDate.toLocaleDateString("es-ES", {
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    const { docId, crc } = computeDynamicIds(data, captureDate);

    // Parámetros reales del canal según estado de simulación o bypass
    const isPhoneFilterActive = isSimulationActive && options.applyTelephoneFilter;
    const filterLabel = isPhoneFilterActive
      ? "Activo (300 - 3400 Hz, Butterworth)"
      : "Inactivo / Bypass";

    const fadingMap: Record<string, string> = {
      none: "Ninguno (Línea de vista directa / AWGN)",
      rayleigh: "Rayleigh (Desvanecimiento multitrayecto)",
      rician: "Rician (LOS + Dispersión)",
    };
    const fadingLabel = isSimulationActive
      ? (fadingMap[options.fadingModel] ?? options.fadingModel.toUpperCase())
      : "Inactivo (Paso directo sin desvanecimiento)";

    const linkDistanceLabel = isSimulationActive
      ? `${options.distanceKm.toFixed(1)} km (α = ${options.alphaDbPerKm.toFixed(1)} dB/km)`
      : "0.0 km (Enlace directo / Bypass)";

    const attenuationLabel =
      metrics.attenuationDb > 0
        ? `-${metrics.attenuationDb.toFixed(1)} dB (k = ${metrics.linearGain.toPrecision(3)})`
        : `0.0 dB (k = ${metrics.linearGain.toPrecision(3)})`;

    const noiseSigmaSq = (metrics.noiseSigma * metrics.noiseSigma).toExponential(2);
    const awgnLabel = isSimulationActive
      ? `${options.injectedSnrDb.toFixed(1)} dB SNR (σ² = ${noiseSigmaSq} V²)`
      : `Inactivo (60.0 dB piso PCM, σ² = 0.00e+0 V²)`;

    const statusLabel = isSimulationActive
      ? "Simulación Completada (Canal Activo)"
      : "Paso Directo (Bypass)";
    const statusDotColor = isSimulationActive ? "#34d399" : "#38bdf8";

    // Sección 2: Valores de métricas
    const f0Display = metrics.f0 > 0 ? `${metrics.f0.toFixed(1)} Hz` : "Sin tono (—)";
    const t0Display = metrics.periodT0 > 0 ? `${metrics.periodT0.toFixed(2)} ms` : "—";
    const bandwidthChannelHz =
      metrics.channelBandwidthHz ?? (isPhoneFilterActive ? 3100 : Math.min(8000, Math.max(1000, metrics.effectiveBandwidth)));

    // Sección 3: Diagnóstico dinámico con cifras reales de la captura
    const diagAtenuacion = isSimulationActive
      ? isPhoneFilterActive
        ? `Se registra atenuación selectiva fuera de la banda telefónica (300–3400 Hz) por acción del filtro Butterworth de 4to orden (ITU-T G.711), concentrando el espectro efectivo hasta ${metrics.bwSup} Hz y con pérdida de enlace de -${metrics.attenuationDb.toFixed(1)} dB en ${options.distanceKm.toFixed(1)} km.`
        : `Con el filtro telefónico en bypass, la respuesta espectral se mantiene plana hasta Nyquist (${Math.round(sampleRate / 2)} Hz). El límite superior medido es ${metrics.bwSup} Hz y la atenuación de medio en ${options.distanceKm.toFixed(1)} km es de -${metrics.attenuationDb.toFixed(1)} dB.`
      : `Modo paso directo activo sin filtro limitador ni pérdidas de transmisión (0.0 dB). La envolvente espectral conserva íntegramente las componentes hasta ${metrics.bwSup} Hz.`;

    const snrImpactText =
      options.injectedSnrDb < 10
        ? "degrada severamente el margen de inmunidad al ruido"
        : options.injectedSnrDb < 20
          ? "reduce significativamente el margen de inmunidad al ruido"
          : "mantiene un margen controlado de inmunidad frente al ruido térmico";

    const diagRuido = isSimulationActive
      ? `El piso térmico AWGN configurado (${options.injectedSnrDb.toFixed(1)} dB SNR, σ = ${metrics.noiseSigma.toFixed(4)}) ${snrImpactText}, obteniendo una SNR de salida real de ${metrics.outputSnrDb.toFixed(1)} dB y un puntaje PESQ de ${metrics.pesqScore.toFixed(2)}/4.5.`
      : `Sin inyección de ruido AWGN en modo bypass; la relación señal/ruido de salida se sostiene en ${metrics.outputSnrDb.toFixed(1)} dB (piso PCM 16-bit), alcanzando un puntaje PESQ objetivo de ${metrics.pesqScore.toFixed(2)}/4.5.`;

    const clippingNote =
      metrics.dbfs > -3
        ? `con riesgo de saturación de pico (${metrics.dbfs.toFixed(1)} dBFS)`
        : `en zona lineal sin clipping (${metrics.dbfs.toFixed(1)} dBFS)`;

    const diagEnvolvente = `Clasificación detectada: ${metrics.classification.category} (${metrics.classification.timbre}, confianza ${(metrics.classification.confidence * 100).toFixed(1)}%) con banda eficaz de ${metrics.bwInf}–${metrics.bwSup} Hz (B = ${metrics.effectiveBandwidth} Hz), operando ${clippingNote}.`;

    // Sección 4: Plan MOD-01 a MOD-04 parametrizado con los valores de esta corrida
    const mod1Text =
      isSimulationActive && metrics.attenuationDb > 0
        ? `Incorporar una etapa de ecualización digital (FIR Zero-Forcing / LMS) para compensar la pérdida acumulada de -${metrics.attenuationDb.toFixed(1)} dB (en ${options.distanceKm.toFixed(1)} km) y linealizar la respuesta de fase en bordes de banda${isPhoneFilterActive ? " (300–3400 Hz)" : ""}.`
        : `Mantener etapa ecualizadora digital (FIR LMS) en espera activa para compensar futuras pérdidas de inserción o distorsión de fase si se habilita simulación de trayecto largo.`;

    const agcDelta = (-18 - metrics.dbfs).toFixed(1);
    const mod2Text = `Normalizar el nivel de entrada medido (${metrics.dbfs.toFixed(1)} dBFS) hacia un valor nominal de -18.0 dBFS (ajuste sugerido ${Number(agcDelta) >= 0 ? "+" : ""}${agcDelta} dB) previo a la cuantización, optimizando el rango dinámico y evitando elevación del piso térmico.`;

    const effectiveChannelSnr = isSimulationActive ? options.injectedSnrDb : metrics.outputSnrDb;
    const mod3Text = `Implementar codificación convolucional con decodificación Viterbi o Reed-Solomon (RS) dimensionada para proteger tramas frente a ráfagas de error en el canal AWGN con ${effectiveChannelSnr.toFixed(1)} dB SNR (SNR salida real ${metrics.outputSnrDb.toFixed(1)} dB).`;

    const mod4Text = `Emplear modulación digital QPSK o 16-QAM sobre el ancho de banda útil disponible (B = ${bandwidthChannelHz} Hz, límite C = ${metrics.shannonCapacityKbps.toFixed(1)} Kbps) asistida por filtro Nyquist Root-Raised Cosine (roll-off α = 0.35) para anular ISI.`;

    const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>Reporte Técnico - DSP-LAB Telecom Core</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    font-family: 'Inter', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    color: #1e293b;
    background: #e2e8f0;
    -webkit-font-smoothing: antialiased;
  }
  body {
    padding: 28px 16px;
    display: flex;
    flex-direction: column;
    align-items: center;
    min-height: 100vh;
  }
  .font-mono { font-family: 'JetBrains Mono', Menlo, Consolas, ui-monospace, monospace; }
  .tabular-nums { font-variant-numeric: tabular-nums; }

  /* Toolbar no imprimible */
  .no-print {
    width: 100%;
    max-width: 210mm;
    margin-bottom: 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: #ffffff;
    padding: 12px 20px;
    border-radius: 8px;
    border: 1px solid #cbd5e1;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
  }
  .toolbar-status {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    font-weight: 700;
    color: #475569;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .pulse-dot {
    width: 10px;
    height: 10px;
    border-radius: 9999px;
    background: #10b981;
    display: inline-block;
    animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
  }
  @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
  .print-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    background: #0284c7;
    color: #ffffff;
    border: none;
    border-radius: 6px;
    padding: 8px 16px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    box-shadow: 0 1px 3px rgba(2, 132, 199, 0.35);
    transition: background-color 0.15s ease;
  }
  .print-btn:hover { background: #0369a1; }

  /* Hoja A4 Vertical estricta */
  .a4-sheet {
    width: 210mm;
    min-height: 297mm;
    background: #ffffff;
    border: 1px solid #cbd5e1;
    box-shadow: 0 25px 50px -12px rgba(15, 23, 42, 0.25);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    font-size: 12.5px;
    line-height: 1.45;
  }

  /* Cabecera oscura */
  .report-header {
    background-color: #0b1329;
    background-image: radial-gradient(rgba(30, 41, 59, 0.7) 1px, transparent 1px);
    background-size: 16px 16px;
    color: #ffffff;
    padding: 24px 28px 20px;
  }
  .header-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 6px;
    gap: 12px;
  }
  .brand-title {
    margin: 0;
    font-size: 22px;
    font-weight: 900;
    letter-spacing: 0.05em;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .brand-left { color: #38bdf8; }
  .brand-sep { color: #94a3b8; font-weight: 300; }
  .brand-right { color: #00d2ff; letter-spacing: 0.1em; }
  .doc-badge {
    font-size: 10px;
    letter-spacing: 0.1em;
    color: #94a3b8;
    border: 1px solid #334155;
    padding: 3px 8px;
    border-radius: 4px;
    background: rgba(15, 23, 42, 0.7);
    text-transform: uppercase;
    white-space: nowrap;
  }
  .report-subtitle {
    margin: 0 0 10px;
    font-size: 13.5px;
    font-weight: 500;
    color: #e2e8f0;
    letter-spacing: 0.02em;
  }
  .meta-banner {
    padding-top: 8px;
    border-top: 1px solid rgba(51, 65, 85, 0.65);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 0;
    font-size: 10.5px;
    color: #94a3b8;
  }
  .meta-banner strong { color: #e2e8f0; }
  .meta-sep { margin: 0 8px; color: #475569; }
  .meta-status {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: ${statusDotColor};
    font-weight: 600;
  }
  .status-dot {
    width: 6px;
    height: 6px;
    border-radius: 9999px;
    background: ${statusDotColor};
    display: inline-block;
  }

  /* Cuerpo principal */
  .report-body {
    padding: 22px 28px 14px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .sec-title-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-bottom: 5px;
    margin-bottom: 10px;
    border-bottom: 2px solid #075985;
  }
  .sec-bar-accent {
    width: 7px;
    height: 15px;
    background: #0369a1;
    display: inline-block;
  }
  .sec-title {
    margin: 0;
    font-size: 11.5px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #0f172a;
  }

  /* Sección 1: Grilla de parámetros */
  .params-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px 24px;
    background: rgba(248, 250, 252, 0.85);
    padding: 12px 14px;
    border-radius: 6px;
    border: 1px solid #e2e8f0;
    font-size: 11.5px;
  }
  .param-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .param-item {
    display: flex;
    align-items: flex-start;
    line-height: 1.35;
  }
  .param-bullet { color: #0284c7; font-weight: 700; margin-right: 7px; }
  .param-label { color: #475569; width: 156px; flex-shrink: 0; font-weight: 500; }
  .param-value { color: #0f172a; font-weight: 700; }

  /* Sección 2: Grilla 4x2 de tarjetas */
  .metrics-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 9px;
  }
  .metric-card {
    border: 1px solid #e2e8f0;
    background: #ffffff;
    padding: 9px 10px;
    border-radius: 8px;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .metric-label {
    font-size: 9.5px;
    font-weight: 700;
    color: #64748b;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    display: block;
  }
  .metric-val {
    font-size: 15.5px;
    font-weight: 800;
    color: #0f172a;
    margin: 3px 0;
    line-height: 1.2;
  }
  .metric-val-compact {
    font-size: 13px;
    font-weight: 800;
    color: #0f172a;
    margin: 3px 0;
    line-height: 1.2;
  }
  .pesq-scale {
    font-size: 11px;
    font-weight: 500;
    color: #64748b;
  }
  .metric-sub {
    font-size: 9.5px;
    color: #64748b;
    display: block;
  }

  /* Sección 3: 3 tarjetas diagnósticas */
  .sec-lead {
    margin: 0 0 9px;
    font-size: 11px;
    color: #475569;
    line-height: 1.45;
  }
  .diag-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
  }
  .diag-card {
    background: #f8fafc;
    padding: 9px 10px;
    border-radius: 0 5px 5px 0;
    border: 1px solid #f1f5f9;
    border-left-width: 3px;
  }
  .diag-sky { border-left-color: #0ea5e9; }
  .diag-amber { border-left-color: #f59e0b; }
  .diag-emerald { border-left-color: #10b981; }
  .diag-title {
    margin: 0 0 4px;
    font-size: 10.5px;
    font-weight: 700;
    color: #1e293b;
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .diag-text {
    margin: 0;
    font-size: 10.5px;
    color: #475569;
    line-height: 1.38;
  }

  /* Sección 4: Modificaciones MOD-01..04 */
  .mods-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
    font-size: 11px;
  }
  .mod-row {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    background: #f8fafc;
    padding: 7px 10px;
    border-radius: 5px;
    border: 1px solid #e2e8f0;
    line-height: 1.38;
  }
  .mod-badge {
    background: #e0f2fe;
    color: #075985;
    border: 1px solid #bae6fd;
    font-size: 9.5px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 4px;
    flex-shrink: 0;
    margin-top: 1px;
  }
  .mod-row strong { color: #1e293b; font-weight: 700; }
  .mod-row span.mod-desc { color: #475569; }

  /* Pie de página */
  .report-footer {
    padding: 14px 28px 18px;
    border-top: 1px solid #e2e8f0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 9.5px;
    color: #64748b;
  }
  .footer-left { display: flex; align-items: center; gap: 7px; }
  .footer-dot { width: 6px; height: 6px; background: #0284c7; border-radius: 9999px; display: inline-block; }
  .footer-left p { margin: 0; font-weight: 500; color: #475569; }
  .footer-right { display: flex; align-items: center; gap: 14px; }
  .crc-text { color: #94a3b8; }
  .page-pill {
    font-weight: 700;
    color: #334155;
    background: #f1f5f9;
    padding: 2px 8px;
    border-radius: 4px;
    border: 1px solid #cbd5e1;
  }

  /* Garantía estricta de 1 sola hoja A4 Vertical */
  @page {
    size: A4 portrait;
    margin: 0;
  }
  * {
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  @media print {
    html, body {
      width: 210mm !important;
      height: 297mm !important;
      background: #ffffff !important;
      padding: 0 !important;
      margin: 0 !important;
    }
    .no-print { display: none !important; }
    .a4-sheet {
      width: 210mm !important;
      height: 297mm !important;
      min-height: 297mm !important;
      max-height: 297mm !important;
      margin: 0 !important;
      border: none !important;
      box-shadow: none !important;
      overflow: hidden !important;
      page-break-after: avoid !important;
      break-inside: avoid !important;
    }
  }
</style>
</head>
<body>

<aside class="no-print">
  <div class="toolbar-status">
    <span class="pulse-dot"></span>
    <span>Simulador DSP-Core // Listo para exportar o imprimir</span>
  </div>
  <button class="print-btn" type="button" onclick="window.print()">
    <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"></path>
    </svg>
    <span>Imprimir / Guardar en PDF</span>
  </button>
</aside>

<main class="a4-sheet">
  <div>
    <header class="report-header">
      <div class="header-top">
        <h1 class="brand-title">
          <span class="brand-left font-mono">DSP-LAB</span>
          <span class="brand-sep">—</span>
          <span class="brand-right">TELECOM CORE</span>
        </h1>
        <span class="doc-badge font-mono">${escapeHtml(docId)}</span>
      </div>
      <h2 class="report-subtitle">Reporte Técnico: Simulación de Canal y Análisis Espectral de Señales</h2>
      <div class="meta-banner font-mono">
        <span><strong>Fecha:</strong> ${escapeHtml(dateStr)}</span>
        <span class="meta-sep">|</span>
        <span><strong>Estación:</strong> 04-DSP</span>
        <span class="meta-sep">|</span>
        <span><strong>Fs:</strong> ${sampleRate} Hz (16-bit PCM)</span>
        <span class="meta-sep">|</span>
        <span class="meta-status">
          <span class="status-dot"></span>
          ${escapeHtml(statusLabel)}
        </span>
      </div>
    </header>

    <div class="report-body">
      <!-- 1. PARÁMETROS DEL ENTORNO Y CANAL FÍSICO -->
      <section>
        <div class="sec-title-bar">
          <span class="sec-bar-accent"></span>
          <h3 class="sec-title">1. Parámetros del Entorno y Canal Físico</h3>
        </div>
        <div class="params-grid">
          <ul class="param-list">
            <li class="param-item">
              <span class="param-bullet">•</span>
              <span class="param-label">Perfil de Canal:</span>
              <span class="param-value">${escapeHtml(profileName)}</span>
            </li>
            <li class="param-item">
              <span class="param-bullet">•</span>
              <span class="param-label">Duración de Captura:</span>
              <span class="param-value tabular-nums">${durationSec.toFixed(1)} segundos</span>
            </li>
            <li class="param-item">
              <span class="param-bullet">•</span>
              <span class="param-label">Filtro Telefónico:</span>
              <span class="param-value">${escapeHtml(filterLabel)}</span>
            </li>
            <li class="param-item">
              <span class="param-bullet">•</span>
              <span class="param-label">Modelo de Desvanecimiento:</span>
              <span class="param-value">${escapeHtml(fadingLabel)}</span>
            </li>
          </ul>
          <ul class="param-list">
            <li class="param-item">
              <span class="param-bullet">•</span>
              <span class="param-label">Distancia de Enlace:</span>
              <span class="param-value tabular-nums">${escapeHtml(linkDistanceLabel)}</span>
            </li>
            <li class="param-item">
              <span class="param-bullet">•</span>
              <span class="param-label">Atenuación Acumulada:</span>
              <span class="param-value tabular-nums">${escapeHtml(attenuationLabel)}</span>
            </li>
            <li class="param-item">
              <span class="param-bullet">•</span>
              <span class="param-label">Ruido AWGN Inyectado:</span>
              <span class="param-value tabular-nums">${escapeHtml(awgnLabel)}</span>
            </li>
            <li class="param-item">
              <span class="param-bullet">•</span>
              <span class="param-label">Señal Analizada:</span>
              <span class="param-value">Formato Linear PCM Mono</span>
            </li>
          </ul>
        </div>
      </section>

      <!-- 2. TELEMETRÍA Y MÉTRICAS EXTRAÍDAS -->
      <section>
        <div class="sec-title-bar">
          <span class="sec-bar-accent"></span>
          <h3 class="sec-title">2. Telemetría y Métricas Extraídas</h3>
        </div>
        <div class="metrics-grid">
          <div class="metric-card">
            <span class="metric-label">Frec. Fundamental</span>
            <p class="metric-val tabular-nums">${escapeHtml(f0Display)}</p>
            <span class="metric-sub">Periodo T₀: ${escapeHtml(t0Display)}</span>
          </div>
          <div class="metric-card">
            <span class="metric-label">Clasificación</span>
            <p class="metric-val-compact">${escapeHtml(metrics.classification.category)}</p>
            <span class="metric-sub">Timbre: ${escapeHtml(metrics.classification.timbre)}</span>
          </div>
          <div class="metric-card">
            <span class="metric-label">Ancho Banda (B)</span>
            <p class="metric-val tabular-nums">${metrics.effectiveBandwidth} Hz</p>
            <span class="metric-sub">Rango: ${metrics.bwInf}–${metrics.bwSup} Hz</span>
          </div>
          <div class="metric-card">
            <span class="metric-label">Potencia RMS</span>
            <p class="metric-val tabular-nums">${metrics.dbfs.toFixed(1)} dBFS</p>
            <span class="metric-sub">RMS: ${metrics.rms.toFixed(3)} V</span>
          </div>
          <div class="metric-card">
            <span class="metric-label">Capacidad (C)</span>
            <p class="metric-val tabular-nums">${metrics.shannonCapacityKbps.toFixed(1)} Kbps</p>
            <span class="metric-sub">Shannon-Hartley</span>
          </div>
          <div class="metric-card">
            <span class="metric-label">Eficiencia (C/B)</span>
            <p class="metric-val tabular-nums">${metrics.spectralEfficiency.toFixed(1)} b/s/Hz</p>
            <span class="metric-sub">Límite Teórico</span>
          </div>
          <div class="metric-card">
            <span class="metric-label">SNR Salida</span>
            <p class="metric-val tabular-nums">${metrics.outputSnrDb.toFixed(1)} dB</p>
            <span class="metric-sub">Relación S/N real</span>
          </div>
          <div class="metric-card">
            <span class="metric-label">Calidad PESQ</span>
            <p class="metric-val tabular-nums">${metrics.pesqScore.toFixed(2)} <span class="pesq-scale">/ 4.5</span></p>
            <span class="metric-sub">Puntuación Objetiva</span>
          </div>
        </div>
      </section>

      <!-- 3. ANÁLISIS DE LA SEÑAL -->
      <section>
        <div class="sec-title-bar">
          <span class="sec-bar-accent"></span>
          <h3 class="sec-title">3. Análisis de la Señal</h3>
        </div>
        <p class="sec-lead">
          Evaluación diagnóstica cuantitativa sobre el espectro en frecuencia, distorsión armónica no lineal y comportamiento estocástico frente a perturbaciones del medio guiado:
        </p>
        <div class="diag-grid">
          <article class="diag-card diag-sky">
            <h4 class="diag-title">
              <svg width="13" height="13" fill="#0284c7" viewBox="0 0 20 20"><path clip-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" fill-rule="evenodd"></path></svg>
              Atenuación en Alta Frecuencia
            </h4>
            <p class="diag-text">${escapeHtml(diagAtenuacion)}</p>
          </article>
          <article class="diag-card diag-amber">
            <h4 class="diag-title">
              <svg width="13" height="13" fill="#d97706" viewBox="0 0 20 20"><path clip-rule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" fill-rule="evenodd"></path></svg>
              Piso de Ruido Residual
            </h4>
            <p class="diag-text">${escapeHtml(diagRuido)}</p>
          </article>
          <article class="diag-card diag-emerald">
            <h4 class="diag-title">
              <svg width="13" height="13" fill="#059669" viewBox="0 0 20 20"><path clip-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" fill-rule="evenodd"></path></svg>
              Estabilidad de Envolvente
            </h4>
            <p class="diag-text">${escapeHtml(diagEnvolvente)}</p>
          </article>
        </div>
      </section>

      <!-- 4. CAMBIOS Y MODIFICACIONES A REALIZAR -->
      <section>
        <div class="sec-title-bar">
          <span class="sec-bar-accent"></span>
          <h3 class="sec-title">4. Cambios y Modificaciones a Realizar</h3>
        </div>
        <p class="sec-lead">
          Plan de acción correctiva de ingeniería para garantizar el transporte íntegro de la señal y eliminar la tasa de error (BER):
        </p>
        <div class="mods-list">
          <div class="mod-row">
            <span class="mod-badge font-mono">MOD-01</span>
            <div>
              <strong>Ecualización Adaptativa / Filtro Inverso:</strong>
              <span class="mod-desc"> ${escapeHtml(mod1Text)}</span>
            </div>
          </div>
          <div class="mod-row">
            <span class="mod-badge font-mono">MOD-02</span>
            <div>
              <strong>Control Automático de Ganancia (AGC) y Prefiltro:</strong>
              <span class="mod-desc"> ${escapeHtml(mod2Text)}</span>
            </div>
          </div>
          <div class="mod-row">
            <span class="mod-badge font-mono">MOD-03</span>
            <div>
              <strong>Codificación de Canal y Protección FEC:</strong>
              <span class="mod-desc"> ${escapeHtml(mod3Text)}</span>
            </div>
          </div>
          <div class="mod-row">
            <span class="mod-badge font-mono">MOD-04</span>
            <div>
              <strong>Modulación Digital Robusta y Conformado de Pulso:</strong>
              <span class="mod-desc"> ${escapeHtml(mod4Text)}</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>

  <footer class="report-footer">
    <div class="footer-left">
      <span class="footer-dot"></span>
      <p>DSP-LAB Telecom Core • Desarrollado para Comunicaciones de Datos • Procesamiento 100% en Navegador</p>
    </div>
    <div class="footer-right font-mono">
      <span class="crc-text">CRC: ${escapeHtml(crc)}</span>
      <span class="page-pill">Página 1 de 1</span>
    </div>
  </footer>
</main>
</body>
</html>`;

    const win = window.open("", "_blank");
    if (!win) {
      throw new Error(
        "El navegador bloqueó la ventana emergente del reporte. Permite los pop-ups para visualizar e imprimir el PDF."
      );
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
  }
}
