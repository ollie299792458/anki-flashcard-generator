# Chinese → Anki Flashcard Generator

A zero-state web application that turns any Chinese word and English translation into natural example-sentence flashcards powered by Gemini, exporting **double-sided** cards (**Chinese → Everything** and **English → Everything**) ready for **additive** import into Anki.

## Features

- **Zero-state design**: No database, accounts, or persisted card history—everything is generated on demand (`store: false` on Gemini Interactions) and exported directly.
- **Batch upload & auto-inference**: Switch to **Batch List** to paste comma- or newline-separated words (Chinese, English, or pairs like `习惯: habit`), or leave one side blank in **Single Word** mode—missing Chinese/English terms and Pinyin are automatically inferred and presented in an editable review list before generating cards.
- **First-start API key setup**: If `GEMINI_API_KEY` is not set on startup, a setup modal prompts you for a key (from [Google AI Studio](https://aistudio.google.com/apikey)) and saves it locally to `.env`.
- **Double-sided cards**: Every sentence produces two cards:
  1. **Chinese → Everything**: Front shows the Chinese sentence with the target word highlighted; Back shows Pinyin, English translation, target word breakdown, and usage note.
  2. **English → Everything**: Front shows the English translation; Back shows the Chinese sentence, Pinyin, target word breakdown, and usage note.
- **Interactive preview & editing**: Flip cards, play Mandarin Chinese TTS audio directly in the browser, switch between `ZH → All` and `EN → All`, edit Hanzi/Pinyin/English/notes inline, or uncheck sentences before exporting.
- **Chinese TTS audio**: Defaults to free, unlimited Mandarin Neural TTS (`msedge-tts` MP3 voices like `zh-CN-XiaoxiaoNeural`), with optional Gemini 3.8 TTS (`gemini-3.8-flash-tts` / `gemini-3.8-flash-lite-tts`) in Advanced Settings, and embeds audio clips directly into `.apkg` exports.
- **Additive Anki imports (`.apkg` & `.txt`)**:
  - **`.apkg`**: Uses a fixed note type (`Chinese Sentence (Double-Sided)`), deterministic deck IDs per deck name, and deterministic note GUIDs so importing new words always appends into the same deck without creating duplicate note types or overwriting existing cards.
  - **`.txt`**: Uses Anki 2.1.54+ `#separator:tab`, `#html:true`, `#deck:...`, and `#notetype:Basic` headers and emits two rows per sentence (`zh-to-en` and `en-to-zh`).

## Quick Start

1. **Install dependencies** (requires Node.js 20+):
   ```bash
   npm install
   ```
2. **Start the server**:
   ```bash
   npm start
   ```
3. **Open [http://localhost:3000](http://localhost:3000)**:
   - On first run without a `.env` file, a setup dialog will ask for your Gemini API key and write it to `.env` automatically (which is gitignored).
   - Or configure `.env` manually beforehand:
     ```bash
     cp .env.example .env
     ```

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | *(required)* | Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey). |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Primary Gemini model (automatically falls back to `gemini-4-hydrogen` on transient 429/503/timeout errors). |
| `PORT` | `3000` | Port the Express server listens on. |

## How Additive Anki Import Works

### Option 1: `.apkg` Package (Recommended)
1. Click **Download .apkg** in the app.
2. Double-click the downloaded `.apkg` file (or choose **File → Import** in Anki).
3. Repeat for any new words using the same **Anki Deck Name**. Because the deck ID and note type ID are deterministic, Anki adds the new double-sided cards directly to your existing deck and updates matching notes instead of duplicating them.

### Option 2: `.txt` Tab-Separated File
1. Click **Download .txt** in the app.
2. In Anki, choose **File → Import** and select the `.txt` file.
3. Anki reads the embedded `#deck`, `#notetype:Basic`, and `#html:true` headers and imports both `zh-to-en` and `en-to-zh` cards into your deck.

## Development & Testing

- **Development mode** (auto-reloads on file changes):
  ```bash
  npm run dev
  ```
- **Run test suite**:
  ```bash
  npm test
  ```

## License

[MIT](LICENSE)
