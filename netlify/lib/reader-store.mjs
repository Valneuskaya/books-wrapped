import { createHash } from "node:crypto";
import { getStore } from "@netlify/blobs";

export const STORE = getStore({
  name: "books-wrapped-readers",
  region: "eu-central-1",
  consistency: "strong",
});

export function readerKeyFromTelegramId(telegramId) {
  if (!Number.isSafeInteger(telegramId) || telegramId <= 0) return null;
  const pseudonymousId = createHash("sha256").update(String(telegramId)).digest("hex");
  return `reader:${pseudonymousId}`;
}
