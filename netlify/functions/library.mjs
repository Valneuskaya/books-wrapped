import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { getStore } from "@netlify/blobs";

const STORE = getStore({
  name: "books-wrapped-readers",
  region: "eu-central-1",
  consistency: "strong",
});

export default async function library(request) {
  if (request.method !== "GET" && request.method !== "PUT") {
    return json({ error: "Method not allowed." }, 405, { Allow: "GET, PUT" });
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) return json({ error: "Cloud saving is not configured yet." }, 503);

  const authorization = request.headers.get("authorization") || "";
  const initData = authorization.startsWith("tma ") ? authorization.slice(4) : "";
  const readerKey = getReaderKey(initData, botToken);
  if (!readerKey) return json({ error: "Telegram session is missing or expired. Reopen the app from its bot." }, 401);

  try {
    if (request.method === "GET") {
      const saved = await STORE.get(readerKey, { type: "json" });
      return json({ books: Array.isArray(saved?.books) ? saved.books : [] });
    }

    const rawBody = await request.text();
    if (rawBody.length > 512_000) return json({ error: "This reading list is too large to save." }, 413);
    let input;
    try { input = JSON.parse(rawBody); }
    catch { return json({ error: "The reading list could not be read." }, 400); }
    const books = sanitizeBooks(input?.books);
    if (!books) return json({ error: "One or more book entries are invalid." }, 400);

    await STORE.setJSON(readerKey, { books });
    return json({ ok: true });
  } catch {
    return json({ error: "Cloud storage is temporarily unavailable. Please try again." }, 503);
  }
}

function getReaderKey(initData, botToken) {
  if (!initData || initData.length > 20_000) return null;
  const params = new URLSearchParams(initData);
  const hashes = params.getAll("hash");
  if (hashes.length !== 1 || !/^[a-f0-9]{64}$/i.test(hashes[0])) return null;

  const authDateValues = params.getAll("auth_date");
  const users = params.getAll("user");
  if (authDateValues.length !== 1 || users.length !== 1) return null;
  const authDate = Number(authDateValues[0]);
  const age = Math.floor(Date.now() / 1000) - authDate;
  if (!Number.isInteger(authDate) || age < -30 || age > 86_400) return null;

  const entries = [...params.entries()]
    .filter(([key]) => key !== "hash")
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  if (new Set(entries.map(([key]) => key)).size !== entries.length) return null;
  const checkString = entries.map(([key, value]) => `${key}=${value}`).join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  const calculatedHash = createHmac("sha256", secretKey).update(checkString).digest();
  const suppliedHash = Buffer.from(hashes[0], "hex");
  if (calculatedHash.length !== suppliedHash.length || !timingSafeEqual(calculatedHash, suppliedHash)) return null;

  let user;
  try { user = JSON.parse(users[0]); }
  catch { return null; }
  if (!Number.isSafeInteger(user?.id) || user.id <= 0) return null;

  const pseudonymousId = createHash("sha256").update(String(user.id)).digest("hex");
  return `reader:${pseudonymousId}`;
}

function sanitizeBooks(value) {
  if (!Array.isArray(value) || value.length > 2_000) return null;
  const cleaned = [];
  for (const book of value) {
    if (!book || typeof book !== "object") return null;
    const id = cleanString(book.id, 80);
    const title = cleanString(book.title, 120);
    const author = cleanString(book.author, 100);
    const finished = cleanString(book.finished, 10);
    if (!id || !title || !/^(\d{4}-\d{2}|\d{4}-\d{2}-\d{2})$/.test(finished) || !validDate(finished)) return null;
    const genres = cleanTags(book.genres);
    const settings = cleanTags(book.settings);
    if (!genres || !settings) return null;
    cleaned.push({ id, title, author, finished, genres, settings });
  }
  return cleaned;
}

function cleanString(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function cleanTags(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 12 || value.some((tag) => typeof tag !== "string" || tag.length > 80)) return null;
  return value.map((tag) => tag.trim()).filter(Boolean);
}

function validDate(value) {
  const month = /^(\d{4})-(\d{2})$/.exec(value);
  if (month) return Number(month[2]) >= 1 && Number(month[2]) <= 12;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function json(data, status = 200, extraHeaders = {}) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", ...extraHeaders },
  });
}
