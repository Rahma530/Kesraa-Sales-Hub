import ExcelJS from "exceljs";

export type DataRow = {
  phone: string;
  storeUrl?: string;
  answered: boolean;
  meetingHeld: boolean;
  followUpDate?: Date;
  comment?: string;
  comment2?: string;
};

export type ParsedDataWorkbook = {
  // Sheet/tab name → rows that belong to it. The caller matches the tab
  // name against an employee's name — this function knows nothing about
  // employees.
  bySheet: Record<string, DataRow[]>;
};

function normalizeHeader(h: string) {
  return String(h ?? "").trim().toLowerCase();
}

// العمود الأول في الأعمدة دي اللي وصلنا في ملف الاختبار؛ باقي القيم أسماء
// بديلة محتملة لو الصياغة اتغيرت شوية.
const PHONE_HEADERS = ["phone number", "phone", "رقم الهاتف", "الهاتف"];
const STORE_URL_HEADERS = ["store link", "storeurl", "رابط المتجر", "لينك المتجر"];
const ANSWERED_HEADERS = ["answer", "answered", "رد"];
const MEETING_HEADERS = ["held meeting", "meeting held", "اجتماع"];
const FOLLOW_DATE_HEADERS = ["date follow", "follow date", "تاريخ المتابعة"];
const COMMENT_HEADERS = ["comment", "تعليق"];
const COMMENT2_HEADERS = ["comment 2", "comment2", "تعليق 2"];

function findColumn(headers: string[], candidates: string[]): number {
  return headers.findIndex((h) => candidates.includes(h));
}

function toBool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  const s = String(value ?? "").trim().toLowerCase();
  return s === "true" || s === "1" || s === "yes" || s === "نعم";
}

function toPhone(value: unknown): string {
  if (typeof value === "number") {
    // Excel stores a long phone number as a float (e.g. 966500200598.0) —
    // round-trip through a plain integer string so it doesn't come out as
    // "966500200598.0" or scientific notation.
    return String(Math.trunc(value));
  }
  return String(value ?? "").trim();
}

function toDate(value: unknown): Date | undefined {
  if (value instanceof Date) return value;
  // exceljs already resolves Excel's date-serial cells into JS Date objects
  // for us (unlike the old xlsx-based parser, which needed a manual
  // XLSX.SSF.parse_date_code step) — a plain string is the only other
  // shape worth handling here, for a date typed in as free text.
  if (typeof value === "string" && value.trim()) {
    const d = new Date(value);
    return isNaN(d.getTime()) ? undefined : d;
  }
  return undefined;
}

// Cell values from exceljs can come back as more than plain strings/numbers
// — a hyperlink cell is `{ text, hyperlink }`, a rich-text cell is
// `{ richText: [...] }`, a formula cell is `{ formula, result }`. Reduce any
// of these down to the plain display value our parsing logic expects.
function plainCellValue(value: unknown): unknown {
  if (value && typeof value === "object") {
    if ("result" in value) return (value as { result: unknown }).result;
    if ("text" in value) return (value as { text: unknown }).text;
    if ("richText" in value) {
      return (value as { richText: { text: string }[] }).richText.map((p) => p.text).join("");
    }
  }
  return value;
}

/**
 * يقرا Workbook فيه sheet/tab منفصل لكل موظفة، ويرجع صفوف كل tab منظمة.
 * بيتجاهل تمامًا أي صف من غير رقم تليفون حقيقي (زي صفوف الأمثلة
 * التوضيحية الموجودة في ملف الاختبار).
 *
 * ملحوظة عن الـ streaming: الأول استخدمت `ExcelJS.stream.xlsx.WorkbookReader`
 * (قراءة صف صف بدل تحميل الملف كامل في الذاكرة) — لكن اكتشفت أثناء
 * الاختبار (CI فشل على Node 20 رغم نجاحه محليًا) إن فيه ثغرة حقيقية غير
 * محلولة في exceljs نفسها (exceljs/exceljs#3064 على GitHub): القارئ ده
 * أحيانًا بيرمي خطأ `Cannot read properties of undefined (reading
 * 'sheets')` بشكل عشوائي (race condition)، وده بالظبط بيحصل مع ملفات
 * مكتوبة بواسطة exceljs نفسها (زي ملف الاختبار اللي بنيته) لأن ترتيب
 * الأجزاء جوه الملف مختلف عن ملفات إكسل الحقيقية. المكتبة مفيهاش إصلاح
 * رسمي للمشكلة دي لحد دلوقتي، فمينفعش نعتمد عليها في كود إنتاجي.
 * رجعت لطريقة exceljs العادية (`workbook.xlsx.load`) اللي بتحمّل الملف
 * كامل في الذاكرة دفعة واحدة — زي الملفين التانيين بالظبط — عشان
 * الموثوقية أهم من توفير الذاكرة هنا، خصوصًا إن حجم ملفات الـ Tele-Sales
 * (صف لكل موظفة) محدود أصلاً ومش متوقع يكبر لدرجة تهدد الذاكرة.
 */
export async function parseTeleSalesDataWorkbook(buffer: Buffer): Promise<ParsedDataWorkbook> {
  const workbook = new ExcelJS.Workbook();
  // exceljs's own index.d.ts declares a local `declare interface Buffer
  // extends ArrayBuffer {}` scoped to that module (a minimal stand-in for
  // projects without @types/node) — a *different* type from the real
  // global `Buffer` our own `buffer` parameter above is typed with, despite
  // sharing the same name. Casting straight to the bare name `Buffer` here
  // would just resolve to our own (real, global) one again, not theirs, so
  // this pulls the exact parameter type `load` itself expects instead —
  // whichever "Buffer" that turns out to mean — rather than naming it.
  // (Confirmed directly that passing a real Buffer here is correct at
  // runtime; this cast only works around the type-only name collision.)
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);

  const bySheet: Record<string, DataRow[]> = {};

  for (const sheet of workbook.worksheets) {
    let headers: string[] = [];
    let phoneCol = -1;
    let storeUrlCol = -1;
    let answeredCol = -1;
    let meetingCol = -1;
    let followDateCol = -1;
    let commentCol = -1;
    let comment2Col = -1;
    let isHeaderRow = true;
    const rows: DataRow[] = [];

    sheet.eachRow({ includeEmpty: false }, (row) => {
      // row.values can be a sparse array (exceljs skips genuinely untouched
      // cells), so rebuild it explicitly with includeEmpty — this keeps the
      // same 0-based, gap-free shape the rest of this function expects,
      // matching the old xlsx `{ header: 1 }` matrix mode exactly.
      const values: unknown[] = [];
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        values[colNumber - 1] = plainCellValue(cell.value);
      });

      if (isHeaderRow) {
        headers = values.map((h) => normalizeHeader(String(h ?? "")));
        phoneCol = findColumn(headers, PHONE_HEADERS);
        storeUrlCol = findColumn(headers, STORE_URL_HEADERS);
        answeredCol = findColumn(headers, ANSWERED_HEADERS);
        meetingCol = findColumn(headers, MEETING_HEADERS);
        followDateCol = findColumn(headers, FOLLOW_DATE_HEADERS);
        commentCol = findColumn(headers, COMMENT_HEADERS);
        comment2Col = findColumn(headers, COMMENT2_HEADERS);
        isHeaderRow = false;
        return;
      }

      if (phoneCol === -1) return; // sheet مش بالشكل المتوقع — متجاهله

      const rawPhone = values[phoneCol];
      if (rawPhone === null || rawPhone === undefined || String(rawPhone).trim() === "") return;
      const phone = toPhone(rawPhone);
      if (!phone) return;

      rows.push({
        phone,
        storeUrl: storeUrlCol !== -1 ? (values[storeUrlCol] ? String(values[storeUrlCol]).trim() : undefined) : undefined,
        answered: answeredCol !== -1 ? toBool(values[answeredCol]) : false,
        meetingHeld: meetingCol !== -1 ? toBool(values[meetingCol]) : false,
        followUpDate: followDateCol !== -1 ? toDate(values[followDateCol]) : undefined,
        comment: commentCol !== -1 ? (values[commentCol] ? String(values[commentCol]).trim() : undefined) : undefined,
        comment2: comment2Col !== -1 ? (values[comment2Col] ? String(values[comment2Col]).trim() : undefined) : undefined,
      });
    });

    if (rows.length > 0) bySheet[sheet.name.trim()] = rows;
  }

  return { bySheet };
}
