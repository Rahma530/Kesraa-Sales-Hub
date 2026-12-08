import { createXlsxExportStream } from "./xlsx-export";
import { streamXlsxSheets } from "./xlsx-stream-reader";

async function streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

describe("createXlsxExportStream", () => {
  it("writes a real, readable .xlsx file (round-tripped through our own streaming reader)", async () => {
    const headers = ["Name", "Phone", "Date", "Comment"];
    const rows = [
      ["Aya Mohamed", "201001234567", new Date(2026, 2, 10), "تعليق عربي"],
      ["Sara Ali", 966500200598, null, "has a comma, and \"quotes\""],
    ];

    const stream = createXlsxExportStream("Leads", headers, rows);
    const buffer = await streamToBuffer(stream);

    const sheets: Record<string, unknown[][]> = {};
    await streamXlsxSheets(buffer, (sheetName, values) => {
      (sheets[sheetName] ??= []).push(values);
    });

    expect(Object.keys(sheets)).toEqual(["Leads"]);
    const sheetRows = sheets["Leads"];
    expect(sheetRows).toHaveLength(3); // header + 2 data rows
    expect(sheetRows[0]).toEqual(headers);
    expect(sheetRows[1][0]).toBe("Aya Mohamed");
    expect(sheetRows[1][2]).toBeInstanceOf(Date);
    expect((sheetRows[1][2] as Date).getFullYear()).toBe(2026);
    expect(sheetRows[2][1]).toBe(966500200598);
    expect(sheetRows[2][3]).toBe('has a comma, and "quotes"');
  });

  it("writes an empty sheet (header only) without error when there are no rows", async () => {
    const stream = createXlsxExportStream("Leads", ["Name", "Phone"], []);
    const buffer = await streamToBuffer(stream);

    const sheets: Record<string, unknown[][]> = {};
    await streamXlsxSheets(buffer, (sheetName, values) => {
      (sheets[sheetName] ??= []).push(values);
    });

    expect(sheets["Leads"]).toEqual([["Name", "Phone"]]);
  });
});
