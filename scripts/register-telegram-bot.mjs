import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { DEFAULT_APP_URL, getWebhookSecret } from "../netlify/lib/telegram.js";

const rl = createInterface({ input: stdin, output: stdout });
const appUrlInput = await rl.question(`Netlify app URL [${DEFAULT_APP_URL}] `);
rl.close();
const appUrl = appUrlInput.trim() || DEFAULT_APP_URL;
let parsedUrl;
try { parsedUrl = new URL(appUrl); }
catch { throw new Error("Enter a valid HTTPS Netlify URL."); }
if (parsedUrl.protocol !== "https:") throw new Error("The Mini App and webhook must use HTTPS.");

const botToken = await readHidden("New Books Wrapped bot token (input hidden): ");
if (!botToken) throw new Error("No bot token entered.");

const shortDescription = "Your reading list, wrapped in story cards 📚";
const description = "Send finished-book lists, one title per line: Author - Title - genre - place. A country can stand alone as a place; label a city, for example place: Tokyo. Choose when you finished the books and confirm the preview before adding them.";
const webhookUrl = new URL("/.netlify/functions/telegram-webhook", parsedUrl).toString();

await telegram("setMyDescription", { description });
await telegram("setMyShortDescription", { short_description: shortDescription });
await telegram("setMyCommands", {
  commands: [
    { command: "start", description: "Open Books Wrapped" },
    { command: "help", description: "How Books Wrapped works" },
    { command: "cancel", description: "Cancel a pending book import" },
  ],
});
await telegram("setWebhook", {
  url: webhookUrl,
  secret_token: getWebhookSecret(botToken),
  allowed_updates: ["message", "callback_query"],
});

stdout.write("Bot description, commands, and Books Wrapped webhook are configured.\n");
stdout.write("Open the bot and send /start to see the welcome message and app button.\n");

async function telegram(method, payload) {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) {
    throw new Error(`Telegram ${method} failed: ${result.description || response.statusText}`);
  }
}

function readHidden(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("Run this command in an interactive Terminal so the bot token can be entered without echoing it.");
  }
  return new Promise((resolve, reject) => {
    let value = "";
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
    };
    const onData = (chunk) => {
      for (const char of chunk) {
        if (char === "\u0003") {
          cleanup();
          reject(new Error("Cancelled."));
          return;
        }
        if (char === "\r" || char === "\n") {
          cleanup();
          resolve(value.trim());
          return;
        }
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else value += char;
      }
    };
    stdin.on("data", onData);
  });
}
