



































import { language } from "../i18n";


export interface WritingActivityRecord {

  date: string;

  value: number;
}


export interface HotForceCell {

  date: string;
  value: number;

  level: 0 | 1 | 2 | 3 | 4;
}


export interface HotForceColumn {

  month: string;

  cells: HotForceCell[];
}


export interface HotForceImage {
  columns: HotForceColumn[];

  maxValue: number;

  totalCount: number;

  dayCount: number;

  start: string;
  end: string;
}


const MAX_WEEKS = 53;

const MIN_WEEKS = 8;

const DEFAULT_WEEKS = 26;

const MAX_ACTIVITY_RECORDS = 400;





















export function parseWritingActivityRecords(raw: unknown): WritingActivityRecord[] {
  if (typeof raw !== "string") return [];
  const valuesByDate = new Map<string, number>();
  for (const token of raw.split(/\s+/)) {
    if (!token || valuesByDate.size >= MAX_ACTIVITY_RECORDS) continue;
    const split = token.indexOf(":");
    if (split <= 0) continue;
    const date = token.slice(0, split);
    if (!parseLocalDate(date)) continue;
    const value = Number(token.slice(split + 1));
    if (!Number.isFinite(value) || value < 0) continue;
    valuesByDate.set(date, Math.floor(value));
  }
  return [...valuesByDate].map(([date, value]) => ({ date, value }));
}


function isDatePeriod(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}







function parseLocalDate(date: string): Date | null {
  if (!isDatePeriod(date)) return null;
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(year, month - 1, day);

  if (d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return d;
}


function dateString(d: Date): string {
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}


function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}


function weekdayIndex(date: Date): number {
  return (date.getDay() + 6) % 7;
}


function activityLevel(value: number, maxValue: number): 0 | 1 | 2 | 3 | 4 {
  if (value <= 0) return 0;
  if (maxValue <= 0) return 1;
  if (value * 4 <= maxValue) return 1;
  if (value * 2 <= maxValue) return 2;
  if (value * 4 <= maxValue * 3) return 3;
  return 4;
}








export function computeHeatmap(
  records: WritingActivityRecord[],
  requestedEnd: string,
  requestedWeeks: number,
): HotForceImage {
  const emptyImage: HotForceImage = {
    columns: [],
    maxValue: 0,
    totalCount: 0,
    dayCount: 0,
    start: "",
    end: "",
  };
  const valuesByDate = new Map(records.map((record) => [record.date, record.value]));

  let endDate = parseLocalDate(requestedEnd);
  if (!endDate) {
    for (const record of records) {
      const date = parseLocalDate(record.date);
      if (date && (!endDate || date > endDate)) endDate = date;
    }
  }
  if (!endDate) return emptyImage;

  const columnCount = Math.min(
    MAX_WEEKS,
    Math.max(MIN_WEEKS, Math.floor(requestedWeeks) || DEFAULT_WEEKS),
  );

  const endColumnStart = addDays(endDate, -weekdayIndex(endDate));
  const firstColumnStart = addDays(endColumnStart, -(columnCount - 1) * 7);

  const columns: HotForceColumn[] = [];
  let maxValue = 0;
  let totalCount = 0;
  let dayCount = 0;
  let previousMonthLabel = "";
  for (let c = 0; c < columnCount; c++) {
    const localColumnStart = addDays(firstColumnStart, c * 7);
    const cells: HotForceCell[] = [];
    for (let r = 0; r < 7; r++) {
      const localDate = addDays(localColumnStart, r);
      if (localDate > endDate) break;
      const key = dateString(localDate);
      const value = valuesByDate.get(key) ?? 0;
      if (value > maxValue) maxValue = value;
      totalCount += value;
      if (value > 0) dayCount += 1;
      cells.push({ date: key, value, level: 0 });
    }


    const localLabel = changedMonthLabel(localColumnStart, previousMonthLabel);
    columns.push({ month: localLabel, cells });
    previousMonthLabel = localLabel || previousMonthLabel;
  }


  for (const column of columns) {
    for (const cell of column.cells) {
      cell.level = activityLevel(cell.value, maxValue);
    }
  }

  return {
    columns,
    maxValue,
    totalCount,
    dayCount,
    start: dateString(firstColumnStart),
    end: dateString(endDate),
  };
}












function changedMonthLabel(localColumnStart: Date, previousMonth: string): string {
  const local = monthName(localColumnStart);
  return local === previousMonth ? "" : local;
}


let monthFormatter: { language: string; formatter: Intl.DateTimeFormat } | null = null;

function monthName(date: Date): string {
  const currentLanguage = language();
  if (!monthFormatter || monthFormatter.language !== currentLanguage) {
    monthFormatter = {
      language: currentLanguage,
      formatter: new Intl.DateTimeFormat(currentLanguage, { month: "short" }),
    };
  }
  return monthFormatter.formatter.format(date);
}
