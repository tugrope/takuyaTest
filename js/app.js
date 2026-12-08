(() => {
  'use strict';

  // PDF.js のワーカーパス設定
  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  // アプリケーション全体の状態管理
  const state = {
    subjects: [],
    currentSubject: null,
    examData: null,
    pageIndex: 0,
    questionIndex: 0,
    mode: 'question', // 'question' | 'answer'
    pdfDoc: null,
    renderedPageNumber: null,
    currentRenderTask: null,
    renderToken: 0,
    speechRate: 1.0,
    lastSpokenText: '',
    isSpeaking: false,
    isPaused: false,
    speechSessionId: 0,
    speechDelayTimer: null,
    pendingSpeakAfterPause: null,
    voices: [],
    voiceEnabled: false,
    recognition: null
  };

  // DOM要素参照
  const dom = {
    liveAnnouncer: document.getElementById('live-announcer'),
    speechRateSelect: document.getElementById('speech-rate'),
    btnVoiceToggle: document.getElementById('btn-voice-toggle'),
    voiceStatusText: document.getElementById('voice-status-text'),
    lastRecognizedText: document.getElementById('last-recognized-text'),

    viewSubjects: document.getElementById('view-subjects'),
    subjectsMessage: document.getElementById('subjects-message'),
    subjectList: document.getElementById('subject-list'),

    viewExam: document.getElementById('view-exam'),
    btnBackSubjects: document.getElementById('btn-back-subjects'),
    examSubjectTitle: document.getElementById('exam-subject-title'),
    examPageBadge: document.getElementById('exam-page-badge'),
    examQuestionBadge: document.getElementById('exam-question-badge'),
    examModeBadge: document.getElementById('exam-mode-badge'),

    btnModeQuestion: document.getElementById('btn-mode-question'),
    btnModeAnswer: document.getElementById('btn-mode-answer'),
    sectionInstructionText: document.getElementById('section-instruction-text'),
    panelQuestion: document.getElementById('panel-question'),
    questionNumberDisplay: document.getElementById('question-number-display'),
    questionTextDisplay: document.getElementById('question-text-display'),
    panelAnswer: document.getElementById('panel-answer'),
    answerAreaDisplay: document.getElementById('answer-area-display'),
    choicesHeading: document.getElementById('choices-heading'),
    choicesList: document.getElementById('choices-list'),

    speechStatusIndicator: document.getElementById('speech-status-indicator'),
    btnPlayQuestion: document.getElementById('btn-play-question'),
    btnPlayAnswerAll: document.getElementById('btn-play-answer-all'),
    btnPlayAnswerGuide: document.getElementById('btn-play-answer-guide'),
    btnPlayChoices: document.getElementById('btn-play-choices'),
    btnRepeat: document.getElementById('btn-repeat'),
    btnPauseResume: document.getElementById('btn-pause-resume'),
    btnStopSpeech: document.getElementById('btn-stop-speech'),

    btnPrevQuestion: document.getElementById('btn-prev-question'),
    btnNextQuestion: document.getElementById('btn-next-question'),
    btnPrevPage: document.getElementById('btn-prev-page'),
    btnNextPage: document.getElementById('btn-next-page'),

    pdfViewerLabel: document.getElementById('pdf-viewer-label'),
    pdfCanvas: document.getElementById('pdf-canvas'),
    pdfOverlayLayer: document.getElementById('pdf-overlay-layer'),
    pdfLoadingMsg: document.getElementById('pdf-loading-msg')
  };

  /**
   * 初期化処理
   */
  async function init() {
    initVoices();
    initSpeechRecognition();
    bindEvents();
    await loadSubjects();
  }

  /**
   * 音声合成用のボイス一覧を取得・キャッシュする
   */
  function initVoices() {
    if (!('speechSynthesis' in window)) return;
    const refreshVoices = () => {
      state.voices = window.speechSynthesis.getVoices() || [];
    };
    refreshVoices();
    window.speechSynthesis.addEventListener('voiceschanged', refreshVoices);
  }

  /**
   * 科目一覧JSONを読み込みメニューを生成する
   */
  async function loadSubjects() {
    try {
      dom.subjectsMessage.textContent = '科目データを読み込み中...';
      const res = await fetch('data/subjects.json', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const subjects = await res.json();
      state.subjects = Array.isArray(subjects) ? subjects : [];
      renderSubjectMenu();
      dom.subjectsMessage.textContent = '';
      announce('科目選択画面です。科目を選択してください。');
    } catch (err) {
      console.error('科目一覧の読み込みに失敗しました:', err);
      dom.subjectsMessage.textContent =
        '科目データの読み込みに失敗しました。ローカルサーバー（http://localhost:8000 など）経由で開いてください。';
    }
  }

  /**
   * 科目選択メニューをDOMに描画する
   */
  function renderSubjectMenu() {
    dom.subjectList.innerHTML = '';

    if (state.subjects.length === 0) {
      dom.subjectsMessage.textContent = '登録されている科目がありません。';
      return;
    }

    state.subjects.forEach((subject, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        'flex flex-col items-start gap-2 rounded-xl border-2 border-slate-600 bg-slate-800 p-5 text-left shadow-md transition hover:border-sky-400 hover:bg-slate-750 focus:outline-none focus:ring-2 focus:ring-amber-400';

      const shortcutNumber = idx + 1;
      const keywordsText = (subject.voiceKeywords || [subject.name]).join('・');

      const headerRow = document.createElement('div');
      headerRow.className = 'flex w-full items-center justify-between gap-2';

      const nameEl = document.createElement('span');
      nameEl.className = 'text-2xl font-bold text-white';
      nameEl.textContent = subject.name;

      const keyBadge = document.createElement('span');
      keyBadge.className =
        'rounded-md bg-sky-700 px-2.5 py-1 text-xs font-bold text-white';
      keyBadge.textContent = shortcutNumber <= 9 ? `キー ${shortcutNumber}` : '選択';

      headerRow.appendChild(nameEl);
      headerRow.appendChild(keyBadge);

      const titleEl = document.createElement('p');
      titleEl.className = 'text-sm text-slate-300 leading-snug';
      titleEl.textContent = subject.title || '';

      const voiceEl = document.createElement('p');
      voiceEl.className = 'mt-1 text-xs font-medium text-emerald-300';
      voiceEl.textContent = `音声コマンド: 「${keywordsText}」`;

      btn.appendChild(headerRow);
      btn.appendChild(titleEl);
      btn.appendChild(voiceEl);

      btn.addEventListener('click', () => selectSubject(subject));
      dom.subjectList.appendChild(btn);
    });
  }

  /**
   * 科目を選択してテスト演習ビューへ遷移する
   */
  async function selectSubject(subject) {
    if (!subject) return;
    stopSpeech();

    state.currentSubject = subject;
    state.pageIndex = 0;
    state.questionIndex = 0;
    state.mode = 'question';
    state.pdfDoc = null;
    state.renderedPageNumber = null;

    dom.viewSubjects.classList.add('hidden');
    dom.viewExam.classList.remove('hidden');
    dom.examSubjectTitle.textContent = subject.title || subject.name;

    // PDF読み込み開始表示
    dom.pdfLoadingMsg.textContent = 'PDFと問題データを読み込み中...';
    dom.pdfLoadingMsg.classList.remove('hidden');

    try {
      const res = await fetch(subject.dataPath, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`問題データ取得エラー: HTTP ${res.status}`);
      }
      state.examData = await res.json();

      // PDFロード（PDF.jsが読み込まれている場合）
      if (window.pdfjsLib && subject.pdfPath) {
        try {
          const loadingTask = window.pdfjsLib.getDocument(subject.pdfPath);
          state.pdfDoc = await loadingTask.promise;
        } catch (pdfErr) {
          console.error('PDFの読み込みに失敗しました:', pdfErr);
          dom.pdfLoadingMsg.textContent = 'PDFの読み込みに失敗しました（テキスト表示・音声操作は利用可能です）';
        }
      } else {
        dom.pdfLoadingMsg.textContent = 'PDF表示ライブラリが利用できません';
      }

      renderExamState();

      const { page, question } = getCurrentContext();
      if (page && question) {
        const intro = `${subject.name}を開始します。${page.pageNumber}ページ、${buildQuestionSpeech(
          page,
          question,
          true
        )}`;
        speakText(intro);
      }
    } catch (err) {
      console.error('科目データの読み込みに失敗しました:', err);
      announce('問題データの読み込みに失敗しました。');
      speakText('問題データの読み込みに失敗しました。', { saveForRepeat: false });
    }
  }

  /**
   * 現在のページと設問オブジェクトを取得する
   */
  function getCurrentContext() {
    if (!state.examData || !Array.isArray(state.examData.pages)) {
      return { page: null, question: null };
    }
    const page = state.examData.pages[state.pageIndex] || null;
    const question =
      page && Array.isArray(page.questions)
        ? page.questions[state.questionIndex] || null
        : null;
    return { page, question };
  }

  /**
   * テスト演習ビュー全体の表示・ハイライト・aria-liveを更新する
   */
  function renderExamState() {
    const { page, question } = getCurrentContext();
    if (!page || !question) return;

    const totalPages = state.examData.pages.length;
    const isQuestionMode = state.mode === 'question';
    const modeLabel = isQuestionMode ? '問題モード' : '解答欄モード';

    // ステータスバッジ更新
    dom.examPageBadge.textContent = `ページ ${page.pageNumber} / ${totalPages}${
      page.pageLabel ? ` (${page.pageLabel})` : ''
    }`;
    dom.examQuestionBadge.textContent = `大問題${page.sectionNumber} ${question.number}`;
    dom.examModeBadge.textContent = modeLabel;
    dom.examModeBadge.className = isQuestionMode
      ? 'rounded-md bg-sky-700 px-3 py-1 text-sm font-bold text-white'
      : 'rounded-md bg-emerald-700 px-3 py-1 text-sm font-bold text-white';

    // モード切替ボタンのスタイル・ARIA更新
    dom.btnModeQuestion.setAttribute('aria-pressed', String(isQuestionMode));
    dom.btnModeAnswer.setAttribute('aria-pressed', String(!isQuestionMode));
    dom.btnModeQuestion.className = isQuestionMode
      ? 'rounded-xl border-2 border-sky-400 bg-sky-700 px-4 py-3 text-base font-bold text-white shadow transition hover:bg-sky-600 focus:outline-none focus:ring-2 focus:ring-amber-400'
      : 'rounded-xl border-2 border-slate-600 bg-slate-800 px-4 py-3 text-base font-bold text-slate-200 shadow transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-400';
    dom.btnModeAnswer.className = !isQuestionMode
      ? 'rounded-xl border-2 border-emerald-400 bg-emerald-700 px-4 py-3 text-base font-bold text-white shadow transition hover:bg-emerald-600 focus:outline-none focus:ring-2 focus:ring-amber-400'
      : 'rounded-xl border-2 border-slate-600 bg-slate-800 px-4 py-3 text-base font-bold text-slate-200 shadow transition hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-400';

    // テキスト表示更新
    dom.sectionInstructionText.textContent = page.sectionInstruction || '';
    dom.questionNumberDisplay.textContent = `大問題${page.sectionNumber} ${question.number}`;
    dom.questionTextDisplay.textContent = question.questionText || '';
    dom.answerAreaDisplay.textContent = question.answerAreaText || '';

    // パネル表示切り替え
    dom.panelQuestion.classList.toggle('hidden', !isQuestionMode);
    dom.panelAnswer.classList.toggle('hidden', isQuestionMode);

    // 選択肢一覧描画（設問固有の選択肢またはページ共通の選択肢）
    renderChoicesList(page, question);

    // 移動ボタンの有効・無効更新
    const isFirstQuestion = state.pageIndex === 0 && state.questionIndex === 0;
    const isLastPage = state.pageIndex >= totalPages - 1;
    const isLastQuestion =
      isLastPage && state.questionIndex >= page.questions.length - 1;

    dom.btnPrevQuestion.disabled = isFirstQuestion;
    dom.btnNextQuestion.disabled = isLastQuestion;
    dom.btnPrevPage.disabled = state.pageIndex === 0;
    dom.btnNextPage.disabled = isLastPage;

    // PDF描画とハイライト更新
    dom.pdfViewerLabel.textContent = `P${page.pageNumber}${
      page.pageLabel ? ` (${page.pageLabel})` : ''
    }`;
    renderPdfPage(page.pageNumber);

    // スクリーンリーダー通知
    const subjectName = state.currentSubject ? state.currentSubject.name : '';
    announce(
      `${subjectName}、ページ ${page.pageNumber}、大問題${page.sectionNumber} ${question.number}、${modeLabel}`
    );
  }

  /**
   * 選択肢リストを描画する
   */
  function renderChoicesList(page, question) {
    dom.choicesList.innerHTML = '';
    const hasOwnChoices = Array.isArray(question.choices) && question.choices.length > 0;
    const hasSharedChoices =
      Array.isArray(page.sharedChoices) && page.sharedChoices.length > 0;
    const choices = hasOwnChoices
      ? question.choices
      : hasSharedChoices
      ? page.sharedChoices
      : [];

    if (choices.length === 0) {
      dom.choicesHeading.textContent = '選択肢なし';
      return;
    }

    dom.choicesHeading.textContent = hasOwnChoices
      ? '選択肢'
      : '共通選択肢（ア〜コ）';

    choices.forEach((choice) => {
      const li = document.createElement('li');
      li.className =
        'flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-base text-white';

      const sym = document.createElement('span');
      sym.className = 'font-bold text-amber-300';
      sym.textContent = `${choice.symbol}.`;

      const txt = document.createElement('span');
      txt.className = 'font-medium';
      txt.textContent = choice.text;

      li.appendChild(sym);
      li.appendChild(txt);
      dom.choicesList.appendChild(li);
    });
  }

  /**
   * PDFの指定ページをCanvasに描画し、ハイライトオーバーレイを更新する
   */
  async function renderPdfPage(pageNumber) {
    if (!state.pdfDoc) {
      updatePdfOverlay();
      return;
    }

    // 同一ページならPDF再描画をスキップしてハイライトのみ更新
    if (state.renderedPageNumber === pageNumber) {
      dom.pdfLoadingMsg.classList.add('hidden');
      updatePdfOverlay();
      return;
    }

    const token = ++state.renderToken;
    dom.pdfLoadingMsg.textContent = `P${pageNumber} を描画中...`;
    dom.pdfLoadingMsg.classList.remove('hidden');

    if (state.currentRenderTask) {
      try {
        state.currentRenderTask.cancel();
      } catch (_) {
        // キャンセル済みエラーは無視
      }
      state.currentRenderTask = null;
    }

    try {
      const pdfPage = await state.pdfDoc.getPage(pageNumber);
      if (token !== state.renderToken) return;

      const viewport = pdfPage.getViewport({ scale: 1.6 });
      const canvas = dom.pdfCanvas;
      const ctx = canvas.getContext('2d');
      canvas.width = viewport.width;
      canvas.height = viewport.height;

      const renderTask = pdfPage.render({
        canvasContext: ctx,
        viewport
      });
      state.currentRenderTask = renderTask;
      await renderTask.promise;

      if (token !== state.renderToken) return;
      state.renderedPageNumber = pageNumber;
      state.currentRenderTask = null;
      dom.pdfLoadingMsg.classList.add('hidden');
      updatePdfOverlay();
    } catch (err) {
      if (err && err.name === 'RenderingCancelledException') return;
      console.error('PDF描画エラー:', err);
      dom.pdfLoadingMsg.textContent = 'PDFページの描画に失敗しました';
    }
  }

  /**
   * 現在のモード・設問に応じたPDF上のハイライト枠を描画する
   */
  function updatePdfOverlay() {
    dom.pdfOverlayLayer.innerHTML = '';
    const { page, question } = getCurrentContext();
    if (!page || !question) return;

    if (state.mode === 'question') {
      if (question.questionBox) {
        appendHighlightBox(
          question.questionBox,
          'pdf-highlight-question',
          `問題 ${question.number}`
        );
      }
    } else {
      if (page.sharedChoicesBox) {
        appendHighlightBox(
          page.sharedChoicesBox,
          'pdf-highlight-choices',
          '共通選択肢'
        );
      }
      if (question.answerBox) {
        appendHighlightBox(
          question.answerBox,
          'pdf-highlight-answer',
          `解答欄 ${question.number}`
        );
      }
    }
  }

  /**
   * パーセンテージ座標からハイライト枠要素を生成してオーバーレイ層に追加する
   */
  function appendHighlightBox(box, variantClass, labelText) {
    const el = document.createElement('div');
    el.className = `pdf-highlight-box ${variantClass}`;
    el.style.left = `${box.x}%`;
    el.style.top = `${box.y}%`;
    el.style.width = `${box.w}%`;
    el.style.height = `${box.h}%`;

    if (labelText) {
      const tag = document.createElement('span');
      tag.className = 'pdf-highlight-tag';
      tag.textContent = labelText;
      el.appendChild(tag);
    }

    dom.pdfOverlayLayer.appendChild(el);
  }

  /**
   * 日英混在テキストを言語ごとの読み上げセグメント配列へ分割する
   */
  function splitBilingualSegments(text) {
    if (!text) return [];
    const englishPattern =
      /[A-Za-z][A-Za-z0-9'’\-]*(?:[\s,;:]+[A-Za-z0-9'’\-]+)*[.?!]?/g;
    const segments = [];
    let lastIndex = 0;

    const pushJapanese = (raw) => {
      // 英語スパンの直前・直後に残ったASCIIカンマ・空白を除去して誤読を防ぐ
      const cleaned = raw.replace(/^[\s,]+|[\s,]+$/g, '');
      // 句読点・記号のみの断片は読み上げない
      if (!cleaned || /^[、。,.!?\s]+$/.test(cleaned)) return;
      segments.push({ text: cleaned, lang: 'ja-JP', isEnglish: false });
    };

    const pushEnglish = (raw) => {
      const cleaned = raw.trim();
      if (!cleaned) return;
      segments.push({ text: cleaned, lang: 'en-US', isEnglish: true });
    };

    let match;
    while ((match = englishPattern.exec(text)) !== null) {
      if (match.index > lastIndex) {
        pushJapanese(text.slice(lastIndex, match.index));
      }
      pushEnglish(match[0]);
      lastIndex = englishPattern.lastIndex;
    }

    if (lastIndex < text.length) {
      pushJapanese(text.slice(lastIndex));
    }

    return segments;
  }

  // 音声合成エンジンが誤読しやすい英単語の発音補正マップ（表示テキストには影響しない）
  const ENGLISH_PRONUNCIATION_MAP = {
    combine: 'kuhm-bine'
  };

  /**
   * 英語テキストに発音補正を適用する
   */
  function applyEnglishPronunciationFixes(text) {
    return Object.entries(ENGLISH_PRONUNCIATION_MAP).reduce((acc, [word, phonetic]) => {
      const pattern = new RegExp(`\\b${word}\\b`, 'gi');
      return acc.replace(pattern, phonetic);
    }, text);
  }

  /**
   * 指定された言語に最適な音声ボイス（女性ボイス優先）を選ぶ
   */
  function pickVoice(lang) {
    if (!state.voices || state.voices.length === 0) return null;
    const normalizedLang = lang.replace('_', '-').toLowerCase();
    const prefix = normalizedLang.slice(0, 2);
    const femaleKeywords =
      prefix === 'en'
        ? [
            'samantha',
            'ava',
            'allison',
            'susan',
            'karen',
            'victoria',
            'moira',
            'tessa',
            'google us english',
            'microsoft aria',
            'microsoft jenny',
            'microsoft zira',
            'female'
          ]
        : ['kyoko', 'o-ren', 'nanami', 'haruka', 'sayaka', 'google 日本語', 'female'];

    const exactMatches = state.voices.filter(
      (v) => v.lang && v.lang.replace('_', '-').toLowerCase() === normalizedLang
    );
    const prefixMatches = state.voices.filter(
      (v) => v.lang && v.lang.replace('_', '-').toLowerCase().startsWith(prefix)
    );
    const candidates = exactMatches.length > 0 ? exactMatches : prefixMatches;
    if (candidates.length === 0) return null;

    for (const kw of femaleKeywords) {
      const found = candidates.find(
        (v) => v.name && v.name.toLowerCase().includes(kw)
      );
      if (found) return found;
    }

    return candidates[0];
  }

  /**
   * 読み上げ状態インジケータを更新する
   */
  function updateSpeechIndicator(text) {
    dom.speechStatusIndicator.textContent = text;
  }

  /**
   * 読み上げを完全に停止する
   */
  function stopSpeech() {
    state.speechSessionId += 1;
    state.isSpeaking = false;
    state.isPaused = false;
    state.pendingSpeakAfterPause = null;
    if (state.speechDelayTimer) {
      clearTimeout(state.speechDelayTimer);
      state.speechDelayTimer = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    updateSpeechIndicator('停止中');
  }

  /**
   * 日英混在テキストをキューで順番に読み上げる
   */
  function speakText(text, options = {}) {
    const { saveForRepeat = true } = options;
    if (!text) return;

    if (saveForRepeat) {
      state.lastSpokenText = text;
    }

    if (!('speechSynthesis' in window)) {
      announce(text);
      return;
    }

    stopSpeech();
    const sessionId = state.speechSessionId;
    const normalizedText = text
      .replace(/大問題/g, 'だいもんだい')
      .replace(/大問/g, 'だいもんだい');
    const segments = splitBilingualSegments(normalizedText);

    if (segments.length === 0) return;

    state.isSpeaking = true;
    state.isPaused = false;
    updateSpeechIndicator('読み上げ中...');

    let idx = 0;

    const speakNext = () => {
      if (sessionId !== state.speechSessionId) return;
      if (idx >= segments.length) {
        state.isSpeaking = false;
        state.isPaused = false;
        state.pendingSpeakAfterPause = null;
        updateSpeechIndicator('停止中');
        return;
      }

      const prevSeg = idx > 0 ? segments[idx - 1] : null;
      const seg = segments[idx++];
      const needsEnglishDelay = seg.isEnglish && (!prevSeg || !prevSeg.isEnglish);

      const startUtterance = () => {
        if (sessionId !== state.speechSessionId) return;
        if (state.isPaused) {
          state.pendingSpeakAfterPause = startUtterance;
          return;
        }

        const speakTargetText = seg.isEnglish
          ? applyEnglishPronunciationFixes(seg.text)
          : seg.text;
        const utterance = new SpeechSynthesisUtterance(speakTargetText);
        utterance.lang = seg.lang;
        // 英語パートのみ読み上げ速度を90%にする
        utterance.rate = seg.isEnglish ? state.speechRate * 0.9 : state.speechRate;
        // 英語パートを最大音量(1.0)、日本語パートを0.75にして英語を相対的に大きく聞かせる
        utterance.volume = seg.isEnglish ? 1.0 : 0.75;

        const voice = pickVoice(seg.lang);
        if (voice) {
          utterance.voice = voice;
        }

        utterance.onend = () => {
          if (sessionId !== state.speechSessionId) return;
          speakNext();
        };

        utterance.onerror = () => {
          if (sessionId !== state.speechSessionId) return;
          speakNext();
        };

        window.speechSynthesis.speak(utterance);
      };

      if (needsEnglishDelay) {
        // 日本語から英語へ切り替わる際は1秒の無音を入れてから発話する
        state.speechDelayTimer = window.setTimeout(() => {
          state.speechDelayTimer = null;
          startUtterance();
        }, 1000);
      } else {
        startUtterance();
      }
    };

    speakNext();
  }

  /**
   * 読み上げの一時停止／再開を切り替える（Spaceキー対応）
   */
  function togglePauseResume() {
    if (!('speechSynthesis' in window)) return;

    if (state.isPaused) {
      state.isPaused = false;
      updateSpeechIndicator('読み上げ中...');
      if (state.pendingSpeakAfterPause) {
        const cb = state.pendingSpeakAfterPause;
        state.pendingSpeakAfterPause = null;
        cb();
      } else {
        window.speechSynthesis.resume();
      }
      return;
    }

    if (state.isSpeaking || window.speechSynthesis.speaking) {
      window.speechSynthesis.pause();
      state.isPaused = true;
      updateSpeechIndicator('一時停止中');
      return;
    }

    // 停止中なら直前の内容をリピート再生
    if (state.lastSpokenText) {
      speakText(state.lastSpokenText);
    }
  }

  /**
   * 問題モード用の読み上げ文を組み立てる
   */
  function buildQuestionSpeech(page, question, isFirstInSection) {
    const baseSpeech = question.speechText || question.questionText || '';
    const needsInstruction =
      isFirstInSection &&
      page.sectionInstruction &&
      !baseSpeech.includes('答えなさい') &&
      !baseSpeech.includes('選び');

    if (!needsInstruction) {
      return baseSpeech;
    }

    // 先頭の大問番号を省き、( ) を「かっこ」へ置換して自然に読ませる
    const cleanedInstruction = page.sectionInstruction
      .replace(/^\d+\s*/, '')
      .replace(/\(\s*\)/g, 'かっこ')
      .replace(/（\s*）/g, 'かっこ');

    return `だいもんだい${page.sectionNumber}の指示。${cleanedInstruction} ${baseSpeech}`;
  }

  /**
   * 選択肢のみの読み上げ文を組み立てる
   */
  function buildChoicesSpeech(page, question) {
    const choices =
      (Array.isArray(question.choices) && question.choices.length > 0
        ? question.choices
        : page.sharedChoices) || [];

    if (choices.length === 0) {
      return '選択肢はありません。';
    }

    const itemsText = choices
      .map((c) => `${c.symbol}、 ${c.text}。`)
      .join(' ');
    return `選択肢を読み上げます。${itemsText}`;
  }

  /**
   * 解答欄案内のみの読み上げ文を組み立てる
   */
  function buildAnswerGuideSpeech(page, question) {
    const raw = question.answerAreaText || '';
    if (!raw) return '解答欄の案内はありません。';

    // P2のようにanswerAreaText内に選択肢が埋め込まれている場合は選択肢部分を除く
    const stripped = raw
      .replace(/選択肢を読み上げます。.*?(?=記号を|$)/, '')
      .trim();
    return stripped || raw;
  }

  /**
   * 解答欄案内＋選択肢の読み上げ文を組み立てる
   */
  function buildAnswerAllSpeech(page, question) {
    const raw = question.answerAreaText || '';
    if (raw.includes('選択肢を読み上げます')) {
      return raw;
    }
    const choicesSpeech = buildChoicesSpeech(page, question);
    return raw ? `${raw} ${choicesSpeech}` : choicesSpeech;
  }

  /**
   * 問題モードへ切り替えて問題文を読み上げる
   */
  function switchToQuestionModeAndSpeak() {
    const { page, question } = getCurrentContext();
    if (!page || !question) return;

    state.mode = 'question';
    renderExamState();
    speakText(buildQuestionSpeech(page, question, state.questionIndex === 0));
  }

  /**
   * 解答欄モードへ切り替えて解答欄＋選択肢を読み上げる
   */
  function switchToAnswerModeAndSpeak() {
    const { page, question } = getCurrentContext();
    if (!page || !question) return;

    state.mode = 'answer';
    renderExamState();
    speakText(buildAnswerAllSpeech(page, question));
  }

  /**
   * 解答欄案内のみを読み上げる
   */
  function playAnswerGuideOnly() {
    const { page, question } = getCurrentContext();
    if (!page || !question) return;

    state.mode = 'answer';
    renderExamState();
    speakText(buildAnswerGuideSpeech(page, question));
  }

  /**
   * 選択肢のみを読み上げる
   */
  function playChoicesOnly() {
    const { page, question } = getCurrentContext();
    if (!page || !question) return;

    state.mode = 'answer';
    renderExamState();
    speakText(buildChoicesSpeech(page, question));
  }

  /**
   * 直前に読み上げた内容をリピート再生する
   */
  function repeatLastSpeech() {
    if (state.lastSpokenText) {
      speakText(state.lastSpokenText);
      return;
    }
    if (state.mode === 'question') {
      switchToQuestionModeAndSpeak();
    } else {
      switchToAnswerModeAndSpeak();
    }
  }

  /**
   * 次の小問へ移動（ページ末尾なら次ページの先頭へ）
   */
  function nextQuestion() {
    const { page } = getCurrentContext();
    if (!page) return;

    if (state.questionIndex < page.questions.length - 1) {
      state.questionIndex += 1;
      state.mode = 'question';
      renderExamState();
      const ctx = getCurrentContext();
      speakText(buildQuestionSpeech(ctx.page, ctx.question, false));
      return;
    }

    if (state.pageIndex < state.examData.pages.length - 1) {
      state.pageIndex += 1;
      state.questionIndex = 0;
      state.mode = 'question';
      renderExamState();
      const ctx = getCurrentContext();
      speakText(
        `${ctx.page.pageNumber}ページ目へ移動します。${buildQuestionSpeech(
          ctx.page,
          ctx.question,
          true
        )}`
      );
      return;
    }

    announce('最後の設問です。');
    speakText('最後の設問です。', { saveForRepeat: false });
  }

  /**
   * 前の小問へ移動（ページ先頭なら前ページの末尾へ）
   */
  function prevQuestion() {
    const { page } = getCurrentContext();
    if (!page) return;

    if (state.questionIndex > 0) {
      state.questionIndex -= 1;
      state.mode = 'question';
      renderExamState();
      const ctx = getCurrentContext();
      speakText(
        buildQuestionSpeech(ctx.page, ctx.question, state.questionIndex === 0)
      );
      return;
    }

    if (state.pageIndex > 0) {
      state.pageIndex -= 1;
      const prevPageObj = state.examData.pages[state.pageIndex];
      state.questionIndex = prevPageObj.questions.length - 1;
      state.mode = 'question';
      renderExamState();
      const ctx = getCurrentContext();
      speakText(
        `${ctx.page.pageNumber}ページ目へもどります。${buildQuestionSpeech(
          ctx.page,
          ctx.question,
          state.questionIndex === 0
        )}`
      );
      return;
    }

    announce('最初の設問です。');
    speakText('最初の設問です。', { saveForRepeat: false });
  }

  /**
   * 次のページへ移動（↓キー / 「次のページ」）
   */
  function nextPage() {
    if (!state.examData) return;
    if (state.pageIndex >= state.examData.pages.length - 1) {
      announce('最後のページです。');
      speakText('最後のページです。', { saveForRepeat: false });
      return;
    }

    state.pageIndex += 1;
    state.questionIndex = 0;
    state.mode = 'question';
    renderExamState();

    const ctx = getCurrentContext();
    speakText(
      `${ctx.page.pageNumber}ページ目へ移動します。${buildQuestionSpeech(
        ctx.page,
        ctx.question,
        true
      )}`
    );
  }

  /**
   * 前のページへ移動（↑キー / 「前のページ」）
   */
  function prevPage() {
    if (!state.examData) return;
    if (state.pageIndex <= 0) {
      announce('最初のページです。');
      speakText('最初のページです。', { saveForRepeat: false });
      return;
    }

    state.pageIndex -= 1;
    state.questionIndex = 0;
    state.mode = 'question';
    renderExamState();

    const ctx = getCurrentContext();
    speakText(
      `${ctx.page.pageNumber}ページ目へもどります。${buildQuestionSpeech(
        ctx.page,
        ctx.question,
        true
      )}`
    );
  }

  /**
   * 科目選択ビューへ戻る（終了）
   */
  function exitToSubjects() {
    stopSpeech();
    state.currentSubject = null;
    state.examData = null;
    state.pdfDoc = null;
    state.renderedPageNumber = null;
    state.lastSpokenText = '';

    dom.viewExam.classList.add('hidden');
    dom.viewSubjects.classList.remove('hidden');

    announce('科目選択画面に戻りました。');
    speakText('科目選択画面に戻りました。', { saveForRepeat: false });
  }

  /**
   * aria-live 領域へメッセージを送出する
   */
  function announce(message) {
    if (!dom.liveAnnouncer) return;
    // 同じ文字列でも再読み上げされるよう一度空文字を入れる
    dom.liveAnnouncer.textContent = '';
    window.setTimeout(() => {
      dom.liveAnnouncer.textContent = message;
    }, 30);
  }

  /**
   * 音声認識（SpeechRecognition）を初期化する
   */
  function initSpeechRecognition() {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      dom.btnVoiceToggle.disabled = true;
      dom.btnVoiceToggle.classList.add('opacity-50', 'cursor-not-allowed');
      dom.voiceStatusText.textContent =
        '音声認識非対応ブラウザ（キーボード操作をご利用ください）';
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'ja-JP';
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onstart = () => {
      dom.voiceStatusText.textContent = '認識中 (ON)';
      dom.btnVoiceToggle.classList.add('voice-listening', 'bg-rose-700', 'hover:bg-rose-600');
      dom.btnVoiceToggle.classList.remove('bg-emerald-600', 'hover:bg-emerald-500');
      dom.btnVoiceToggle.querySelector('span:last-child').textContent = '音声認識を停止';
      dom.btnVoiceToggle.setAttribute('aria-pressed', 'true');
    };

    recognition.onend = () => {
      // ユーザーがONにしている間はタイムアウト終了後も自動再開する
      if (state.voiceEnabled) {
        try {
          recognition.start();
        } catch (_) {
          // 既に開始済みの場合は無視
        }
        return;
      }
      dom.voiceStatusText.textContent = '待機中 (OFF)';
      dom.btnVoiceToggle.classList.remove('voice-listening', 'bg-rose-700', 'hover:bg-rose-600');
      dom.btnVoiceToggle.classList.add('bg-emerald-600', 'hover:bg-emerald-500');
      dom.btnVoiceToggle.querySelector('span:last-child').textContent = '音声認識を開始';
      dom.btnVoiceToggle.setAttribute('aria-pressed', 'false');
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        state.voiceEnabled = false;
        dom.voiceStatusText.textContent = 'マイク許可が拒否されました';
      }
    };

    recognition.onresult = (event) => {
      const result = event.results[event.results.length - 1];
      if (!result || !result.isFinal) return;

      const transcript = result[0].transcript.trim();
      if (!transcript) return;

      // スピーカーの読み上げ音声をマイクが拾った長文誤認識を抑制
      if (state.isSpeaking && transcript.length > 12) {
        return;
      }

      dom.lastRecognizedText.textContent = `認識: 「${transcript}」`;
      handleVoiceCommand(transcript);
    };

    state.recognition = recognition;
  }

  /**
   * 音声認識のON/OFFを切り替える
   */
  function toggleVoiceRecognition() {
    if (!state.recognition) return;

    if (state.voiceEnabled) {
      state.voiceEnabled = false;
      state.recognition.stop();
    } else {
      state.voiceEnabled = true;
      try {
        state.recognition.start();
      } catch (err) {
        console.warn('音声認識の開始エラー:', err);
      }
    }
  }

  /**
   * 音声認識されたテキストをコマンドとして解釈・実行する
   */
  function handleVoiceCommand(rawText) {
    const cmd = rawText.replace(/\s+/g, '').toLowerCase();

    // 科目選択コマンドはどの画面でも受け付ける
    const matchedSubject = state.subjects.find((subject) => {
      const keywords = subject.voiceKeywords || [subject.name];
      return keywords.some((kw) => cmd.includes(kw.toLowerCase()));
    });

    if (matchedSubject && !state.currentSubject) {
      selectSubject(matchedSubject);
      return;
    }

    // 演習画面中のコマンド
    if (!state.currentSubject) {
      return;
    }

    if (
      cmd.includes('次のページ') ||
      cmd.includes('つぎのページ') ||
      cmd.includes('次ページ')
    ) {
      nextPage();
    } else if (
      cmd.includes('前のページ') ||
      cmd.includes('まえのページ') ||
      cmd.includes('前ページ')
    ) {
      prevPage();
    } else if (cmd.includes('問題') || cmd.includes('もんだい')) {
      switchToQuestionModeAndSpeak();
    } else if (
      cmd.includes('解答欄') ||
      cmd.includes('かいとうらん') ||
      cmd.includes('回答欄')
    ) {
      switchToAnswerModeAndSpeak();
    } else if (
      cmd.includes('リピート') ||
      cmd.includes('もう一回') ||
      cmd.includes('もういっかい') ||
      cmd.includes('もう一度') ||
      cmd.includes('もういちど')
    ) {
      repeatLastSpeech();
    } else if (cmd.includes('次') || cmd.includes('つぎ')) {
      nextQuestion();
    } else if (
      cmd.includes('もどる') ||
      cmd.includes('戻る') ||
      cmd.includes('前へ')
    ) {
      prevQuestion();
    } else if (cmd.includes('終了') || cmd.includes('しゅうりょう')) {
      exitToSubjects();
    } else if (matchedSubject && matchedSubject.id !== state.currentSubject.id) {
      selectSubject(matchedSubject);
    }
  }

  /**
   * UIボタンおよびキーボードイベントを紐付ける
   */
  function bindEvents() {
    dom.speechRateSelect.addEventListener('change', (e) => {
      state.speechRate = parseFloat(e.target.value) || 1.0;
      e.target.blur();
      announce(`読み上げ速度を ${state.speechRate} 倍に変更しました`);
    });

    dom.btnVoiceToggle.addEventListener('click', toggleVoiceRecognition);
    dom.btnBackSubjects.addEventListener('click', exitToSubjects);

    dom.btnModeQuestion.addEventListener('click', switchToQuestionModeAndSpeak);
    dom.btnModeAnswer.addEventListener('click', switchToAnswerModeAndSpeak);

    dom.btnPlayQuestion.addEventListener('click', switchToQuestionModeAndSpeak);
    dom.btnPlayAnswerAll.addEventListener('click', switchToAnswerModeAndSpeak);
    dom.btnPlayAnswerGuide.addEventListener('click', playAnswerGuideOnly);
    dom.btnPlayChoices.addEventListener('click', playChoicesOnly);
    dom.btnRepeat.addEventListener('click', repeatLastSpeech);
    dom.btnPauseResume.addEventListener('click', togglePauseResume);
    dom.btnStopSpeech.addEventListener('click', stopSpeech);

    dom.btnPrevQuestion.addEventListener('click', prevQuestion);
    dom.btnNextQuestion.addEventListener('click', nextQuestion);
    dom.btnPrevPage.addEventListener('click', prevPage);
    dom.btnNextPage.addEventListener('click', nextPage);

    document.addEventListener('keydown', handleKeydown);
  }

  /**
   * キーボードショートカット処理
   */
  function handleKeydown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const tagName = event.target ? event.target.tagName : '';
    const isFormInput =
      tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT';

    if (isFormInput && event.key !== 'Escape') {
      return;
    }

    // 科目選択画面：数字キー1〜9で科目を選択
    if (!state.currentSubject) {
      if (/^[1-9]$/.test(event.key)) {
        const index = Number(event.key) - 1;
        if (state.subjects[index]) {
          event.preventDefault();
          selectSubject(state.subjects[index]);
        }
      }
      return;
    }

    // テスト演習画面のショートカット
    if (event.code === 'Space') {
      event.preventDefault();
      togglePauseResume();
      return;
    }

    switch (event.key) {
      case 'f':
      case 'F':
        event.preventDefault();
        switchToQuestionModeAndSpeak();
        break;
      case 'g':
      case 'G':
        event.preventDefault();
        switchToAnswerModeAndSpeak();
        break;
      case 'r':
      case 'R':
        event.preventDefault();
        repeatLastSpeech();
        break;
      case 'ArrowRight':
        event.preventDefault();
        nextQuestion();
        break;
      case 'ArrowLeft':
        event.preventDefault();
        prevQuestion();
        break;
      case 'ArrowDown':
        event.preventDefault();
        nextPage();
        break;
      case 'ArrowUp':
        event.preventDefault();
        prevPage();
        break;
      case 'Escape':
        event.preventDefault();
        exitToSubjects();
        break;
      default:
        break;
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
