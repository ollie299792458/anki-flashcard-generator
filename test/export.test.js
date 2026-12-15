import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";
import initSqlJs from "sql.js";
import { buildAnkiTxt } from "../src/export-txt.js";
import { buildAnkiApkg, MODEL_ID, NOTE_TYPE_NAME } from "../src/export-apkg.js";
import { ankiChecksum, deterministicGuid, deterministicIntId } from "../src/export-utils.js";
import { app, parseBatchInput } from "../src/server.js";

const SAMPLE_PAYLOAD = {
  deckName: "Mandarin Core",
  targetWord: "习惯",
  targetPinyin: "xíguàn",
  targetMeaning: "habit; to be used to",
  cards: [
    {
      hanzi: "我已经习惯早起了。",
      pinyin: "Wǒ yǐjīng xíguàn zǎoqǐ le.",
      english: "I am already used to waking up early.",
      usage_note: "Used as a verb meaning 'to be accustomed to'.",
    },
    {
      hanzi: "每天看书是个好习惯。\tExtra\nLine",
      pinyin: "Měitiān kànshū shì gè hǎo xíguàn.",
      english: "Reading every day is a good <habit>.",
      usage_note: "Used as a noun here.",
    },
  ],
};

test("buildAnkiTxt emits Anki headers and 2 rows per sentence with 3 columns", () => {
  const txt = buildAnkiTxt(SAMPLE_PAYLOAD);
  const lines = txt.trimEnd().split("\n");

  assert.equal(lines[0], "#separator:tab");
  assert.equal(lines[1], "#html:true");
  assert.equal(lines[2], "#deck:Mandarin Core");
  assert.equal(lines[3], "#notetype:Basic");
  assert.equal(lines[4], "#tags column:3");

  const dataRows = lines.slice(5);
  assert.equal(dataRows.length, SAMPLE_PAYLOAD.cards.length * 2);

  for (const row of dataRows) {
    const cols = row.split("\t");
    assert.equal(cols.length, 3, "Each row must have exactly 3 tab-separated columns");
    assert.ok(!cols[0].includes("\n") && !cols[1].includes("\n"));
  }

  // Row 0: ZH -> Everything
  const [zhFront, zhBack, zhTags] = dataRows[0].split("\t");
  assert.match(zhFront, /<span class="target-word">习惯<\/span>/);
  assert.match(zhBack, /Wǒ yǐjīng xíguàn zǎoqǐ le\./);
  assert.match(zhBack, /I am already used to waking up early\./);
  assert.match(zhTags, /\bzh-to-en\b/);

  // Row 1: EN -> Everything (front must NOT leak Hanzi or Pinyin)
  const [enFront, enBack, enTags] = dataRows[1].split("\t");
  assert.match(enFront, /I am already used to waking up early\./);
  assert.ok(!enFront.includes("习惯"), "EN->All front must not contain Hanzi");
  assert.ok(!enFront.includes("xíguàn"), "EN->All front must not contain Pinyin");
  assert.match(enBack, /<span class="target-word">习惯<\/span>/);
  assert.match(enTags, /\ben-to-zh\b/);

  // Row 3: HTML escaping and newline/tab sanitization
  const [en2Front, en2Back] = dataRows[3].split("\t");
  assert.match(en2Front, /&lt;habit&gt;/);
  assert.match(en2Back, /好<span class="target-word">习惯<\/span>。 Extra<br>Line/);
});

test("buildAnkiApkg produces valid Anki SQLite archive with double-sided templates and deterministic IDs", async () => {
  const buf1 = await buildAnkiApkg(SAMPLE_PAYLOAD);
  const buf2 = await buildAnkiApkg({
    ...SAMPLE_PAYLOAD,
    cards: [SAMPLE_PAYLOAD.cards[0]],
  });

  const zip = await JSZip.loadAsync(buf1);
  assert.ok(zip.file("collection.anki2"), "collection.anki2 must exist in .apkg");
  assert.ok(zip.file("media"), "media must exist in .apkg");
  assert.equal(await zip.file("media").async("string"), "{}");

  const dbBytes = await zip.file("collection.anki2").async("uint8array");
  const SQL = await initSqlJs();
  const db = new SQL.Database(dbBytes);

  const colRows = db.exec("SELECT ver, models, decks FROM col")[0].values;
  assert.equal(colRows.length, 1);
  assert.equal(colRows[0][0], 11);

  const models = JSON.parse(colRows[0][1]);
  const model = models[String(MODEL_ID)];
  assert.ok(model, "Expected fixed MODEL_ID in col.models");
  assert.equal(model.name, NOTE_TYPE_NAME);
  assert.equal(model.flds.length, 7);
  assert.equal(model.tmpls.length, 2);
  assert.equal(model.tmpls[0].name, "Chinese → Everything");
  assert.equal(model.tmpls[1].name, "English → Everything");

  const decks = JSON.parse(colRows[0][2]);
  const expectedDeckId = deterministicIntId(SAMPLE_PAYLOAD.deckName);
  assert.ok(decks[String(expectedDeckId)], "Deck ID should match deterministic hash");
  assert.equal(decks[String(expectedDeckId)].name, SAMPLE_PAYLOAD.deckName);

  const notesRows = db.exec("SELECT id, guid, mid, flds, csum, tags FROM notes ORDER BY id")[0].values;
  assert.equal(notesRows.length, SAMPLE_PAYLOAD.cards.length);
  assert.equal(notesRows[0][1], deterministicGuid("习惯", SAMPLE_PAYLOAD.cards[0].hanzi));
  assert.equal(notesRows[0][2], MODEL_ID);

  const firstFields = notesRows[0][3].split("\x1f");
  assert.equal(firstFields.length, 7);
  assert.match(firstFields[0], /<span class="target-word">习惯<\/span>/);
  assert.equal(notesRows[0][4], ankiChecksum(firstFields[0]));

  const cardRows = db.exec("SELECT nid, did, ord FROM cards ORDER BY nid, ord")[0].values;
  assert.equal(cardRows.length, SAMPLE_PAYLOAD.cards.length * 2);
  assert.equal(cardRows[0][1], expectedDeckId);
  assert.equal(cardRows[0][2], 0);
  assert.equal(cardRows[1][2], 1);

  db.close();

  // Verify deckId and guid are deterministic across separate exports
  const zip2 = await JSZip.loadAsync(buf2);
  const db2 = new SQL.Database(await zip2.file("collection.anki2").async("uint8array"));
  const decks2 = JSON.parse(db2.exec("SELECT decks FROM col")[0].values[0][0]);
  const guid2 = db2.exec("SELECT guid FROM notes")[0].values[0][0];
  assert.ok(decks2[String(expectedDeckId)]);
  assert.equal(guid2, notesRows[0][1]);
  db2.close();
});

test("HTTP API endpoints serve frontend, validate input, and export .txt & .apkg", async () => {
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.match(homeHtml, /Chinese → Anki Flashcards/);

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(typeof health.hasApiKey, "boolean");

    // Validation on /api/generate
    const badGenRes = await fetch(`${baseUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ word: "   ", translation: "" }),
    });
    assert.equal(badGenRes.status, 400);

    // Export .txt
    const txtRes = await fetch(`${baseUrl}/api/export/txt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(SAMPLE_PAYLOAD),
    });
    assert.equal(txtRes.status, 200);
    assert.match(txtRes.headers.get("content-type"), /text\/plain/);
    assert.match(txtRes.headers.get("content-disposition"), /\.txt/);
    const txtBody = await txtRes.text();
    assert.match(txtBody, /^#separator:tab/);

    // Export .apkg
    const apkgRes = await fetch(`${baseUrl}/api/export/apkg`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(SAMPLE_PAYLOAD),
    });
    assert.equal(apkgRes.status, 200);
    assert.match(apkgRes.headers.get("content-type"), /application\/octet-stream/);
    assert.match(apkgRes.headers.get("content-disposition"), /\.apkg/);
    const apkgBuf = new Uint8Array(await apkgRes.arrayBuffer());
    const parsedZip = await JSZip.loadAsync(apkgBuf);
    assert.ok(parsedZip.file("collection.anki2"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("POST /api/setup/api-key configures missing key once and persists to ENV_FILE_PATH", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevEnvPath = process.env.ENV_FILE_PATH;
  const tempEnvPath = path.join(os.tmpdir(), `flashcard-creator-test-${Date.now()}.env`);

  delete process.env.GEMINI_API_KEY;
  process.env.ENV_FILE_PATH = tempEnvPath;

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const beforeHealth = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.equal(beforeHealth.hasApiKey, false);

    // Reject empty key
    const emptyRes = await fetch(`${baseUrl}/api/setup/api-key`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey: "   " }),
    });
    assert.equal(emptyRes.status, 400);

    // Save valid key
    const saveRes = await fetch(`${baseUrl}/api/setup/api-key`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey: "test-demo-key-123" }),
    });
    assert.equal(saveRes.status, 200);
    const saveBody = await saveRes.json();
    assert.deepEqual(saveBody, { ok: true, persisted: true });

    const written = await fs.readFile(tempEnvPath, "utf8");
    assert.match(written, /^GEMINI_API_KEY=test-demo-key-123\r?\n?$/m);

    const afterHealth = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.equal(afterHealth.hasApiKey, true);

    // Reject overwrite once configured
    const secondRes = await fetch(`${baseUrl}/api/setup/api-key`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey: "another-key" }),
    });
    assert.equal(secondRes.status, 409);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tempEnvPath, { force: true });
    if (prevKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = prevKey;
    }
    if (prevEnvPath === undefined) {
      delete process.env.ENV_FILE_PATH;
    } else {
      process.env.ENV_FILE_PATH = prevEnvPath;
    }
  }
});

test("parseBatchInput splits comma/newline entries and separates explicit pairs", () => {
  const parsed = parseBatchInput("习惯, 俯卧时间\n tummy time， 不好意思: excuse me\n hello - 你好");
  assert.equal(parsed.length, 5);
  assert.deepEqual(parsed[0], { raw: "习惯" });
  assert.deepEqual(parsed[1], { raw: "俯卧时间" });
  assert.deepEqual(parsed[2], { raw: "tummy time" });
  assert.deepEqual(parsed[3], {
    raw: "不好意思: excuse me",
    word: "不好意思",
    translation: "excuse me",
  });
  assert.deepEqual(parsed[4], {
    raw: "hello - 你好",
    word: "你好",
    translation: "hello",
  });
});

test("Multi-word batch exports (.txt and .apkg) support per-card targetWord metadata", async () => {
  const batchPayload = {
    deckName: "Batch Deck",
    cards: [
      {
        targetWord: "习惯",
        targetPinyin: "xíguàn",
        targetMeaning: "habit",
        hanzi: "每天看书是个好习惯。",
        pinyin: "Měitiān kànshū shì gè hǎo xíguàn.",
        english: "Reading every day is a good habit.",
        usage_note: "Noun usage.",
      },
      {
        targetWord: "俯卧时间",
        targetPinyin: "fǔ wò shí jiān",
        targetMeaning: "tummy time",
        hanzi: "宝宝每天需要俯卧时间。",
        pinyin: "Bǎobao měitiān xūyào fǔ wò shí jiān.",
        english: "Babies need tummy time every day.",
        usage_note: "Infant care term.",
      },
    ],
  };

  // .txt verification
  const txt = buildAnkiTxt(batchPayload);
  const rows = txt.trimEnd().split("\n").slice(5);
  assert.equal(rows.length, 4);
  assert.match(rows[0], /<span class="target-word">习惯<\/span>/);
  assert.equal(rows[0].split("\t")[2], "chinese zh-to-en 习惯");
  assert.match(rows[2], /<span class="target-word">俯卧时间<\/span>/);
  assert.equal(rows[2].split("\t")[2], "chinese zh-to-en 俯卧时间");

  // .apkg verification
  const apkg = await buildAnkiApkg(batchPayload);
  const zip = await JSZip.loadAsync(apkg);
  const SQL = await initSqlJs();
  const db = new SQL.Database(await zip.file("collection.anki2").async("uint8array"));
  const notes = db.exec("SELECT guid, flds FROM notes ORDER BY id")[0].values;
  const cards = db.exec("SELECT ord FROM cards")[0].values;
  db.close();

  assert.equal(notes.length, 2);
  assert.equal(cards.length, 4);
  assert.equal(notes[0][0], deterministicGuid("习惯", batchPayload.cards[0].hanzi));
  assert.equal(notes[1][0], deterministicGuid("俯卧时间", batchPayload.cards[1].hanzi));
  assert.equal(notes[0][1].split("\x1f")[3], "习惯");
  assert.equal(notes[1][1].split("\x1f")[3], "俯卧时间");
});

test("HTTP /api/infer-words validation and batch /api/export endpoints", async () => {
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const emptyInfer = await fetch(`${baseUrl}/api/infer-words`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rawInput: "  ,  \n " }),
    });
    assert.equal(emptyInfer.status, 400);

    const tooMany = Array.from({ length: 21 }, (_, i) => `word${i + 1}`).join(", ");
    const overLimit = await fetch(`${baseUrl}/api/infer-words`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rawInput: tooMany }),
    });
    assert.equal(overLimit.status, 400);

    const batchExportPayload = {
      deckName: "Batch Deck",
      cards: [
        {
          targetWord: "习惯",
          targetPinyin: "xíguàn",
          targetMeaning: "habit",
          hanzi: "我已经习惯早起了。",
          pinyin: "Wǒ yǐjīng xíguàn zǎoqǐ le.",
          english: "I am used to waking up early.",
          usage_note: "",
        },
        {
          targetWord: "俯卧时间",
          targetPinyin: "fǔ wò shí jiān",
          targetMeaning: "tummy time",
          hanzi: "宝宝需要俯卧时间。",
          pinyin: "Bǎobao xūyào fǔ wò shí jiān.",
          english: "Babies need tummy time.",
          usage_note: "",
        },
      ],
    };

    const txtRes = await fetch(`${baseUrl}/api/export/txt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(batchExportPayload),
    });
    assert.equal(txtRes.status, 200);
    assert.match(txtRes.headers.get("content-disposition"), /anki-batch-2-words\.txt/);

    const apkgRes = await fetch(`${baseUrl}/api/export/apkg`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(batchExportPayload),
    });
    assert.equal(apkgRes.status, 200);
    assert.match(apkgRes.headers.get("content-disposition"), /anki-batch-2-words\.apkg/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Advanced export options (extraTags, highlightTarget: false, includeNotes: false) apply to .txt, .apkg, and HTTP endpoints", async () => {
  const advancedPayload = {
    ...SAMPLE_PAYLOAD,
    extraTags: "hsk3, parenting hsk3",
    highlightTarget: false,
    includeNotes: false,
  };

  // .txt verification
  const txt = buildAnkiTxt(advancedPayload);
  const firstRow = txt.trimEnd().split("\n")[5];
  const [zhFront, zhBack, zhTags] = firstRow.split("\t");
  assert.ok(!zhFront.includes('<span class="target-word">'), "Should not highlight when highlightTarget=false");
  assert.ok(!zhBack.includes("Used as a verb"), "Should omit usage_note when includeNotes=false");
  assert.equal(zhTags, "chinese zh-to-en 习惯 hsk3 parenting");

  // .apkg verification
  const apkg = await buildAnkiApkg(advancedPayload);
  const zip = await JSZip.loadAsync(apkg);
  const SQL = await initSqlJs();
  const db = new SQL.Database(await zip.file("collection.anki2").async("uint8array"));
  const noteRow = db.exec("SELECT flds, tags FROM notes ORDER BY id")[0].values[0];
  db.close();

  const fields = noteRow[0].split("\x1f");
  assert.ok(!fields[0].includes('<span class="target-word">'));
  assert.equal(fields[6], "");
  assert.equal(noteRow[1], " chinese 习惯 hsk3 parenting ");

  // HTTP verification
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const txtRes = await fetch(`${baseUrl}/api/export/txt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(advancedPayload),
    });
    assert.equal(txtRes.status, 200);
    const txtBody = await txtRes.text();
    assert.match(txtBody, /chinese zh-to-en 习惯 hsk3 parenting/);
    assert.ok(!txtBody.includes("Used as a verb"));

    const apkgRes = await fetch(`${baseUrl}/api/export/apkg`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(advancedPayload),
    });
    assert.equal(apkgRes.status, 200);
    const apkgZip = await JSZip.loadAsync(new Uint8Array(await apkgRes.arrayBuffer()));
    const db2 = new SQL.Database(await apkgZip.file("collection.anki2").async("uint8array"));
    const httpNote = db2.exec("SELECT flds, tags FROM notes ORDER BY id")[0].values[0];
    db2.close();
    assert.equal(httpNote[0].split("\x1f")[6], "");
    assert.equal(httpNote[1], " chinese 习惯 hsk3 parenting ");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("buildAnkiApkg embeds audio media files and [sound:...] tags without changing sfld/csum", async () => {
  const fakeWavBytes = Buffer.from("RIFF\x24\x00\x00\x00WAVEfmt ", "binary");
  const fakeAudioBase64 = fakeWavBytes.toString("base64");
  const card = {
    ...SAMPLE_PAYLOAD.cards[0],
    audioBase64: fakeAudioBase64,
    audioMimeType: "audio/wav",
  };
  const expectedGuid = deterministicGuid(SAMPLE_PAYLOAD.targetWord, card.hanzi);
  const expectedFilename = `zh-${expectedGuid}.wav`;

  // 1. Default placement: "back" (field 2 = Pinyin)
  const backBuf = await buildAnkiApkg({
    ...SAMPLE_PAYLOAD,
    audioPlacement: "back",
    cards: [card],
  });
  const backZip = await JSZip.loadAsync(backBuf);
  assert.equal(await backZip.file("media").async("string"), JSON.stringify({ 0: expectedFilename }));
  const mediaBytes = await backZip.file("0").async("nodebuffer");
  assert.deepEqual(mediaBytes, fakeWavBytes);

  const SQL = await initSqlJs();
  const dbBack = new SQL.Database(await backZip.file("collection.anki2").async("uint8array"));
  const backRow = dbBack.exec("SELECT flds, sfld, csum FROM notes")[0].values[0];
  dbBack.close();
  const backFields = backRow[0].split("\x1f");
  assert.ok(!backFields[0].includes("[sound:"));
  assert.ok(backFields[2].endsWith(`[sound:${expectedFilename}]`));
  assert.equal(backRow[1], card.hanzi);
  assert.equal(backRow[2], ankiChecksum(backFields[0]));

  // 2. Placement: "chinese" (field 0 = ChineseSentence)
  const zhBuf = await buildAnkiApkg({
    ...SAMPLE_PAYLOAD,
    audioPlacement: "chinese",
    cards: [card],
  });
  const zhZip = await JSZip.loadAsync(zhBuf);
  const dbZh = new SQL.Database(await zhZip.file("collection.anki2").async("uint8array"));
  const zhRow = dbZh.exec("SELECT flds, sfld, csum FROM notes")[0].values[0];
  dbZh.close();
  const zhFields = zhRow[0].split("\x1f");
  assert.ok(zhFields[0].endsWith(`[sound:${expectedFilename}]`));
  assert.ok(!zhFields[2].includes("[sound:"));
  assert.equal(zhRow[1], card.hanzi);
  assert.equal(zhRow[2], ankiChecksum(zhFields[0].replace(` [sound:${expectedFilename}]`, "")));

  // 3. HTTP /api/audio validation + HTTP /api/export/apkg with audio
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const emptyAudio = await fetch(`${baseUrl}/api/audio`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "   " }),
    });
    assert.equal(emptyAudio.status, 400);

    const apkgRes = await fetch(`${baseUrl}/api/export/apkg`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...SAMPLE_PAYLOAD,
        audioPlacement: "back",
        cards: [card],
      }),
    });
    assert.equal(apkgRes.status, 200);
    const httpZip = await JSZip.loadAsync(new Uint8Array(await apkgRes.arrayBuffer()));
    assert.equal(await httpZip.file("media").async("string"), JSON.stringify({ 0: expectedFilename }));
    assert.deepEqual(await httpZip.file("0").async("nodebuffer"), fakeWavBytes);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("buildAnkiApkg embeds MP3 audio media files when audioMimeType is audio/mpeg", async () => {
  const fakeMp3Bytes = Buffer.from("ID3\x03\x00\x00\x00\x00\x00\x00", "binary");
  const card = {
    ...SAMPLE_PAYLOAD.cards[0],
    audioBase64: fakeMp3Bytes.toString("base64"),
    audioMimeType: "audio/mpeg",
  };
  const expectedGuid = deterministicGuid(SAMPLE_PAYLOAD.targetWord, card.hanzi);
  const expectedFilename = `zh-${expectedGuid}.mp3`;

  const apkgBuf = await buildAnkiApkg({
    ...SAMPLE_PAYLOAD,
    audioPlacement: "back",
    cards: [card],
  });
  const zip = await JSZip.loadAsync(apkgBuf);
  assert.equal(await zip.file("media").async("string"), JSON.stringify({ 0: expectedFilename }));
  assert.deepEqual(await zip.file("0").async("nodebuffer"), fakeMp3Bytes);

  const SQL = await initSqlJs();
  const db = new SQL.Database(await zip.file("collection.anki2").async("uint8array"));
  const row = db.exec("SELECT flds FROM notes")[0].values[0];
  db.close();
  assert.ok(row[0].split("\x1f")[2].endsWith(`[sound:${expectedFilename}]`));
});
