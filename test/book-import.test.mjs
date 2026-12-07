import test from "node:test";
import assert from "node:assert/strict";
import { isCountryName, parseBookLine, sameBook, settingKey } from "../book-import.js";
import { parseFinishedMonth, parseTelegramBookMessage } from "../netlify/lib/telegram-book-import.mjs";

test("parses numbered English and Russian book lines", () => {
  assert.deepEqual(parseBookLine("1. Аня Бергман «Ведьмы с Вардё»"), {
    author: "Аня Бергман", title: "Ведьмы с Вардё", genre: "", setting: "",
  });
  assert.deepEqual(parseBookLine("2) Fredrik Backman “My friends”"), {
    author: "Fredrik Backman", title: "My friends", genre: "", setting: "",
  });
});

test("keeps apostrophes inside quoted book titles", () => {
  assert.deepEqual(parseBookLine("Margaret Atwood “The Handmaid's Tale”"), {
    author: "Margaret Atwood", title: "The Handmaid's Tale", genre: "", setting: "",
  });
});

test("parses optional genre and place after a quoted title", () => {
  assert.deepEqual(parseBookLine("1. Аня Бергман «Ведьмы с Вардё», исторический роман, Норвегия"), {
    author: "Аня Бергман", title: "Ведьмы с Вардё", genre: "исторический роман", setting: "Норвегия",
  });
});

test("parses dash-separated genre and place, including each optional field alone", () => {
  assert.deepEqual(parseBookLine("Anya Bergman - The Witches of Vardo - historical novel - Norway"), {
    author: "Anya Bergman", title: "The Witches of Vardo", genre: "historical novel", setting: "Norway",
  });
  assert.deepEqual(parseBookLine("Yuzuki Asako - Butter - Japan"), {
    author: "Yuzuki Asako", title: "Butter", genre: "", setting: "Japan",
  });
  assert.deepEqual(parseBookLine("Andy Weir - Project Hail Mary - science fiction"), {
    author: "Andy Weir", title: "Project Hail Mary", genre: "science fiction", setting: "",
  });
});

test("supports labels for city places in dash-separated metadata", () => {
  assert.deepEqual(parseBookLine("Andy Weir - Project Hail Mary - genre: science fiction - place: Tokyo"), {
    author: "Andy Weir", title: "Project Hail Mary", genre: "science fiction", setting: "Tokyo",
  });
});

test("parses dash-separated metadata after a quoted title with an apostrophe", () => {
  assert.deepEqual(parseBookLine("Margaret Atwood “The Handmaid's Tale” - dystopian fiction - Canada"), {
    author: "Margaret Atwood", title: "The Handmaid's Tale", genre: "dystopian fiction", setting: "Canada",
  });
});

test("does not treat a listening note as the genre", () => {
  assert.deepEqual(parseBookLine('1. Margaret Atwood - “The Testaments” (audio), антиутопия'), {
    author: "Margaret Atwood", title: "The Testaments", genre: "антиутопия", setting: "",
  });
});

test("recognizes English and Russian country names as the same setting", () => {
  assert.equal(isCountryName("Japan"), true);
  assert.equal(isCountryName("Япония"), true);
  assert.equal(settingKey("Japan"), settingKey("Япония"));
  assert.deepEqual(parseBookLine("18. Юзуки Асако «Масло», Japan"), {
    author: "Юзуки Асако", title: "Масло", genre: "", setting: "Japan",
  });
});

test("detects duplicates despite punctuation and capitalization differences", () => {
  assert.equal(sameBook(
    { author: "Margaret Atwood", title: "The Handmaid's Tale" },
    { author: "MARGARET ATWOOD", title: "The Handmaid’s Tale" },
  ), true);
});

test("accepts numeric, English, and Russian finish months", () => {
  assert.equal(parseFinishedMonth("2026-01"), "2026-01");
  assert.equal(parseFinishedMonth("January 2026"), "2026-01");
  assert.equal(parseFinishedMonth("2026 декабрь"), "2026-12");
  assert.equal(parseFinishedMonth("январь 2026"), "2026-01");
  assert.equal(parseFinishedMonth("2026-13"), "");
});

test("parses a month header and metadata in a Telegram list", () => {
  const result = parseTelegramBookMessage("Finished: January 2026\n1. Аня Бергман «Ведьмы с Вардё», исторический роман, Норвегия\n2. Margaret Atwood - “The Testaments” (audio), антиутопия");
  assert.equal(result.finished, "2026-01");
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.books.map(({ author, title, finished, genres, settings }) => ({ author, title, finished, genres, settings })), [
    { author: "Аня Бергман", title: "Ведьмы с Вардё", finished: "2026-01", genres: ["исторический роман"], settings: ["Норвегия"] },
    { author: "Margaret Atwood", title: "The Testaments", finished: "2026-01", genres: ["антиутопия"], settings: [] },
  ]);
});

test("requires every line to be parseable before a Telegram import can be saved", () => {
  const result = parseTelegramBookMessage("Andy Weir “Project Hail Mary”\nnot a book entry");
  assert.equal(result.books.length, 1);
  assert.match(result.errors[0], /Line 2/);
});
