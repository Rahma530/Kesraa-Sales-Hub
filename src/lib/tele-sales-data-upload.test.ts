import ExcelJS from "exceljs";
import { parseTeleSalesDataWorkbook } from "./tele-sales-data-upload";

// Builds a small in-memory workbook that exercises every real-world
// edge case the Tele-Sales data upload has to deal with: a date-typed
// cell, an Arabic sheet/headers, a numeric phone column (Excel can store
// a long phone number as a float), a blank cell in the middle of a row,
// a sheet that doesn't match the expected shape at all, and a row with no
// phone number (an example/instruction row that must be ignored).
async function buildFixture(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();

  const ws1 = wb.addWorksheet("Aya Mohamed");
  ws1.addRow(["Phone Number", "Store Link", "Answer", "Meeting Held", "Date Follow", "Comment", "Comment 2"]);
  ws1.addRow(["966500200598", "https://shop.example.com/a", "yes", true, new Date(2026, 0, 15), "تعليق عربي", null]);
  ws1.addRow([201001234567, null, "نعم", false, null, null, "second"]);
  ws1.addRow(["201112223334", undefined, "no", 0, undefined, "only phone + comment missing storeUrl"]);
  ws1.addRow([null, "example row, ignore me"]);

  const ws2 = wb.addWorksheet("رحمة علي");
  ws2.addRow(["رقم الهاتف", "رابط المتجر", "رد", "اجتماع", "تاريخ المتابعة", "تعليق"]);
  ws2.addRow(["201223334445", "https://shop.example.com/b", 1, "1", "2026-03-01", "لاحظ: تابع بكرة"]);

  const ws3 = wb.addWorksheet("Notes");
  ws3.addRow(["Just some random notes, not a data sheet"]);

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

describe("parseTeleSalesDataWorkbook", () => {
  it("parses each employee's sheet into normalized rows", async () => {
    const buffer = await buildFixture();
    const { bySheet } = await parseTeleSalesDataWorkbook(buffer);

    expect(Object.keys(bySheet).sort()).toEqual(["Aya Mohamed", "رحمة علي"].sort());
    expect(bySheet["Aya Mohamed"]).toHaveLength(3);
    expect(bySheet["رحمة علي"]).toHaveLength(1);
  });

  it("round-trips a real Date cell without a manual serial-date conversion step", async () => {
    const buffer = await buildFixture();
    const { bySheet } = await parseTeleSalesDataWorkbook(buffer);
    const row = bySheet["Aya Mohamed"][0];

    expect(row.followUpDate).toBeInstanceOf(Date);
    expect(row.followUpDate?.getFullYear()).toBe(2026);
    expect(row.followUpDate?.getMonth()).toBe(0); // January
  });

  it("normalizes a numeric phone cell to a plain integer string (no scientific notation)", async () => {
    const buffer = await buildFixture();
    const { bySheet } = await parseTeleSalesDataWorkbook(buffer);
    const row = bySheet["Aya Mohamed"][1];

    expect(row.phone).toBe("201001234567");
  });

  it("leaves a blank storeUrl cell undefined instead of an empty string", async () => {
    const buffer = await buildFixture();
    const { bySheet } = await parseTeleSalesDataWorkbook(buffer);
    const row = bySheet["Aya Mohamed"][2];

    expect(row.storeUrl).toBeUndefined();
    expect(row.phone).toBe("201112223334");
  });

  it("skips a row with no phone number", async () => {
    const buffer = await buildFixture();
    const { bySheet } = await parseTeleSalesDataWorkbook(buffer);

    expect(bySheet["Aya Mohamed"].some((r) => r.comment === "example row, ignore me")).toBe(false);
  });

  it("ignores a sheet whose header row doesn't match the expected shape", async () => {
    const buffer = await buildFixture();
    const { bySheet } = await parseTeleSalesDataWorkbook(buffer);

    expect(bySheet["Notes"]).toBeUndefined();
  });

  it("recognizes Arabic headers and boolean/date values the same as English ones", async () => {
    const buffer = await buildFixture();
    const { bySheet } = await parseTeleSalesDataWorkbook(buffer);
    const row = bySheet["رحمة علي"][0];

    expect(row.answered).toBe(true);
    expect(row.meetingHeld).toBe(true);
    expect(row.followUpDate).toBeInstanceOf(Date);
    expect(row.comment).toBe("لاحظ: تابع بكرة");
  });
});
