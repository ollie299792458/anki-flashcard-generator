const state = {
  mode: "single",
  targetWord: "",
  targetPinyin: "",
  targetMeaning: "",
  deckName: "Chinese Flashcards",
  reviewItems: [],
  cards: [],
};

const els = {
  banner: document.getElementById("api-key-banner"),
  openModalBtn: document.getElementById("open-modal-btn"),
  dismissBanner: document.getElementById("dismiss-banner"),
  modal: document.getElementById("api-key-modal"),
  modalForm: document.getElementById("api-key-form"),
  modalInput: document.getElementById("modal-api-key-input"),
  toggleKeyVisibility: document.getElementById("toggle-key-visibility"),
  modalError: document.getElementById("modal-error"),
  skipModalBtn: document.getElementById("skip-modal-btn"),
  saveApiKeyBtn: document.getElementById("save-api-key-btn"),
  modeSingleBtn: document.getElementById("mode-single-btn"),
  modeBatchBtn: document.getElementById("mode-batch-btn"),
  modeHint: document.getElementById("mode-hint"),
  singleInputs: document.getElementById("single-inputs"),
  batchInputs: document.getElementById("batch-inputs"),
  batchInput: document.getElementById("batch-input"),
  form: document.getElementById("generate-form"),
  wordInput: document.getElementById("word-input"),
  translationInput: document.getElementById("translation-input"),
  countSelect: document.getElementById("count-select"),
  difficultySelect: document.getElementById("difficulty-select"),
  deckInput: document.getElementById("deck-input"),
  scriptSelect: document.getElementById("script-select"),
  modelSelect: document.getElementById("model-select"),
  extraTagsInput: document.getElementById("extra-tags-input"),
  audioProviderSelect: document.getElementById("audio-provider-select"),
  voiceSelect: document.getElementById("voice-select"),
  audioPlacementSelect: document.getElementById("audio-placement-select"),
  ttsModelField: document.getElementById("tts-model-field"),
  ttsModelSelect: document.getElementById("tts-model-select"),
  customInstructionsInput: document.getElementById("custom-instructions-input"),
  includeAudioCheckbox: document.getElementById("include-audio-checkbox"),
  highlightTargetCheckbox: document.getElementById("highlight-target-checkbox"),
  includeNotesCheckbox: document.getElementById("include-notes-checkbox"),
  advancedSummaryPill: document.getElementById("advanced-summary-pill"),
  generateBtn: document.getElementById("generate-btn"),
  spinner: document.querySelector("#generate-btn .btn-spinner"),
  btnLabel: document.querySelector("#generate-btn .btn-label"),
  errorBox: document.getElementById("error-box"),
  reviewSection: document.getElementById("review-section"),
  reviewBadge: document.getElementById("review-badge"),
  reviewList: document.getElementById("review-list"),
  addReviewRowBtn: document.getElementById("add-review-row-btn"),
  clearReviewBtn: document.getElementById("clear-review-btn"),
  generateFromReviewBtn: document.getElementById("generate-from-review-btn"),
  reviewSpinner: document.querySelector("#generate-from-review-btn .btn-spinner"),
  reviewBtnLabel: document.querySelector("#generate-from-review-btn .btn-label"),
  resultsSection: document.getElementById("results-section"),
  summaryWord: document.getElementById("summary-word"),
  summaryBadge: document.getElementById("summary-badge"),
  targetEditRow: document.getElementById("target-edit-row"),
  targetPinyinInput: document.getElementById("target-pinyin-input"),
  targetMeaningInput: document.getElementById("target-meaning-input"),
  generateAllAudioBtn: document.getElementById("generate-all-audio-btn"),
  downloadApkgBtn: document.getElementById("download-apkg-btn"),
  downloadTxtBtn: document.getElementById("download-txt-btn"),
  cardsList: document.getElementById("cards-list"),
};

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function highlightTarget(sentence, targetWord) {
  const escapedSentence = escapeHtml(sentence);
  const trimmed = String(targetWord ?? "").trim();
  if (!trimmed) return escapedSentence;
  const escapedTarget = escapeHtml(trimmed);
  if (!escapedTarget || !escapedSentence.includes(escapedTarget)) {
    return escapedSentence;
  }
  return escapedSentence
    .split(escapedTarget)
    .join(`<span class="target-word">${escapedTarget}</span>`);
}

function showError(message) {
  els.errorBox.textContent = message;
  els.errorBox.classList.remove("hidden");
}

function clearError() {
  els.errorBox.textContent = "";
  els.errorBox.classList.add("hidden");
}

function setFormBusy(loading, busyLabel) {
  els.generateBtn.disabled = loading;
  els.spinner.classList.toggle("hidden", !loading);
  if (loading) {
    els.btnLabel.textContent = busyLabel || "Generating...";
  } else {
    els.btnLabel.textContent =
      state.mode === "batch" ? "Infer & Review Words" : "Generate Flashcards";
  }
}

function setReviewBusy(loading, busyLabel) {
  els.generateFromReviewBtn.disabled = loading;
  els.addReviewRowBtn.disabled = loading;
  els.clearReviewBtn.disabled = loading;
  els.reviewSpinner.classList.toggle("hidden", !loading);
  els.reviewBtnLabel.textContent = loading
    ? busyLabel || "Generating..."
    : "Generate Flashcards";
}

function setMode(nextMode) {
  state.mode = nextMode;
  clearError();
  const isBatch = nextMode === "batch";
  els.modeSingleBtn.classList.toggle("active", !isBatch);
  els.modeSingleBtn.setAttribute("aria-selected", String(!isBatch));
  els.modeBatchBtn.classList.toggle("active", isBatch);
  els.modeBatchBtn.setAttribute("aria-selected", String(isBatch));
  els.singleInputs.classList.toggle("hidden", isBatch);
  els.batchInputs.classList.toggle("hidden", !isBatch);
  els.modeHint.textContent = isBatch
    ? "Paste comma- or newline-separated words; missing sides are auto-inferred."
    : "Leave either field blank to auto-infer & review before generating.";
  setFormBusy(false);
}

function getUniqueCardWords(cards) {
  return [...new Set(cards.map((c) => c.targetWord).filter(Boolean))];
}

function getSelectedCards() {
  return state.cards.filter((c) => c.included);
}

function getSelectedReviewItems() {
  return state.reviewItems.filter(
    (item) => item.included && item.word.trim() && item.translation.trim()
  );
}

function updateReviewBadge() {
  const selected = getSelectedReviewItems().length;
  const perWord = Number.parseInt(els.countSelect.value, 10) || 4;
  const totalSentences = selected * perWord;
  els.reviewBadge.textContent = `${selected} word${selected === 1 ? "" : "s"} × ${perWord} = ${
    totalSentences * 2
  } cards`;
  els.generateFromReviewBtn.disabled = selected === 0;
}

function formatInferBadge(inferredSide) {
  if (inferredSide === "english") {
    return { cls: "infer-badge-english", label: "Inferred EN" };
  }
  if (inferredSide === "chinese") {
    return { cls: "infer-badge-chinese", label: "Inferred ZH" };
  }
  return { cls: "infer-badge-none", label: "Provided" };
}

function renderReviewList() {
  els.reviewList.innerHTML = "";
  if (state.reviewItems.length === 0) {
    els.reviewSection.classList.add("hidden");
    return;
  }

  els.reviewSection.classList.remove("hidden");
  updateReviewBadge();

  state.reviewItems.forEach((item, idx) => {
    const row = document.createElement("div");
    row.className = `review-row${item.included ? "" : " excluded"}`;
    const badge = formatInferBadge(item.inferred_side);

    row.innerHTML = `
      <input type="checkbox" data-action="toggle-review" ${
        item.included ? "checked" : ""
      } aria-label="Include word ${idx + 1}" />
      <input type="text" data-field="word" value="${escapeHtml(
        item.word
      )}" placeholder="Chinese word" aria-label="Chinese word" />
      <input type="text" data-field="pinyin" value="${escapeHtml(
        item.pinyin
      )}" placeholder="Pinyin" aria-label="Pinyin" />
      <input type="text" data-field="translation" value="${escapeHtml(
        item.translation
      )}" placeholder="English meaning" aria-label="English translation" />
      <span class="infer-badge ${badge.cls}">${badge.label}</span>
      <button type="button" class="icon-btn" data-action="remove-review" aria-label="Remove word">✕</button>
    `;

    row.addEventListener("change", (event) => {
      if (event.target.dataset.action === "toggle-review") {
        item.included = event.target.checked;
        renderReviewList();
      }
    });

    row.addEventListener("input", (event) => {
      const field = event.target.dataset.field;
      if (!field) return;
      item[field] = event.target.value;
      updateReviewBadge();
    });

    row.addEventListener("click", (event) => {
      if (event.target.dataset.action === "remove-review") {
        state.reviewItems.splice(idx, 1);
        renderReviewList();
      }
    });

    els.reviewList.appendChild(row);
  });
}

let activeAudio = null;
let playingCardRef = null;
let audioBatchRunning = false;

function hasValidAudio(card) {
  return Boolean(card.audioBase64 && card.audioForText === card.hanzi.trim());
}

function stopActiveAudio() {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }
  playingCardRef = null;
}

function playCardAudio(card) {
  if (!hasValidAudio(card)) return;
  if (playingCardRef === card && activeAudio) {
    stopActiveAudio();
    renderCards();
    return;
  }
  stopActiveAudio();
  const mime = card.audioMimeType || "audio/wav";
  const audio = new Audio(`data:${mime};base64,${card.audioBase64}`);
  activeAudio = audio;
  playingCardRef = card;
  audio.addEventListener("ended", () => {
    if (playingCardRef === card) {
      playingCardRef = null;
      activeAudio = null;
      renderCards();
    }
  });
  audio.addEventListener("error", () => {
    if (playingCardRef === card) {
      playingCardRef = null;
      activeAudio = null;
      renderCards();
    }
    showError("Unable to play audio in this browser.");
  });
  renderCards();
  audio.play().catch(() => {
    if (playingCardRef === card) {
      playingCardRef = null;
      activeAudio = null;
      renderCards();
    }
  });
}

function updateSummaryBadge() {
  const selected = getSelectedCards();
  const selectedCount = selected.length;
  const uniqueWords = getUniqueCardWords(selected);
  const wordPrefix =
    uniqueWords.length > 1 ? `${uniqueWords.length} words · ` : "";
  els.summaryBadge.textContent = `${wordPrefix}${selectedCount} sentence${
    selectedCount === 1 ? "" : "s"
  } → ${selectedCount * 2} double-sided cards`;
  const noneSelected = selectedCount === 0;
  const withAudioCount = selected.filter(hasValidAudio).length;
  els.downloadApkgBtn.disabled = noneSelected;
  els.downloadTxtBtn.disabled = noneSelected;
  if (!audioBatchRunning) {
    els.generateAllAudioBtn.disabled = noneSelected;
    els.generateAllAudioBtn.textContent =
      withAudioCount === selectedCount && selectedCount > 0
        ? "Regenerate Audio"
        : "Generate Audio";
  }
  els.downloadApkgBtn.textContent =
    withAudioCount > 0 ? "Download .apkg (with audio)" : "Download .apkg";
}

function renderVocabHtml(card) {
  const word = card.targetWord || state.targetWord;
  const pinyin = card.targetPinyin ?? state.targetPinyin;
  const meaning = card.targetMeaning ?? state.targetMeaning;
  const wordHtml = `<span class="target-word">${escapeHtml(word)}</span>`;
  const pinyinHtml = pinyin ? ` <span>(${escapeHtml(pinyin)})</span>` : "";
  const meaningHtml = meaning ? ` &mdash; ${escapeHtml(meaning)}` : "";
  return `<div class="vocab-pill">${wordHtml}${pinyinHtml}${meaningHtml}</div>`;
}

function renderCardFaceHtml(card) {
  const { highlightTarget: shouldHighlight, includeNotes } = getAdvancedSettings();
  const word = card.targetWord || state.targetWord;
  const highlightedHanzi = shouldHighlight
    ? highlightTarget(card.hanzi, word)
    : escapeHtml(card.hanzi);
  const escapedPinyin = escapeHtml(card.pinyin);
  const escapedEnglish = escapeHtml(card.english);
  const noteHtml =
    includeNotes && card.usage_note
      ? `<div class="usage-note">${escapeHtml(card.usage_note)}</div>`
      : "";

  if (card.previewSide === "zh") {
    const front = `
      <div class="face-label">Front · Chinese → Everything</div>
      <div class="zh-text">${highlightedHanzi}</div>
    `;
    if (!card.flipped) return front;
    return `
      ${front}
      <hr class="answer-divider" />
      <div class="face-label">Back</div>
      <div class="pinyin-text">${escapedPinyin}</div>
      <div class="en-text" style="margin-top:6px;">${escapedEnglish}</div>
      ${renderVocabHtml(card)}
      ${noteHtml}
    `;
  }

  const front = `
    <div class="face-label">Front · English → Everything</div>
    <div class="en-text">${escapedEnglish}</div>
  `;
  if (!card.flipped) return front;
  return `
    ${front}
    <hr class="answer-divider" />
    <div class="face-label">Back</div>
    <div class="zh-text">${highlightedHanzi}</div>
    <div class="pinyin-text">${escapedPinyin}</div>
    ${renderVocabHtml(card)}
    ${noteHtml}
  `;
}

function renderCards() {
  els.cardsList.innerHTML = "";
  updateSummaryBadge();
  const isBatchResults = getUniqueCardWords(state.cards).length > 1;

  state.cards.forEach((card, idx) => {
    const wrapper = document.createElement("article");
    wrapper.className = `flashcard-item${card.included ? "" : " excluded"}`;
    const wordPill = isBatchResults
      ? `<span class="card-word-pill">${escapeHtml(card.targetWord)}</span>`
      : "";
    const isPlaying = playingCardRef === card;
    let audioBtnHtml;
    if (card.audioLoading) {
      audioBtnHtml = `<button type="button" class="btn btn-secondary btn-sm audio-btn" disabled>Audio...</button>`;
    } else if (hasValidAudio(card)) {
      audioBtnHtml = `<button type="button" class="btn btn-secondary btn-sm audio-btn${
        isPlaying ? " playing" : ""
      }" data-action="play-audio">${isPlaying ? "■ Stop" : "🔊 Play"}</button>`;
    } else {
      audioBtnHtml = `<button type="button" class="btn btn-secondary btn-sm audio-btn" data-action="gen-audio">🔊 Add Audio</button>`;
    }

    wrapper.innerHTML = `
      <div class="card-toolbar">
        <label class="include-toggle">
          <input type="checkbox" data-action="toggle-include" ${card.included ? "checked" : ""} />
          <span>Sentence ${idx + 1}</span>
          ${wordPill}
        </label>
        <div class="card-controls">
          ${audioBtnHtml}
          <div class="segmented" role="group" aria-label="Preview card direction">
            <button type="button" data-action="side-zh" class="${
              card.previewSide === "zh" ? "active" : ""
            }">ZH → All</button>
            <button type="button" data-action="side-en" class="${
              card.previewSide === "en" ? "active" : ""
            }">EN → All</button>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-action="flip">
            ${card.flipped ? "Show Front Only" : "Flip Card"}
          </button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="toggle-edit">
            ${card.editing ? "Done" : "Edit"}
          </button>
        </div>
      </div>

      <div class="card-face">
        ${renderCardFaceHtml(card)}
      </div>

      ${
        card.editing
          ? `
        <div class="card-editor">
          <label class="field field-wide">
            <span>Chinese Sentence</span>
            <input type="text" data-field="hanzi" value="${escapeHtml(card.hanzi)}" />
          </label>
          <label class="field">
            <span>Pinyin</span>
            <input type="text" data-field="pinyin" value="${escapeHtml(card.pinyin)}" />
          </label>
          <label class="field">
            <span>English Translation</span>
            <input type="text" data-field="english" value="${escapeHtml(card.english)}" />
          </label>
          <label class="field field-wide">
            <span>Usage Note</span>
            <input type="text" data-field="usage_note" value="${escapeHtml(card.usage_note)}" />
          </label>
        </div>
      `
          : ""
      }
    `;

    wrapper.addEventListener("click", (event) => {
      const target = event.target.closest("[data-action]");
      if (!target) return;
      const action = target.dataset.action;
      if (action === "side-zh") {
        card.previewSide = "zh";
        renderCards();
      } else if (action === "side-en") {
        card.previewSide = "en";
        renderCards();
      } else if (action === "flip") {
        card.flipped = !card.flipped;
        renderCards();
      } else if (action === "toggle-edit") {
        card.editing = !card.editing;
        renderCards();
      } else if (action === "play-audio") {
        playCardAudio(card);
      } else if (action === "gen-audio") {
        synthesizeSingleCardAudio(card, { autoPlay: true });
      }
    });

    wrapper.addEventListener("change", (event) => {
      if (event.target.dataset.action === "toggle-include") {
        card.included = event.target.checked;
        renderCards();
      }
    });

    wrapper.addEventListener("input", (event) => {
      const field = event.target.dataset.field;
      if (!field) return;
      card[field] = event.target.value;
      if (field === "hanzi") {
        updateSummaryBadge();
      }
      const faceEl = wrapper.querySelector(".card-face");
      if (faceEl) {
        faceEl.innerHTML = renderCardFaceHtml(card);
      }
    });

    els.cardsList.appendChild(wrapper);
  });
}

function renderResults() {
  const uniqueWords = getUniqueCardWords(state.cards);
  const isSingleWord = uniqueWords.length <= 1;

  els.summaryWord.textContent = isSingleWord
    ? state.targetWord || uniqueWords[0] || ""
    : `Batch (${uniqueWords.length} words)`;
  els.targetEditRow.classList.toggle("hidden", !isSingleWord);

  if (isSingleWord) {
    els.targetPinyinInput.value = state.targetPinyin;
    els.targetMeaningInput.value = state.targetMeaning;
  }

  els.resultsSection.classList.remove("hidden");
  renderCards();
}

const VOICE_OPTIONS = {
  edge: [
    { value: "zh-CN-XiaoxiaoNeural", label: "Xiaoxiao (Mainland · Warm Female)", short: "Xiaoxiao" },
    { value: "zh-CN-YunxiNeural", label: "Yunxi (Mainland · Clear Male)", short: "Yunxi" },
    { value: "zh-CN-XiaoyiNeural", label: "Xiaoyi (Mainland · Lively Female)", short: "Xiaoyi" },
    { value: "zh-CN-YunjianNeural", label: "Yunjian (Mainland · Steady Male)", short: "Yunjian" },
    { value: "zh-TW-HsiaoChenNeural", label: "HsiaoChen (Taiwan · Female)", short: "HsiaoChen" },
    { value: "zh-TW-YunJheNeural", label: "YunJhe (Taiwan · Male)", short: "YunJhe" },
  ],
  gemini: [
    { value: "Kore", label: "Kore (Firm)", short: "Kore" },
    { value: "Zephyr", label: "Zephyr (Bright)", short: "Zephyr" },
    { value: "Puck", label: "Puck (Upbeat)", short: "Puck" },
    { value: "Charon", label: "Charon (Informative)", short: "Charon" },
    { value: "Aoede", label: "Aoede (Breezy)", short: "Aoede" },
    { value: "Iapetus", label: "Iapetus (Clear)", short: "Iapetus" },
    { value: "Sulafat", label: "Sulafat (Warm)", short: "Sulafat" },
    { value: "Achird", label: "Achird (Friendly)", short: "Achird" },
  ],
};

function syncAudioProviderControls() {
  const provider = els.audioProviderSelect.value === "gemini" ? "gemini" : "edge";
  const voices = VOICE_OPTIONS[provider];
  const current = els.voiceSelect.value;
  els.voiceSelect.innerHTML = voices
    .map((v) => `<option value="${v.value}">${escapeHtml(v.label)}</option>`)
    .join("");
  if (voices.some((v) => v.value === current)) {
    els.voiceSelect.value = current;
  } else {
    els.voiceSelect.value = voices[0].value;
  }
  els.ttsModelField.classList.toggle("hidden", provider !== "gemini");
  updateAdvancedSummaryPill();
}

function getAdvancedSettings() {
  const audioProvider = els.audioProviderSelect.value === "gemini" ? "gemini" : "edge";
  return {
    deckName: els.deckInput.value.trim() || "Chinese Flashcards",
    script: els.scriptSelect.value || "auto",
    model: els.modelSelect.value || "",
    extraTags: els.extraTagsInput.value.trim(),
    audioProvider,
    voice: els.voiceSelect.value || VOICE_OPTIONS[audioProvider][0].value,
    audioPlacement: els.audioPlacementSelect.value || "back",
    ttsModel: els.ttsModelSelect.value || "",
    customInstructions: els.customInstructionsInput.value.trim(),
    includeAudio: els.includeAudioCheckbox.checked,
    highlightTarget: els.highlightTargetCheckbox.checked,
    includeNotes: els.includeNotesCheckbox.checked,
  };
}

function updateAdvancedSummaryPill() {
  const { deckName, script, includeAudio, audioProvider, voice } = getAdvancedSettings();
  const parts = [`Deck: ${deckName}`];
  if (script === "simplified") parts.push("Simplified");
  if (script === "traditional") parts.push("Traditional");
  const voiceEntry = VOICE_OPTIONS[audioProvider].find((v) => v.value === voice);
  const shortVoice = voiceEntry ? voiceEntry.short : voice;
  parts.push(includeAudio ? `Audio: ${shortVoice}` : "Audio: Off");
  els.advancedSummaryPill.textContent = parts.join(" · ");
}

function showModalError(message) {
  els.modalError.textContent = message;
  els.modalError.classList.remove("hidden");
}

function clearModalError() {
  els.modalError.textContent = "";
  els.modalError.classList.add("hidden");
}

function openApiKeyModal() {
  clearModalError();
  els.modal.classList.remove("hidden");
  els.modalInput.focus();
}

function closeApiKeyModal({ showBanner = false } = {}) {
  els.modal.classList.add("hidden");
  if (showBanner) {
    els.banner.classList.remove("hidden");
  }
}

async function checkHealth() {
  try {
    const res = await fetch("/api/health");
    if (!res.ok) return;
    const data = await res.json();
    if (!data.hasApiKey) {
      openApiKeyModal();
    }
  } catch {
    // Ignore transient health check failure
  }
}

async function fetchWithTimeout(url, body, timeoutMs = 45_000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status}).`);
    }
    return data;
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)} seconds. Please try again.`);
    }
    if (err instanceof TypeError) {
      throw new Error("Could not reach the local server. Please check that it is running and try again.");
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

function mapGeneratedCards(data, fallbackWord, fallbackMeaning) {
  const targetWord = data.target_word || fallbackWord;
  const targetPinyin = data.target_pinyin || "";
  const targetMeaning = data.target_meaning || fallbackMeaning;
  return {
    targetWord,
    targetPinyin,
    targetMeaning,
    cards: (data.cards || []).map((c) => ({
      targetWord,
      targetPinyin,
      targetMeaning,
      hanzi: c.hanzi || "",
      pinyin: c.pinyin || "",
      english: c.english || "",
      usage_note: c.usage_note || "",
      audioBase64: "",
      audioMimeType: "",
      audioForText: "",
      audioLoading: false,
      included: true,
      previewSide: "zh",
      flipped: false,
      editing: false,
    })),
  };
}

async function synthesizeSingleCardAudio(card, { autoPlay = false, voiceOverride } = {}) {
  const text = card.hanzi.trim();
  if (!text) return false;
  const { audioProvider, voice, ttsModel } = getAdvancedSettings();
  const chosenVoice = voiceOverride || voice;

  card.audioLoading = true;
  renderCards();

  try {
    const data = await fetchWithTimeout(
      "/api/audio",
      { text, provider: audioProvider, voice: chosenVoice, model: ttsModel },
      30_000
    );
    card.audioBase64 = data.audioBase64 || "";
    card.audioMimeType = data.mimeType || "audio/mpeg";
    card.audioForText = text;
    card.audioLoading = false;
    renderCards();
    if (autoPlay && card.audioBase64) {
      playCardAudio(card);
    }
    return true;
  } catch (err) {
    card.audioLoading = false;
    renderCards();
    showError(err.message);
    return false;
  }
}

async function generateAudioForCards(cards, { force = false } = {}) {
  const targets = cards.filter(
    (c) => c.included && c.hanzi.trim() && (force || !hasValidAudio(c))
  );
  if (targets.length === 0) return;

  const { voice } = getAdvancedSettings();
  audioBatchRunning = true;
  els.generateAllAudioBtn.disabled = true;

  try {
    for (let i = 0; i < targets.length; i++) {
      const card = targets[i];
      if (!state.cards.includes(card)) break;
      els.generateAllAudioBtn.textContent = `Audio ${i + 1} / ${targets.length}...`;
      const ok = await synthesizeSingleCardAudio(card, { voiceOverride: voice });
      if (!ok) break;
    }
  } finally {
    audioBatchRunning = false;
    updateSummaryBadge();
  }
}

async function generateFromReviewList() {
  clearError();
  const selected = getSelectedReviewItems();
  if (selected.length === 0) {
    showError("Keep at least one complete Chinese + English word pair to generate cards.");
    return;
  }

  const count = Number.parseInt(els.countSelect.value, 10) || 4;
  const difficulty = els.difficultySelect.value;
  const { deckName, script, model, customInstructions } = getAdvancedSettings();

  setReviewBusy(true, `Generating 1 / ${selected.length}...`);
  const results = [];

  try {
    for (let idx = 0; idx < selected.length; idx++) {
      const item = selected[idx];
      setReviewBusy(
        true,
        `Generating ${idx + 1} / ${selected.length}: ${item.word}...`
      );
      const data = await fetchWithTimeout("/api/generate", {
        word: item.word.trim(),
        translation: item.translation.trim(),
        count,
        difficulty,
        script,
        customInstructions,
        model,
      });
      const mapped = mapGeneratedCards(data, item.word.trim(), item.translation.trim());
      if (item.pinyin.trim()) {
        mapped.targetPinyin = item.pinyin.trim();
        mapped.cards.forEach((c) => {
          c.targetPinyin = mapped.targetPinyin;
        });
      }
      results.push(mapped);
    }

    const allCards = results.flatMap((r) => r.cards);
    const first = results[0];
    stopActiveAudio();
    state.targetWord = first?.targetWord || "";
    state.targetPinyin = first?.targetPinyin || "";
    state.targetMeaning = first?.targetMeaning || "";
    state.deckName = deckName;
    state.cards = allCards;

    renderResults();
    els.resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
    if (getAdvancedSettings().includeAudio) {
      generateAudioForCards(state.cards);
    }
  } catch (err) {
    showError(err.message);
  } finally {
    setReviewBusy(false);
    updateReviewBadge();
  }
}

async function exportFile(format) {
  clearError();
  const selected = getSelectedCards().map((c) => ({
    targetWord: c.targetWord || state.targetWord,
    targetPinyin: c.targetPinyin ?? state.targetPinyin,
    targetMeaning: c.targetMeaning ?? state.targetMeaning,
    hanzi: c.hanzi,
    pinyin: c.pinyin,
    english: c.english,
    usage_note: c.usage_note,
    audioBase64: hasValidAudio(c) ? c.audioBase64 : "",
    audioMimeType: hasValidAudio(c) ? c.audioMimeType : "",
  }));

  if (selected.length === 0) {
    showError("Select at least one sentence to export.");
    return;
  }

  const {
    deckName,
    extraTags,
    audioPlacement,
    highlightTarget: shouldHighlight,
    includeNotes,
  } = getAdvancedSettings();
  state.deckName = deckName;

  const btn = format === "apkg" ? els.downloadApkgBtn : els.downloadTxtBtn;
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Preparing...";

  try {
    const res = await fetch(`/api/export/${format}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deckName,
        targetWord: state.targetWord,
        targetPinyin: state.targetPinyin,
        targetMeaning: state.targetMeaning,
        extraTags,
        audioPlacement,
        highlightTarget: shouldHighlight,
        includeNotes,
        cards: selected,
      }),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Failed to export .${format} file.`);
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const uniqueWords = getUniqueCardWords(selected);
    const filename =
      uniqueWords.length > 1
        ? `anki-batch-${uniqueWords.length}-words.${format}`
        : `anki-${
            (uniqueWords[0] || state.targetWord).replace(/[^\p{L}\p{N}_-]+/gu, "-") ||
            "flashcards"
          }.${format}`;
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    showError(err.message);
  } finally {
    btn.textContent = originalText;
    updateSummaryBadge();
  }
}

els.modeSingleBtn.addEventListener("click", () => setMode("single"));
els.modeBatchBtn.addEventListener("click", () => setMode("batch"));
els.deckInput.addEventListener("input", updateAdvancedSummaryPill);
els.scriptSelect.addEventListener("change", updateAdvancedSummaryPill);
els.audioProviderSelect.addEventListener("change", syncAudioProviderControls);
els.voiceSelect.addEventListener("change", updateAdvancedSummaryPill);
els.includeAudioCheckbox.addEventListener("change", updateAdvancedSummaryPill);
els.generateAllAudioBtn.addEventListener("click", () => {
  const allHaveAudio = getSelectedCards().every(hasValidAudio);
  generateAudioForCards(state.cards, { force: allHaveAudio });
});
els.highlightTargetCheckbox.addEventListener("change", () => {
  if (state.cards.length > 0) renderCards();
});
els.includeNotesCheckbox.addEventListener("change", () => {
  if (state.cards.length > 0) renderCards();
});

els.countSelect.addEventListener("change", () => {
  if (state.reviewItems.length > 0) {
    updateReviewBadge();
  }
});

els.addReviewRowBtn.addEventListener("click", () => {
  state.reviewItems.push({
    word: "",
    pinyin: "",
    translation: "",
    inferred_side: "none",
    included: true,
  });
  renderReviewList();
});

els.clearReviewBtn.addEventListener("click", () => {
  state.reviewItems = [];
  renderReviewList();
});

els.generateFromReviewBtn.addEventListener("click", generateFromReviewList);

els.dismissBanner.addEventListener("click", () => {
  els.banner.classList.add("hidden");
});

els.openModalBtn.addEventListener("click", () => {
  openApiKeyModal();
});

els.skipModalBtn.addEventListener("click", () => {
  closeApiKeyModal({ showBanner: true });
});

els.toggleKeyVisibility.addEventListener("click", () => {
  const isPassword = els.modalInput.type === "password";
  els.modalInput.type = isPassword ? "text" : "password";
  els.toggleKeyVisibility.textContent = isPassword ? "Hide" : "Show";
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !els.modal.classList.contains("hidden")) {
    closeApiKeyModal({ showBanner: true });
  }
});

els.modalForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearModalError();

  const apiKey = els.modalInput.value.trim();
  if (!apiKey) {
    showModalError("Please paste your Gemini API key.");
    return;
  }

  els.saveApiKeyBtn.disabled = true;
  els.saveApiKeyBtn.textContent = "Saving...";

  try {
    const res = await fetch("/api/setup/api-key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Failed to save API key.");
    }

    els.modalInput.value = "";
    els.banner.classList.add("hidden");
    closeApiKeyModal({ showBanner: false });
    els.wordInput.focus();
  } catch (err) {
    showModalError(err.message);
  } finally {
    els.saveApiKeyBtn.disabled = false;
    els.saveApiKeyBtn.textContent = "Save & Start";
  }
});

els.targetPinyinInput.addEventListener("input", (e) => {
  state.targetPinyin = e.target.value;
  state.cards.forEach((c) => {
    c.targetPinyin = state.targetPinyin;
  });
  renderCards();
});

els.targetMeaningInput.addEventListener("input", (e) => {
  state.targetMeaning = e.target.value;
  state.cards.forEach((c) => {
    c.targetMeaning = state.targetMeaning;
  });
  renderCards();
});

els.form.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearError();

  const count = Number.parseInt(els.countSelect.value, 10) || 4;
  const difficulty = els.difficultySelect.value;
  const { deckName, script, model, customInstructions } = getAdvancedSettings();

  if (state.mode === "batch") {
    const rawInput = els.batchInput.value.trim();
    if (!rawInput) {
      showError("Please enter one or more comma-separated words.");
      return;
    }

    setFormBusy(true, "Inferring words...");
    try {
      const data = await fetchWithTimeout("/api/infer-words", {
        rawInput,
        script,
        model,
      });
      state.reviewItems = (data.pairs || []).map((pair) => ({
        word: pair.word || "",
        pinyin: pair.pinyin || "",
        translation: pair.translation || "",
        inferred_side: pair.inferred_side || "none",
        included: true,
      }));
      renderReviewList();
      els.reviewSection.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      showError(err.message);
    } finally {
      setFormBusy(false);
    }
    return;
  }

  const word = els.wordInput.value.trim();
  const translation = els.translationInput.value.trim();

  if (!word && !translation) {
    showError("Enter a Chinese word, an English translation, or both.");
    return;
  }

  // Only one side provided -> auto-infer the missing side and open Review List
  if (!word || !translation) {
    setFormBusy(true, "Inferring translation...");
    try {
      const data = await fetchWithTimeout("/api/infer-words", {
        items: [{ word, translation }],
        script,
        model,
      });
      state.reviewItems = (data.pairs || []).map((pair) => ({
        word: pair.word || "",
        pinyin: pair.pinyin || "",
        translation: pair.translation || "",
        inferred_side: pair.inferred_side || "none",
        included: true,
      }));
      renderReviewList();
      els.reviewSection.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      showError(err.message);
    } finally {
      setFormBusy(false);
    }
    return;
  }

  // Both sides provided -> generate directly
  setFormBusy(true, "Generating...");
  try {
    const data = await fetchWithTimeout("/api/generate", {
      word,
      translation,
      count,
      difficulty,
      script,
      customInstructions,
      model,
    });
    const mapped = mapGeneratedCards(data, word, translation);
    stopActiveAudio();
    state.targetWord = mapped.targetWord;
    state.targetPinyin = mapped.targetPinyin;
    state.targetMeaning = mapped.targetMeaning;
    state.deckName = deckName;
    state.cards = mapped.cards;
    state.reviewItems = [];
    renderReviewList();
    renderResults();
    if (getAdvancedSettings().includeAudio) {
      generateAudioForCards(state.cards);
    }
  } catch (err) {
    showError(err.message);
  } finally {
    setFormBusy(false);
  }
});

els.downloadApkgBtn.addEventListener("click", () => exportFile("apkg"));
els.downloadTxtBtn.addEventListener("click", () => exportFile("txt"));

setMode("single");
syncAudioProviderControls();
checkHealth();
