import { randomUUID } from "node:crypto";
import { parseBookLine } from "../../book-import.js";

export const MAX_IMPORT_BOOKS = 100;

export function parseTelegramBookMessage(text) {
  const lines = String(text).split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  let finished = "";
  if (lines.length > 1) {
    finished = parseMonthHeader(lines[0]);
    if (finished) lines.shift();
  }
  if (!lines.length) return { finished, books: [], errors: ["Send one finished book per line, including the author and title."] };
  if (lines.length > MAX_IMPORT_BOOKS) return { finished, books: [], errors: [`I can import up to ${MAX_IMPORT_BOOKS} books per message.`] };

  const books = [];
  const errors = [];
  lines.forEach((line, index) => {
    const parsed = parseBookLine(line);
    if (!parsed) {
      errors.push(`Line ${index + 1}: include an author and quoted title, or use “Author - Title”.`);
      return;
    }
    books.push({
      id: randomUUID(),
      author: parsed.author.slice(0, 100),
      title: parsed.title.slice(0, 120),
      finished,
      genres: parsed.genre ? [parsed.genre.slice(0, 80)] : [],
      settings: parsed.setting ? [parsed.setting.slice(0, 80)] : [],
    });
  });
  return { finished, books, errors };
}

export function parseMonthHeader(line) {
  const match = line.match(/^(?:finished(?:\s+in)?|month)\s*:\s*(.+)$/i);
  return match ? parseFinishedMonth(match[1]) : parseFinishedMonth(line);
}

export function parseFinishedMonth(value) {
  const text = String(value).trim();
  const numeric = text.match(/^(\d{4})-(\d{1,2})$/);
  if (numeric && Number(numeric[2]) >= 1 && Number(numeric[2]) <= 12) {
    return `${numeric[1]}-${String(numeric[2]).padStart(2, "0")}`;
  }
  const named = text.match(/^([\p{L}.]+)\s+(\d{4})$/u) || text.match(/^(\d{4})\s+([\p{L}.]+)$/u);
  if (!named) return "";
  const monthText = (named[1].match(/^\d{4}$/) ? named[2] : named[1]).toLocaleLowerCase().replace(/\.$/, "");
  const year = named[1].match(/^\d{4}$/) ? named[1] : named[2];
  const months = {
    jan: 1, january: 1, январь: 1, января: 1,
    feb: 2, february: 2, февраль: 2, февраля: 2,
    mar: 3, march: 3, март: 3, марта: 3,
    apr: 4, april: 4, апрель: 4, апреля: 4,
    may: 5, май: 5, мая: 5,
    jun: 6, june: 6, июнь: 6, июня: 6,
    jul: 7, july: 7, июль: 7, июля: 7,
    aug: 8, august: 8, август: 8, августа: 8,
    sep: 9, sept: 9, september: 9, сентябрь: 9, сентября: 9,
    oct: 10, october: 10, октябрь: 10, октября: 10,
    nov: 11, november: 11, ноябрь: 11, ноября: 11,
    dec: 12, december: 12, декабрь: 12, декабря: 12,
  };
  const month = months[monthText];
  return month ? `${year}-${String(month).padStart(2, "0")}` : "";
}
