import { timingSafeEqual } from "node:crypto";
import { sameBook } from "../../book-import.js";
import { readerKeyFromTelegramId, STORE } from "../lib/reader-store.mjs";
import { MAX_IMPORT_BOOKS, parseFinishedMonth, parseTelegramBookMessage } from "../lib/telegram-book-import.mjs";
import { DEFAULT_APP_URL, getWebhookSecret } from "../lib/telegram.js";

const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export default async function telegramWebhook(request) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405, headers: { Allow: "POST" } });
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) return Response.json({ error: "Bot is not configured." }, { status: 503 });

  const providedSecret = Buffer.from(request.headers.get("x-telegram-bot-api-secret-token") || "");
  const expectedSecret = Buffer.from(getWebhookSecret(botToken));
  if (providedSecret.length !== expectedSecret.length || !timingSafeEqual(providedSecret, expectedSecret)) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  let update;
  try { update = await request.json(); }
  catch { return Response.json({ error: "Invalid update." }, { status: 400 }); }

  if (update?.callback_query) {
    await handleCallback(update.callback_query, botToken);
    return Response.json({ ok: true });
  }

  const message = update?.message;
  if (message?.chat?.type !== "private" || typeof message?.text !== "string") {
    return Response.json({ ok: true });
  }

  const command = message.text.trim().match(/^\/(start|help|cancel)(?:@[a-z0-9_]+)?(?:\s|$)/i)?.[1]?.toLowerCase();
  if (command === "start" || command === "help") {
    await sendWelcome(message.chat.id, command);
    return Response.json({ ok: true });
  }

  const readerKey = readerKeyFromTelegramId(message.from?.id);
  if (!readerKey) return Response.json({ ok: true });
  const draftKey = getDraftKey(readerKey);
  const draft = await readDraft(draftKey);

  if (command === "cancel") {
    if (draft) await STORE.delete(draftKey);
    await sendMessage(message.chat.id, draft ? "Import cancelled." : "There is no book list waiting to import.");
    return Response.json({ ok: true });
  }

  if (draft?.stage === "confirm") {
    await sendMessage(message.chat.id, "Your book list is ready to review. Use the buttons below to save it or cancel.", confirmationKeyboard());
    return Response.json({ ok: true });
  }

  if (draft?.stage === "month") {
    const month = parseFinishedMonth(message.text.trim());
    if (!month) {
      await sendMessage(message.chat.id, "I’m waiting for the finish month. Send it as YYYY-MM, for example 2026-01. Or send /cancel to start over.");
      return Response.json({ ok: true });
    }
    draft.finished = month;
    draft.stage = "confirm";
    draft.updatedAt = Date.now();
    await STORE.setJSON(draftKey, draft);
    await sendImportPreview(message.chat.id, draft);
    return Response.json({ ok: true });
  }

  await beginImport(message.chat.id, message.text, draftKey);
  return Response.json({ ok: true });
}

async function beginImport(chatId, text, draftKey) {
  const result = parseTelegramBookMessage(text);
  if (result.errors.length) {
    const tooMany = result.errors[0].includes(`up to ${MAX_IMPORT_BOOKS}`);
    const guidance = tooMany ? " Split the list into smaller messages, or use the app for a larger list." : "";
    await sendMessage(chatId, `I couldn’t parse the list, so nothing was saved.\n${result.errors.slice(0, 6).join("\n")}${result.errors.length > 6 ? `\nAnd ${result.errors.length - 6} more.` : ""}${guidance}`);
    return;
  }

  const draft = { stage: result.finished ? "confirm" : "month", books: result.books, finished: result.finished, createdAt: Date.now(), updatedAt: Date.now() };
  await STORE.setJSON(draftKey, draft);
  if (result.finished) {
    await sendImportPreview(chatId, draft);
  } else {
    await sendMessage(chatId, `I found ${result.books.length} ${result.books.length === 1 ? "book" : "books"}. Which month and year did you finish them?`, monthKeyboard());
  }
}

async function handleCallback(callback, botToken) {
  const chat = callback.message?.chat;
  const readerKey = readerKeyFromTelegramId(callback.from?.id);
  if (!chat || chat.type !== "private" || !readerKey) {
    await answerCallback(callback.id, "Open the private chat with Books Wrapped to import books.", botToken);
    return;
  }

  const data = String(callback.data || "");
  const draftKey = getDraftKey(readerKey);
  const draft = await readDraft(draftKey);
  if (!draft) {
    await answerCallback(callback.id, "This import has expired or was already handled.", botToken);
    return;
  }

  if (data === "month:custom" && draft.stage === "month") {
    draft.updatedAt = Date.now();
    await STORE.setJSON(draftKey, draft);
    await answerCallback(callback.id, "");
    await sendMessage(chat.id, "Send the finish month as YYYY-MM, for example 2026-01.");
    return;
  }

  if (data.startsWith("month:") && draft.stage === "month") {
    const month = parseFinishedMonth(data.slice("month:".length));
    if (!month) {
      await answerCallback(callback.id, "Choose a valid month.", botToken);
      return;
    }
    draft.finished = month;
    draft.stage = "confirm";
    draft.updatedAt = Date.now();
    await STORE.setJSON(draftKey, draft);
    await answerCallback(callback.id, "");
    await sendImportPreview(chat.id, draft);
    return;
  }

  if (data === "import:cancel") {
    await STORE.delete(draftKey);
    await answerCallback(callback.id, "Import cancelled.", botToken);
    await sendMessage(chat.id, "Import cancelled.");
    return;
  }

  if (data === "import:confirm" && draft.stage === "confirm" && draft.finished) {
    const saved = await STORE.get(readerKey, { type: "json" });
    const existingBooks = Array.isArray(saved?.books) ? saved.books : [];
    const additions = [];
    let skipped = 0;
    draft.books.forEach((book) => {
      if (existingBooks.some((existing) => sameBook(existing, book)) || additions.some((existing) => sameBook(existing, book))) skipped += 1;
      else additions.push(book);
    });
    if (existingBooks.length + additions.length > 2_000) {
      await answerCallback(callback.id, "Your reading list has reached its current limit.", botToken);
      await sendMessage(chat.id, "These books weren’t added because your list is at its current limit of 2,000 books.");
      return;
    }
    if (additions.length) await STORE.setJSON(readerKey, { books: [...existingBooks, ...additions] });
    await STORE.delete(draftKey);
    await answerCallback(callback.id, "Saved to your reading list.", botToken);
    const savedCount = `${additions.length} ${additions.length === 1 ? "book" : "books"} added`;
    const duplicateCount = skipped ? `; ${skipped} duplicate ${skipped === 1 ? "skipped" : "entries skipped"}` : "";
    await sendMessage(chat.id, `${savedCount}${duplicateCount}. Open Books Wrapped to see your updated list.`, appKeyboard());
    return;
  }

  await answerCallback(callback.id, "This import step is no longer active.", botToken);
}

async function readDraft(key) {
  const draft = await STORE.get(key, { type: "json" });
  if (!draft) return null;
  if (!Number.isFinite(draft.createdAt) || Date.now() - draft.createdAt > DRAFT_MAX_AGE_MS) {
    await STORE.delete(key);
    return null;
  }
  return draft;
}

function getDraftKey(readerKey) {
  return `pending-import:${readerKey.slice("reader:".length)}`;
}


function monthKeyboard() {
  const now = new Date();
  const current = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const previousDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const previous = `${previousDate.getUTCFullYear()}-${String(previousDate.getUTCMonth() + 1).padStart(2, "0")}`;
  return {
    inline_keyboard: [
      [monthButton(current), monthButton(previous)],
      [{ text: "Choose another month", callback_data: "month:custom" }],
    ],
  };
}

function monthButton(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  const label = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));
  return { text: label, callback_data: `month:${month}` };
}

function confirmationKeyboard() {
  return { inline_keyboard: [[
    { text: "Add these books", callback_data: "import:confirm" },
    { text: "Cancel", callback_data: "import:cancel" },
  ]] };
}

async function sendImportPreview(chatId, draft) {
  const [year, month] = draft.finished.split("-").map(Number);
  const monthName = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
  const chunks = [`I found ${draft.books.length} ${draft.books.length === 1 ? "book" : "books"} finished in ${monthName}:`];
  draft.books.forEach((book, index) => {
    const metadata = [...book.genres, ...book.settings];
    const details = metadata.length ? ` — ${metadata.join(", ")}` : "";
    const line = `${index + 1}. ${book.author} — ${book.title}${details}`;
    const chunk = chunks.length - 1;
    if (chunks[chunk].length + line.length + 1 > 3_500) chunks.push("Continued:");
    chunks[chunks.length - 1] += `\n${line}`;
  });
  chunks[chunks.length - 1] += "\n\nReview the full list above. Add all of these books, or cancel and send a corrected list.";
  for (const [index, text] of chunks.entries()) {
    const markup = index === chunks.length - 1 ? confirmationKeyboard() : undefined;
    await sendMessage(chatId, text, markup);
  }
}

function appKeyboard() {
  const appUrl = process.env.BOOKS_WRAPPED_APP_URL || DEFAULT_APP_URL;
  return { inline_keyboard: [[{ text: "Open Books Wrapped", web_app: { url: appUrl } }]] };
}

function welcomeKeyboard() {
  return appKeyboard();
}

function formatWelcome(command) {
  return command === "help"
    ? "Send one finished book per line as Author - Title. Add optional genre and place with more dashes: Author - Title - genre - place. You can leave either field out. A country is recognized as a place; label a city, for example “place: Tokyo”. I’ll ask when you finished the books and show a preview before saving."
    : "Welcome to Books Wrapped! 📚\n\nSend one finished book per line as Author - Title. Add optional genre and place with more dashes: Author - Title - genre - place. You can leave either field out. For a city, add “place:”, for example “place: Tokyo”.\n\nI’ll ask when you finished the books and show a preview before saving. You can also manage your list and make recap cards in the app.";
}

async function sendWelcome(chatId, command) {
  await sendMessage(chatId, formatWelcome(command), welcomeKeyboard());
}

async function sendMessage(chatId, text, replyMarkup) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, ...(replyMarkup ? { reply_markup: replyMarkup } : {}) }),
    });
    if (!response.ok) console.error("Telegram sendMessage failed with status", response.status);
  } catch {
    console.error("Telegram sendMessage request failed.");
  }
}

async function answerCallback(callbackId, text, botToken = process.env.TELEGRAM_BOT_TOKEN) {
  try {
    await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callback_query_id: callbackId, ...(text ? { text } : {}) }),
    });
  } catch {
    console.error("Telegram callback acknowledgement failed.");
  }
}
