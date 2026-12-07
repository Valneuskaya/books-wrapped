# Books Wrapped
# Books Wrapped

A first static prototype for a personal reading recap, designed to open in a browser or a Telegram Mini App.

## What it does

- Add a finished book with its finish month and year, genres, and story setting.
- Add several finished books at once by pasting a list with numbering, quoted titles, optional genres and story settings, and parenthetical notes; choose their shared finish month. Metadata can follow the title after commas or dashes.
- Send a finished-book list to the Telegram bot; choose the finish month, review the parsed books, and confirm before saving. Add an optional genre and place with dashes after the title. A country name can stand alone as a place; prefix a city with `place:`, for example `place: Tokyo`. Duplicate books are skipped.
- Keep book titles, author names, and genre or setting labels in their original language; country names in English and Russian are recognized as the same setting for recap counts.
- Choose a year and see the total, most-read genre, and most-visited story setting.
- Edit or remove books from the list.
- Create shareable PNG recap cards with every title in one compact yearly overview card; the card grows taller for longer reading lists. Choose one yearly overview or an optional card for each month. Download cards in a browser or send them to the bot chat from Telegram.
- Save the list in the current browser on the current device.

In a regular browser, the list is saved locally on that device. When opened as a Telegram Mini App, the page loads and saves the list through `netlify/functions/library.mjs`, keyed to the verified Telegram account. That function stores each list in Netlify Blobs in the EU Central (Frankfurt) region and checks Telegram's signed launch data before accessing it.

Cloud saving requires the app to be deployed to Netlify and the private `TELEGRAM_BOT_TOKEN` environment variable to be set in the Netlify project settings. Do not put the bot token in this repository or in browser code.

When opened as a Telegram Mini App, the recap cards are sent to the reader's bot chat as PNG files so they can be saved from Telegram. The `telegram-card` Netlify function validates Telegram's signed launch data before sending a card through the Bot API.

## Telegram welcome flow

After the latest deploy is live, run `node scripts/register-telegram-bot.mjs` in an interactive Terminal. Enter the Netlify HTTPS URL (or press Enter to use the current URL), then enter the bot token at the hidden prompt. The script configures the Telegram description, `/start`, `/help`, and `/cancel` commands, and webhook without saving or printing the token. The same token must be set as `TELEGRAM_BOT_TOKEN` in Netlify. If the Netlify URL changes later, update `BOOKS_WRAPPED_APP_URL` in Netlify and run the registration script again.

## Run locally

Open `index.html` in a browser, or serve this folder with any static file server.

## Deploy

Connect this repository to Netlify. The `netlify.toml` publishes the project root and Netlify detects functions in `netlify/functions/`. Set `TELEGRAM_BOT_TOKEN` in the Netlify UI. After deployment, set the deployed HTTPS URL as the Mini App URL for the separate Books Wrapped bot in `@BotFather`.
