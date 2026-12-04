import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_CARD_BYTES = 5 * 1024 * 1024;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

export default async function telegramCard(request) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed." }, 405, { Allow: "POST" });
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) return json({ error: "Telegram card delivery is not configured." }, 503);

  const authorization = request.headers.get("authorization") || "";
  const initData = authorization.startsWith("tma ") ? authorization.slice(4) : "";
  const userId = getTelegramUserId(initData, botToken);
  if (!userId) return json({ error: "Telegram session is missing or expired. Reopen the app from its bot." }, 401);

  let file;
  try { file = (await request.formData()).get("document"); }
  catch { return json({ error: "The card upload could not be read." }, 400); }
  if (!file || typeof file.arrayBuffer !== "function" || file.type !== "image/png") {
    return json({ error: "Choose a PNG recap card to send." }, 400);
  }
  if (!/^books-wrapped-\d{4}-(overview(?:-\d+)?|month-\d{2}(?:-\d+)?|genres|settings)\.png$/.test(file.name || "")) {
    return json({ error: "This file is not a Books Wrapped card." }, 400);
  }
  if (!file.size || file.size > MAX_CARD_BYTES) return json({ error: "The PNG card is too large to send." }, 413);

  const bytes = new Uint8Array(await file.slice(0, PNG_SIGNATURE.length).arrayBuffer());
  if (!PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    return json({ error: "The uploaded file is not a valid PNG." }, 400);
  }

  const telegramForm = new FormData();
  telegramForm.set("chat_id", userId);
  telegramForm.set("document", file, file.name);
  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendDocument`, {
      method: "POST",
      body: telegramForm,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) {
      console.error("Telegram card delivery failed with status", response.status);
      return json({ error: "Telegram could not send this card. Please try again." }, 502);
    }
  } catch {
    return json({ error: "Could not reach Telegram. Please try again." }, 502);
  }

  return json({ ok: true });
}

function getTelegramUserId(initData, botToken) {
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
  return String(user.id);
}

function json(data, status = 200, extraHeaders = {}) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", ...extraHeaders },
  });
}
