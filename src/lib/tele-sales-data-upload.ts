import { streamXlsxSheets, type XlsxCellValue } from "@/lib/xlsx-stream-reader";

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

/**
 * يقرا Workbook فيه sheet/tab منفصل لكل موظفة، ويرجع صفوف كل tab منظمة.
 * بيتجاهل تمامًا أي صف من غير رقم تليفون حقيقي (زي صفوف الأمثلة
 * التوضيحية الموجودة في ملف الاختبار).
 *
 * ملحوظة عن الـ streaming: جرّبنا الأول `ExcelJS.stream.xlsx.WorkbookReader`
 * (قراءة صف صف بدل تحميل الملف كامل في الذاكرة)، لكن اكتشفنا فيها Bug
 * حقيقي غير محلول في exceljs نفسها (exceljs/exceljs#3064 على GitHub):
 * القارئ ده أحيانًا بيرمي خطأ عشوائي (race condition) حسب ترتيب أجزاء
 * الملف الداخلية. وبعدين لقينا إن حتى الطريقة البديلة (`workbook.xlsx.load`
 * اللي بتحمّل الملف كامل في الذاكرة دفعة واحدة) نفسها مش آمنة لو حجم
 * الملف وصل لمئات الآلاف من الصفوف — نفس استهلاك الذاكرة بالظبط اللي
 * كانت المكتبة القديمة xlsx بتعمله.
 *
 * عشان كده الدالة دي مش بتستخدم exceljs ولا xlsx خالص لقراءة بيانات
 * الصفوف — بتستخدم `xlsx-stream-reader.ts`، وهو كود مكتوب هنا بنفسنا
 * بيقرا ملف الـ .xlsx كـ stream حقيقي (صف بصف، من غير ما يحمّل الملف
 * كامل أو حتى الـ sheet كامل في الذاكرة)، وبيتحكم في ترتيب قراءة أجزاء
 * الملف يدويًا عشان يتجنب نفس مشكلة الـ race condition اللي حصلت مع
 * exceljs من أساسها. راجع التعليقات في أول ملف xlsx-stream-reader.ts
 * لتفاصيل الطريقة.
 */
export async function parseTeleSalesDataWorkbook(buffer: Buffer): Promise<ParsedDataWorkbook> {
  const bySheet: Record<string, DataRow[]> = {};

  // حالة كل sheet بتتصفّر لما اسم الـ sheet يتغيّر بين صف وصف (أول صف من
  // كل sheet بيوصل برقم اسم مختلف عن اللي قبله).
  let currentSheetName: string | null = null;
  let headers: string[] = [];
  let phoneCol = -1;
  let storeUrlCol = -1;
  let answeredCol = -1;
  let meetingCol = -1;
  let followDateCol = -1;
  let commentCol = -1;
  let comment2Col = -1;
  let isHeaderRow = true;
  let rows: DataRow[] = [];

  const finishCurrentSheet = () => {
    if (currentSheetName && rows.length > 0) {
      bySheet[currentSheetName.trim()] = rows;
    }
  };

  await streamXlsxSheets(buffer, (sheetName, values: XlsxCellValue[]) => {
    if (sheetName !== currentSheetName) {
      finishCurrentSheet();
      currentSheetName = sheetName;
      headers = [];
      phoneCol = -1;
      storeUrlCol = -1;
      answeredCol = -1;
      meetingCol = -1;
      followDateCol = -1;
      commentCol = -1;
      comment2Col = -1;
      isHeaderRow = true;
      rows = [];
    }

    if (values.length === 0) return; // صف فاضي تمامًا — بتجاهله زي includeEmpty:false السابق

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

  finishCurrentSheet();

  return { bySheet };
}
