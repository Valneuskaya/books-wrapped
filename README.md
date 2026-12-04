# Books Wrapped
# Books Wrapped

A first static prototype for a personal reading recap, designed to open in a browser or a Telegram Mini App.

## What it does

- Manually add a finished book, author, finish date, genres, and story settings.
- Choose a year and see the total, most-read genre, and most-visited story setting.
- Edit or remove books from the list.
- Download three shareable PNG recap cards, or open the device share sheet when supported.
- Save the list in the current browser on the current device.

In a regular browser, the list is saved locally on that device. When opened as a Telegram Mini App, the page loads and saves the list through `netlify/functions/library.mjs`, keyed to the verified Telegram account. That function stores each list in Netlify Blobs in the EU Central (Frankfurt) region and checks Telegram's signed launch data before accessing it.

Cloud saving requires the app to be deployed to Netlify and the private `TELEGRAM_BOT_TOKEN` environment variable to be set in the Netlify project settings. Do not put the bot token in this repository or in browser code.

## Run locally

Open `index.html` in a browser, or serve this folder with any static file server.

## Deploy

Connect this repository to Netlify. The `netlify.toml` publishes the project root and Netlify detects functions in `netlify/functions/`. Set `TELEGRAM_BOT_TOKEN` in the Netlify UI. After deployment, set the deployed HTTPS URL as the Mini App URL for the separate Books Wrapped bot in `@BotFather`.
