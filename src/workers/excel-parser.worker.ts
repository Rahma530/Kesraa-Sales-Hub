// Runs the (synchronous-feeling but CPU-heavy) exceljs parsing off the
// browser's main thread, so picking a large Excel file doesn't freeze the
// page while it's being read. See src/lib/excel-worker-client.ts for the
// main-thread side of this, and src/lib/workbook-utils.ts for the actual
// parsing logic this just calls into.
import { excelArrayBufferToCsv, excelArrayBufferToObjects } from "@/lib/workbook-utils";

export type ExcelWorkerRequest =
  | { mode: "csv"; data: ArrayBuffer }
  | { mode: "objects"; data: ArrayBuffer };

export type ExcelWorkerResponse =
  | { ok: true; mode: "csv"; result: string }
  | { ok: true; mode: "objects"; result: Record<string, unknown>[] }
  | { ok: false; error: string };

self.onmessage = async (event: MessageEvent<ExcelWorkerRequest>) => {
  const { mode, data } = event.data;
  try {
    if (mode === "csv") {
      const result = await excelArrayBufferToCsv(data);
      const response: ExcelWorkerResponse = { ok: true, mode, result };
      (self as unknown as Worker).postMessage(response);
    } else {
      const result = await excelArrayBufferToObjects(data);
      const response: ExcelWorkerResponse = { ok: true, mode, result };
      (self as unknown as Worker).postMessage(response);
    }
  } catch (err) {
    const response: ExcelWorkerResponse = {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    (self as unknown as Worker).postMessage(response);
  }
};
