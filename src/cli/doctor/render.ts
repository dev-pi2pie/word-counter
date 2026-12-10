import type { CliStyles } from "../color/styles";
import type { DoctorOutputFormat, DoctorReport, DoctorStatus } from "./types";

type RenderDoctorReportOptions = {
  format: DoctorOutputFormat;
  pretty: boolean;
  styles: CliStyles;
};

function colorStatus(styles: CliStyles, status: DoctorStatus): string {
  if (status === "ok") {
    return styles.success(styles.emphasis(status));
  }
  if (status === "warn") {
    return styles.warning(styles.emphasis(status));
  }
  return styles.error(styles.emphasis(status));
}

function renderSection(styles: CliStyles, title: string, lines: string[]): void {
  console.log(styles.emphasis(title));
  for (const line of lines) {
    console.log(`- ${line}`);
  }
  console.log("");
}

function colorBoolean(styles: CliStyles, value: boolean, yes = "yes", no = "no"): string {
  return value ? styles.success(yes) : styles.error(no);
}

function colorStatusWord(styles: CliStyles, value: boolean): string {
  return value ? styles.success("ok") : styles.error("fail");
}

function renderStandardDoctorReport(styles: CliStyles, report: DoctorReport): void {
  console.log(`Doctor: ${colorStatus(styles, report.status)}`);
  console.log("");

  renderSection(styles, "Runtime", [
    `package: ${report.runtime.packageVersion} (${report.runtime.buildChannel})`,
    `node: ${report.runtime.nodeVersion} (supported: ${colorBoolean(
      styles,
      report.runtime.meetsProjectRequirement,
    )}; required ${report.runtime.requiredNodeRange})`,
    `platform: ${report.runtime.platform} ${report.runtime.arch}`,
  ]);

  renderSection(styles, "Segmenter", [
    `Intl.Segmenter: ${colorBoolean(styles, report.segmenter.available, "available", "missing")}`,
    `word granularity: ${colorStatusWord(styles, report.segmenter.wordGranularity)}`,
    `grapheme granularity: ${colorStatusWord(styles, report.segmenter.graphemeGranularity)}`,
    `sample segmentation: ${colorStatusWord(styles, report.segmenter.sampleWordSegmentation)}`,
  ]);

  renderSection(styles, "Batch jobs", [
    `cpuLimit: ${report.jobs.cpuLimit}`,
    `uvThreadpool: ${report.jobs.uvThreadpool}`,
    `ioLimit: ${report.jobs.ioLimit}`,
    `suggestedMaxJobs: ${report.jobs.suggestedMaxJobs}`,
  ]);

  renderSection(styles, "Worker route", [
    `worker threads: ${colorBoolean(styles, report.workerRoute.workerThreadsAvailable, "available", "missing")}`,
    `disabled by env: ${report.workerRoute.workerRouteDisabledByEnv ? "yes" : "no"}`,
    `disableWorkerJobsEnv: ${report.workerRoute.disableWorkerJobsEnv ?? "null"}`,
    `worker pool module: ${colorBoolean(styles, report.workerRoute.workerPoolModuleLoadable, "loadable", "missing")}`,
    `worker entry: ${colorBoolean(styles, report.workerRoute.workerEntryFound, "found", "missing")}`,
  ]);

  if (report.warnings.length > 0) {
    console.log(styles.emphasis("Warnings"));
    for (const warning of report.warnings) {
      console.log(styles.warning(`- ${warning}`));
    }
  }
}

export function renderDoctorReport(report: DoctorReport, options: RenderDoctorReportOptions): void {
  if (options.format === "json") {
    console.log(JSON.stringify(report, null, options.pretty ? 2 : 0));
    return;
  }

  renderStandardDoctorReport(options.styles, report);
}
