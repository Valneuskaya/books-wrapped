import { createHmac } from "node:crypto";

export function getWebhookSecret(botToken) {
  return createHmac("sha256", botToken)
    .update("books-wrapped-telegram-webhook-v1")
    .digest("hex");
}

export const DEFAULT_APP_URL = "https://books-wrapped.netlify.app/";
