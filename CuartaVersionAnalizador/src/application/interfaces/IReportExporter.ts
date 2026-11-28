/**
 * @license
 * DSP-LAB Telecom Core - Arquitectura en Capas
 * Capa de Aplicación: Interfaz IReportExporter.
 */

import { TelemetryReportData } from "../dtos/TelemetryReportModel";

/** Puerto de salida implementado por el exportador de reportes técnicos (PDF). */
export interface IReportExporter {
  export(data: TelemetryReportData): void;
}
