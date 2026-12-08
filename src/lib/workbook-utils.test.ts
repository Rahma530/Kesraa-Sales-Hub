import ExcelJS from "exceljs";
import { excelArrayBufferToCsv, excelArrayBufferToObjects } from "./workbook-utils";

// Builds a small in-memory workbook (first sheet only matters here — these
// helpers only ever read the first sheet, matching the old xlsx/exceljs
// behavior). Covers the same edge cases as tele-sales-data-upload.test.ts:
// a real Date cell, a numeric phone-like value, a blank cell, and Arabic
// text — since this file's streaming reader (src/lib/xlsx-stream/
// browser-zip.ts) shares its cell/date/shared-string logic with the
// server-side one but goes through a completely different zip library
// (fflate instead of unzipper), so none of that is assumed to "just work"
// here without its own direct test.
async function buildFixture(): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Leads");
  ws.addRow(["Name", "Phone", "Signed Up", "Comment"]);
  ws.addRow(["Aya Mohamed", "201001234567", new Date(2026, 2, 10), "تعليق عربي"]);
  ws.addRow(["Sara Ali", 966500200598, null, "has a comma, and \"quotes\""]);
  ws.addRow(["No Comment", "201112223334"]);

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf).buffer.slice(0, buf.byteLength) as ArrayBuffer;
}

describe("excelArrayBufferToObjects", () => {
  it("turns the first sheet into header-keyed objects", async () => {
    const data = await buildFixture();
    const rows = await excelArrayBufferToObjects(data);

    expect(rows).toHaveLength(3);
    expect(rows[0].Name).toBe("Aya Mohamed");
    expect(rows[0].Phone).toBe("201001234567");
  });

  it("round-trips a real Date cell", async () => {
    const data = await buildFixture();
    const rows = await excelArrayBufferToObjects(data);

    expect(rows[0]["Signed Up"]).toBeInstanceOf(Date);
    expect((rows[0]["Signed Up"] as Date).getFullYear()).toBe(2026);
    expect((rows[0]["Signed Up"] as Date).getMonth()).toBe(2); // March
  });

  it("normalizes a numeric cell without turning it into scientific notation", async () => {
    const data = await buildFixture();
    const rows = await excelArrayBufferToObjects(data);

    expect(rows[1].Phone).toBe(966500200598);
  });

  it("omits a blank cell's key instead of including an empty value", async () => {
    const data = await buildFixture();
    const rows = await excelArrayBufferToObjects(data);

    expect(rows[1]["Signed Up"]).toBeUndefined();
    expect("Comment" in rows[2]).toBe(false);
  });

  it("preserves Arabic text", async () => {
    const data = await buildFixture();
    const rows = await excelArrayBufferToObjects(data);

    expect(rows[0].Comment).toBe("تعليق عربي");
  });
});

describe("excelArrayBufferToCsv", () => {
  it("renders the sheet as CSV, quoting fields that need it", async () => {
    const data = await buildFixture();
    const csv = await excelArrayBufferToCsv(data);
    const lines = csv.split("\r\n");

    expect(lines[0]).toBe("Name,Phone,Signed Up,Comment");
    expect(lines[2]).toContain('"has a comma, and ""quotes"""');
  });
});
