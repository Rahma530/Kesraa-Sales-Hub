"use client";

// Main-thread side of src/workers/excel-parser.worker.ts — spawns a fresh
// Web Worker per upload, hands it the file's bytes, and resolves once the
// worker finishes (or rejects if the file isn't readable). The ArrayBuffer
// is transferred (not copied) into the worker for speed, so don't reuse
// `data` after calling either of these — by the time the worker is done
// with it, the original has been detached on this side anyway.
import type { ExcelWorkerRequest, ExcelWorkerResponse } from "@/workers/excel-parser.worker";

function runExcelWorker<T>(request: ExcelWorkerRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/excel-parser.worker.ts", import.meta.url));

    worker.onmessage = (event: MessageEvent<ExcelWorkerResponse>) => {
      worker.terminate();
      if (event.data.ok) {
        resolve(event.data.result as T);
      } else {
        reject(new Error(event.data.error));
      }
    };

    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || "Couldn't read this file in the background worker."));
    };

    worker.postMessage(request, [request.data]);
  });
}

/** Worker-backed replacement for `excelArrayBufferToCsv` — keeps a large
 * file's parsing off the main thread so the page stays responsive. */
export function excelArrayBufferToCsvInWorker(data: ArrayBuffer): Promise<string> {
  return runExcelWorker<string>({ mode: "csv", data });
}

/** Worker-backed replacement for `excelArrayBufferToObjects` — keeps a
 * large file's parsing off the main thread so the page stays responsive. */
export function excelArrayBufferToObjectsInWorker(data: ArrayBuffer): Promise<Record<string, unknown>[]> {
  return runExcelWorker<Record<string, unknown>[]>({ mode: "objects", data });
}
