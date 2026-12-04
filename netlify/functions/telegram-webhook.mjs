import { timingSafeEqual } from "node:crypto";
import { DEFAULT_APP_URL, getWebhookSecret } from "../lib/telegram.js";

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

  const message = update?.message;
  if (message?.chat?.type !== "private" || typeof message?.text !== "string") {
    return Response.json({ ok: true });
  }

  const command = message.text.trim().match(/^\/(start|help)(?:@[a-z0-9_]+)?(?:\s|$)/i)?.[1]?.toLowerCase();
  if (!command) return Response.json({ ok: true });

  const appUrl = process.env.BOOKS_WRAPPED_APP_URL || DEFAULT_APP_URL;
  const text = command === "help"
    ? "Add finished books in Books Wrapped, then choose a year to see your total, favorite genres, and story settings. Your list follows your Telegram account."
    : "Welcome to Books Wrapped! 📚\n\nKeep your finished books together, then turn a reading year into shareable cards for total books, favorite genres, and story settings.\n\nAdd books manually in the app, and edit or remove them whenever you need.";

  try {
    const telegramResponse = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: message.chat.id,
        text,
        reply_markup: {
          inline_keyboard: [[{ text: "Open Books Wrapped", web_app: { url: appUrl } }]],
        },
      }),
    });
    if (!telegramResponse.ok) console.error("Telegram welcome message failed with status", telegramResponse.status);
  } catch {
    console.error("Telegram welcome message request failed.");
  }

  return Response.json({ ok: true });
}
