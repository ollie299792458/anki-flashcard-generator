# Chinese → Anki Flashcard Creator

A zero-state web app that generates natural Chinese example-sentence flashcards from a Chinese word and its English translation using Gemini, then exports **double-sided** cards (**Chinese → Everything** and **English → Everything**) ready for **additive** import into Anki.

## Features

- **Zero-state architecture**: No database, no user accounts, and no persisted card history—everything is generated on demand and exported cleanly.
- **Double-sided study**: Every sentence generates two cards:
  1. **Chinese → Everything**: Front shows the Chinese sentence (with the target word highlighted); Back reveals Pinyin, English translation, target word breakdown, and usage note.
  2. **English → Everything**: Front shows the English sentence; Back reveals the Chinese sentence, Pinyin, target word breakdown, and usage note.
- **Interactive preview & edit**: Toggle card direction, flip cards, edit Hanzi/Pinyin/English/notes inline, or uncheck sentences before exporting.
- **Additive Anki imports (`.apkg` & `.txt`)**:
  - **`.apkg`**: Uses a fixed note type (`Chinese Sentence (Double-Sided)`), deterministic deck ID per deck name, and deterministic note GUIDs so importing new words always adds to the same deck without duplicating note types or overwriting existing cards.
  - **`.txt`**: Uses Anki 2.1.54+ `#separator:tab`, `#html:true`, `#deck:...`, and `#notetype:Basic` headers and emits two rows per sentence (`zh-to-en` and `en-to-zh`).

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure your Gemini API key:
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and set `GEMINI_API_KEY=...`.
3. Start the server:
   ```bash
   npm start
   ```
4. Open [http://localhost:3000](http://localhost:3000) in your browser.

## Scripts

- `npm start` — Run the server (`node src/server.js`)
- `npm run dev` — Run with file watching (`node --watch src/server.js`)
- `npm test` — Run unit and HTTP route tests (`node --test test/*.test.js`)
