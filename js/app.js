(() => {
  'use strict';

  // PDF.js のワーカーパス設定
  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  // 音声合成エンジンが誤読しやすい英単語・原文スペルの発音補正マップ
  const ENGLISH_PRONUNCIATION_MAP = {
    combine: 'kuhm-bine',
    danniel: 'Daniel'
  };

  // タップ・移動後の開始前無音ディレイ（ミリ秒）
  const INITIAL_SPEECH_DELAY_MS = 1000;
  // 日本語→英語切替時の無音ポーズ（ミリ秒）
  const JA_TO_EN_PAUSE_MS = 1000;

  // アプリケーション全体の状態管理
  const state = {
    subjects: [],
    currentSubject: null,
    examData: null,
    pageIndex: 0,
    zoneIndex: -1, // -1 は未選択状態
    pdfDoc: null,
    pdfPageAspect: 210 / 297,
    renderedPageNumber: null,
    renderedStageWidth: 0,
    currentRenderTask: null,
    renderToken: 0,
    speechRate: 1.0,
    isPreparing: false,
    isSpeaking: false,
    isPaused: false,
    speechSessionId: 0,
    speechDelayTimer: null,
    segments: [],
    currentSegmentIndex: 0,
    voices: [],
    audioUnlocked: false,
    toastTimer: null,
    swipeSuppressUntil: 0,
    resizeTimer: null
  };

  // DOM要素参照
  const dom = {
    liveAnnouncer: document.getElementById('live-announcer'),
    appHeader: document.getElementById('app-header'),
    appMain: document.getElementById('app-main'),

    viewSubjects: document.getElementById('view-subjects'),
    subjectsMessage: document.getElementById('subjects-message'),
    subjectList: document.getElementById('subject-list'),

    viewExam: document.getElementById('view-exam'),
    examSubjectTitle: document.getElementById('exam-subject-title'),
    btnBackSubjects: document.getElementById('btn-back-subjects'),
    btnPrevPage: document.getElementById('btn-prev-page'),
    btnNextPage: document.getElementById('btn-next-page'),
    examPageBadge: document.getElementById('exam-page-badge'),
    speechStatusBadge: document.getElementById('speech-status-badge'),
    speechRateSelect: document.getElementById('speech-rate'),

    btnPlay: document.getElementById('btn-play'),
    btnPauseResume: document.getElementById('btn-pause-resume'),
    btnStop: document.getElementById('btn-stop'),
    btnPrevZone: document.getElementById('btn-prev-zone'),
    btnNextZone: document.getElementById('btn-next-zone'),

    examStageWrapper: document.getElementById('exam-stage-wrapper'),
    pdfStage: document.getElementById('pdf-stage'),
    pdfCanvas: document.getElementById('pdf-canvas'),
    pdfOverlayLayer: document.getElementById('pdf-overlay-layer'),
    pdfLoadingMsg: document.getElementById('pdf-loading-msg'),

    btnBottomPrev: document.getElementById('btn-bottom-prev'),
    btnBottomNext: document.getElementById('btn-bottom-next'),
    navToast: document.getElementById('nav-toast')
  };

  /**
   * 初期化処理
   */
  async function init() {
    initVoices();
    bindEvents();
    updateSpeechUI();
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
   * iOS / iPadOS Safari 向けに初回ユーザー操作時に無音発話で音声再生をアンロックする
   */
  function unlockSpeechAudio() {
    if (state.audioUnlocked || !('speechSynthesis' in window)) return;
    try {
      const utterance = new SpeechSynthesisUtterance('');
      utterance.volume = 0;
      window.speechSynthesis.speak(utterance);
      state.audioUnlocked = true;
    } catch (_) {
      // アンロック失敗時は以降の操作で再試行する
    }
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
        'flex flex-col items-start gap-2 rounded-xl border-2 border-slate-600 bg-slate-800 p-5 text-left shadow-md transition hover:border-sky-400 hover:bg-slate-700/80 focus:outline-none focus:ring-2 focus:ring-amber-400';

      const shortcutNumber = idx + 1;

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

      btn.appendChild(headerRow);
      btn.appendChild(titleEl);

      btn.addEventListener('click', () => {
        unlockSpeechAudio();
        selectSubject(subject);
      });
      dom.subjectList.appendChild(btn);
    });
  }

  /**
   * 科目を選択してテスト演習ビュー（1面固定）へ遷移する
   */
  async function selectSubject(subject) {
    if (!subject) return;
    stopSpeech();

    state.currentSubject = subject;
    state.pageIndex = 0;
    state.zoneIndex = -1; // ページ表示直後は未選択状態
    state.pdfDoc = null;
    state.renderedPageNumber = null;
    state.renderedStageWidth = 0;

    // 共通ヘッダーを隠し、テスト演習ビューを全画面1面固定で表示
    dom.appHeader.classList.add('hidden');
    document.body.classList.add('exam-active');
    dom.appMain.className = 'h-[100dvh] w-full overflow-hidden p-0';
    dom.viewSubjects.classList.add('hidden');
    dom.viewExam.classList.remove('hidden');
    dom.examSubjectTitle.textContent = subject.title || subject.name;

    dom.pdfLoadingMsg.textContent = 'PDFと問題データを読み込み中...';
    dom.pdfLoadingMsg.classList.remove('hidden');

    try {
      const res = await fetch(subject.dataPath, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`問題データ取得エラー: HTTP ${res.status}`);
      }
      state.examData = await res.json();

      if (window.pdfjsLib && subject.pdfPath) {
        try {
          const loadingTask = window.pdfjsLib.getDocument(subject.pdfPath);
          state.pdfDoc = await loadingTask.promise;
        } catch (pdfErr) {
          console.error('PDFの読み込みに失敗しました:', pdfErr);
          dom.pdfLoadingMsg.textContent =
            'PDFの読み込みに失敗しました（領域タップ操作は利用可能です）';
        }
      } else {
        dom.pdfLoadingMsg.textContent = 'PDF表示ライブラリが利用できません';
      }

      // レイアウト確定後にステージサイズ計算と描画を実行
      window.requestAnimationFrame(() => {
        renderExamState();
        const totalPages = state.examData?.pages?.length || 0;
        announce(
          `${subject.name}を開きました。ページ 1 / ${totalPages}。紙面の領域をタップするか、再生ボタンで読み上げを開始できます。`
        );
      });
    } catch (err) {
      console.error('科目データの読み込みに失敗しました:', err);
      dom.pdfLoadingMsg.textContent = '問題データの読み込みに失敗しました';
      announce('問題データの読み込みに失敗しました。');
    }
  }

  /**
   * 現在のページオブジェクトを取得する
   */
  function getCurrentPage() {
    if (!state.examData || !Array.isArray(state.examData.pages)) {
      return null;
    }
    return state.examData.pages[state.pageIndex] || null;
  }

  /**
   * 現在選択中のゾーンオブジェクトを取得する（未選択時は null）
   */
  function getCurrentZone() {
    const page = getCurrentPage();
    if (!page || !Array.isArray(page.zones) || state.zoneIndex < 0) {
      return null;
    }
    return page.zones[state.zoneIndex] || null;
  }

  /**
   * テスト演習ビューの状態表示・ボタン有効状態・PDF描画・ゾーンを更新する
   */
  function renderExamState() {
    const page = getCurrentPage();
    if (!page) return;

    const totalPages = state.examData.pages.length;
    dom.examPageBadge.textContent = `P${page.pageNumber} / ${totalPages}`;

    dom.btnPrevPage.disabled = state.pageIndex <= 0;
    dom.btnNextPage.disabled = state.pageIndex >= totalPages - 1;

    renderZoneButtons();
    renderPdfPage(page.pageNumber);
  }

  /**
   * ステージラッパーの空き領域から PDF アスペクト比を維持した最大サイズを算出し適用する
   */
  function resizePdfStage() {
    const wrapper = dom.examStageWrapper;
    if (!wrapper) return { width: 0, height: 0 };

    const styles = window.getComputedStyle(wrapper);
    const padX = parseFloat(styles.paddingLeft) + parseFloat(styles.paddingRight);
    const padY = parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom);
    const availW = Math.max(wrapper.clientWidth - padX, 120);
    const availH = Math.max(wrapper.clientHeight - padY, 120);
    const aspect = state.pdfPageAspect || 210 / 297;

    let stageW = availW;
    let stageH = stageW / aspect;
    if (stageH > availH) {
      stageH = availH;
      stageW = stageH * aspect;
    }

    const width = Math.max(100, Math.floor(stageW));
    const height = Math.max(100, Math.floor(stageH));

    dom.pdfStage.style.width = `${width}px`;
    dom.pdfStage.style.height = `${height}px`;

    return { width, height };
  }

  /**
   * PDFの指定ページを高精細（Retina対応）でCanvasに描画する
   */
  async function renderPdfPage(pageNumber, forceRedraw = false) {
    if (!state.pdfDoc) {
      resizePdfStage();
      return;
    }

    const { width: stageWBefore } = resizePdfStage();
    if (
      !forceRedraw &&
      state.renderedPageNumber === pageNumber &&
      Math.abs(state.renderedStageWidth - stageWBefore) < 4
    ) {
      dom.pdfLoadingMsg.classList.add('hidden');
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

      const baseViewport = pdfPage.getViewport({ scale: 1 });
      state.pdfPageAspect = baseViewport.width / baseViewport.height;
      const { width: stageW } = resizePdfStage();

      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const scale = (stageW * dpr) / baseViewport.width;
      const viewport = pdfPage.getViewport({ scale });

      const canvas = dom.pdfCanvas;
      const ctx = canvas.getContext('2d');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);

      const renderTask = pdfPage.render({
        canvasContext: ctx,
        viewport
      });
      state.currentRenderTask = renderTask;
      await renderTask.promise;

      if (token !== state.renderToken) return;
      state.renderedPageNumber = pageNumber;
      state.renderedStageWidth = stageW;
      state.currentRenderTask = null;
      dom.pdfLoadingMsg.classList.add('hidden');
    } catch (err) {
      if (err && err.name === 'RenderingCancelledException') return;
      console.error('PDF描画エラー:', err);
      dom.pdfLoadingMsg.textContent = 'PDFページの描画に失敗しました';
    }
  }

  /**
   * 現在ページの zones 配列から透明タップボタン群を生成・配置する
   */
  function renderZoneButtons() {
    dom.pdfOverlayLayer.innerHTML = '';
    const page = getCurrentPage();
    if (!page || !Array.isArray(page.zones)) return;

    page.zones.forEach((zone, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pdf-zone-btn';
      btn.dataset.zoneIndex = String(idx);
      btn.dataset.zoneType = zone.type || 'question';
      btn.setAttribute('aria-label', zone.label || `領域 ${idx + 1}`);
      btn.setAttribute('aria-pressed', String(idx === state.zoneIndex));

      if (idx === state.zoneIndex) {
        btn.classList.add('is-active');
      }

      if (zone.box) {
        btn.style.left = `${zone.box.x}%`;
        btn.style.top = `${zone.box.y}%`;
        btn.style.width = `${zone.box.w}%`;
        btn.style.height = `${zone.box.h}%`;
      }

      btn.addEventListener('click', (e) => {
        if (Date.now() < state.swipeSuppressUntil) {
          e.preventDefault();
          return;
        }
        unlockSpeechAudio();
        selectAndPlayZone(idx);
      });

      dom.pdfOverlayLayer.appendChild(btn);
    });
  }

  /**
   * オーバーレイ上のハイライト状態のみを更新する（DOM再生成を避けてフォーカス維持）
   */
  function updateZoneHighlight() {
    const buttons = dom.pdfOverlayLayer.querySelectorAll('.pdf-zone-btn');
    buttons.forEach((btn) => {
      const idx = Number(btn.dataset.zoneIndex);
      const isActive = idx === state.zoneIndex;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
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
      // 句読点・引用符・記号のみの断片は読み上げない
      if (
        !cleaned ||
        /^[、。,.!?"'‘’“”*():;\-—–\[\]<>＜＞【】※\s]+$/.test(cleaned)
      ) {
        return;
      }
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
   * 再生状態バッジと「一時停止 / 再開」ボタンの表示を同期する
   */
  function updateSpeechUI() {
    if (state.isPaused) {
      dom.speechStatusBadge.textContent = '一時停止';
      dom.speechStatusBadge.className =
        'rounded bg-amber-600 px-1.5 py-0.5 text-[10px] sm:text-xs font-bold text-white';

      dom.btnPauseResume.textContent = '▶ 再開';
      dom.btnPauseResume.className =
        'whitespace-nowrap rounded-lg border border-emerald-400/70 bg-emerald-700 px-0.5 py-2 sm:px-3 text-[10px] sm:text-sm font-bold text-white transition hover:bg-emerald-600 focus:outline-none focus:ring-2 focus:ring-amber-400';
      return;
    }

    dom.btnPauseResume.textContent = '⏸ 一時停止';
    dom.btnPauseResume.className =
      'whitespace-nowrap rounded-lg border border-amber-500/70 bg-amber-700 px-0.5 py-2 sm:px-3 text-[10px] sm:text-sm font-bold text-white transition hover:bg-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-400';

    if (state.isPreparing) {
      dom.speechStatusBadge.textContent = '準備中...';
      dom.speechStatusBadge.className =
        'rounded bg-sky-800 px-1.5 py-0.5 text-[10px] sm:text-xs font-bold text-sky-100';
    } else if (state.isSpeaking) {
      dom.speechStatusBadge.textContent = '再生中';
      dom.speechStatusBadge.className =
        'rounded bg-emerald-700 px-1.5 py-0.5 text-[10px] sm:text-xs font-bold text-white';
    } else {
      dom.speechStatusBadge.textContent = '待機中';
      dom.speechStatusBadge.className =
        'rounded bg-slate-700 px-1.5 py-0.5 text-[10px] sm:text-xs font-bold text-slate-200';
    }
  }

  /**
   * 読み上げおよび待機タイマーを完全に停止する
   */
  function stopSpeech() {
    state.speechSessionId += 1;
    state.isPreparing = false;
    state.isSpeaking = false;
    state.isPaused = false;
    state.segments = [];
    state.currentSegmentIndex = 0;

    if (state.speechDelayTimer) {
      clearTimeout(state.speechDelayTimer);
      state.speechDelayTimer = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    updateSpeechUI();
  }

  /**
   * 現在のセッションおよびセグメント位置から日英混在の連続読み上げを行う
   */
  function speakFromCurrentSegment(sessionId) {
    if (sessionId !== state.speechSessionId || state.isPaused) return;

    if (state.currentSegmentIndex >= state.segments.length) {
      state.isPreparing = false;
      state.isSpeaking = false;
      state.isPaused = false;
      state.segments = [];
      state.currentSegmentIndex = 0;
      updateSpeechUI();
      return;
    }

    const idx = state.currentSegmentIndex;
    const prevSeg = idx > 0 ? state.segments[idx - 1] : null;
    const seg = state.segments[idx];

    // 直前セグメントが存在し、かつ日本語→英語へ切り替わるときのみ 1 秒の無音ポーズを入れる
    const needsEnglishDelay = Boolean(prevSeg && !prevSeg.isEnglish && seg.isEnglish);

    const startUtterance = () => {
      if (sessionId !== state.speechSessionId || state.isPaused) return;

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

      const handleDone = () => {
        // 一時停止（cancel）または別セッション切替時はインデックスを進めない
        if (sessionId !== state.speechSessionId || state.isPaused) return;
        state.currentSegmentIndex += 1;
        speakFromCurrentSegment(sessionId);
      };

      utterance.onend = handleDone;
      utterance.onerror = handleDone;

      window.speechSynthesis.speak(utterance);
    };

    if (needsEnglishDelay) {
      state.speechDelayTimer = window.setTimeout(() => {
        state.speechDelayTimer = null;
        if (sessionId !== state.speechSessionId || state.isPaused) return;
        startUtterance();
      }, JA_TO_EN_PAUSE_MS);
    } else {
      startUtterance();
    }
  }

  /**
   * 指定されたテキストを「1秒無音ディレイ」後に読み上げ開始する
   */
  function speakTextWithDelay(text) {
    if (!text) return;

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

    state.segments = segments;
    state.currentSegmentIndex = 0;
    state.isPreparing = true;
    state.isSpeaking = false;
    state.isPaused = false;
    updateSpeechUI();

    state.speechDelayTimer = window.setTimeout(() => {
      state.speechDelayTimer = null;
      if (sessionId !== state.speechSessionId || state.isPaused) return;
      state.isPreparing = false;
      state.isSpeaking = true;
      updateSpeechUI();
      speakFromCurrentSegment(sessionId);
    }, INITIAL_SPEECH_DELAY_MS);
  }

  /**
   * 読み上げの一時停止／再開を切り替える（セグメント記憶方式でiOS Safariに対応）
   */
  function togglePauseResume() {
    if (!('speechSynthesis' in window)) {
      playCurrentOrFirstZone();
      return;
    }

    if (state.isPaused) {
      state.isPaused = false;
      if (state.segments.length > 0 && state.currentSegmentIndex < state.segments.length) {
        state.isPreparing = false;
        state.isSpeaking = true;
        updateSpeechUI();
        speakFromCurrentSegment(state.speechSessionId);
      } else {
        playCurrentOrFirstZone();
      }
      return;
    }

    if (state.isPreparing || state.isSpeaking) {
      if (state.speechDelayTimer) {
        clearTimeout(state.speechDelayTimer);
        state.speechDelayTimer = null;
      }
      if (state.isPreparing) {
        // 開始前1秒ディレイ中の停止は先頭セグメントから再開できるようにする
        state.currentSegmentIndex = 0;
      }
      state.isPaused = true;
      state.isPreparing = false;
      state.isSpeaking = false;
      // cancel() による onerror/onend がインデックスを進めないよう isPaused=true の後で実行
      window.speechSynthesis.cancel();
      updateSpeechUI();
      return;
    }

    // 停止中（待機中）に押した場合は現在領域を再生
    playCurrentOrFirstZone();
  }

  /**
   * 現在ページの指定インデックスのゾーンを選択・ハイライトし、1秒後に読み上げる
   */
  function selectAndPlayZone(zoneIndex) {
    const page = getCurrentPage();
    if (!page || !Array.isArray(page.zones) || page.zones.length === 0) return;
    if (zoneIndex < 0 || zoneIndex >= page.zones.length) return;

    state.zoneIndex = zoneIndex;
    updateZoneHighlight();

    const zone = page.zones[zoneIndex];
    announce(zone.label || '');
    speakTextWithDelay(zone.speechText);
  }

  /**
   * 現在選択中の領域を再生（未選択時は現在ページの先頭領域を選択して再生）
   */
  function playCurrentOrFirstZone() {
    const page = getCurrentPage();
    if (!page || !Array.isArray(page.zones) || page.zones.length === 0) return;

    const targetIndex = state.zoneIndex >= 0 ? state.zoneIndex : 0;
    selectAndPlayZone(targetIndex);
  }

  /**
   * 次の問題（領域）へ移動し、1秒後に読み上げる
   */
  function nextZone() {
    const page = getCurrentPage();
    if (!page || !Array.isArray(page.zones)) return;

    // 未選択状態から「次の問題」を実行した場合は現在ページの先頭領域を選択して再生
    if (state.zoneIndex < 0) {
      if (page.zones.length > 0) {
        selectAndPlayZone(0);
      }
      return;
    }

    if (state.zoneIndex < page.zones.length - 1) {
      selectAndPlayZone(state.zoneIndex + 1);
      return;
    }

    if (state.pageIndex < state.examData.pages.length - 1) {
      stopSpeech();
      state.pageIndex += 1;
      state.zoneIndex = 0;
      renderExamState();
      const nextPageObj = getCurrentPage();
      if (nextPageObj && nextPageObj.zones.length > 0) {
        const zone = nextPageObj.zones[0];
        announce(`ページ ${nextPageObj.pageNumber}。${zone.label || ''}`);
        speakTextWithDelay(zone.speechText);
      }
      return;
    }

    showNavToast('最後の問題です');
    announce('最後の問題です。');
  }

  /**
   * 前の問題（領域）へ移動し、1秒後に読み上げる
   */
  function prevZone() {
    const page = getCurrentPage();
    if (!page || !Array.isArray(page.zones)) return;

    // 未選択状態から「前の問題」を実行した場合：前ページがあれば前ページ末尾、1ページ目なら先頭を選択
    if (state.zoneIndex < 0) {
      if (state.pageIndex > 0) {
        stopSpeech();
        state.pageIndex -= 1;
        const prevPageObj = getCurrentPage();
        if (prevPageObj && prevPageObj.zones.length > 0) {
          state.zoneIndex = prevPageObj.zones.length - 1;
          renderExamState();
          const zone = prevPageObj.zones[state.zoneIndex];
          announce(`ページ ${prevPageObj.pageNumber}。${zone.label || ''}`);
          speakTextWithDelay(zone.speechText);
        }
      } else if (page.zones.length > 0) {
        selectAndPlayZone(0);
      }
      return;
    }

    if (state.zoneIndex > 0) {
      selectAndPlayZone(state.zoneIndex - 1);
      return;
    }

    if (state.pageIndex > 0) {
      stopSpeech();
      state.pageIndex -= 1;
      const prevPageObj = getCurrentPage();
      if (prevPageObj && prevPageObj.zones.length > 0) {
        state.zoneIndex = prevPageObj.zones.length - 1;
        renderExamState();
        const zone = prevPageObj.zones[state.zoneIndex];
        announce(`ページ ${prevPageObj.pageNumber}。${zone.label || ''}`);
        speakTextWithDelay(zone.speechText);
      }
      return;
    }

    showNavToast('最初の問題です');
    announce('最初の問題です。');
  }

  /**
   * 指定ページへ移動する（ページ移動直後は未選択状態・自動再生なし）
   */
  function goToPage(targetPageIndex) {
    if (!state.examData || !Array.isArray(state.examData.pages)) return;
    const totalPages = state.examData.pages.length;
    if (targetPageIndex < 0 || targetPageIndex >= totalPages) return;

    stopSpeech();
    state.pageIndex = targetPageIndex;
    state.zoneIndex = -1; // 未選択状態（まっさらな紙面表示）
    renderExamState();

    const page = getCurrentPage();
    if (page) {
      announce(`ページ ${page.pageNumber} / ${totalPages}`);
    }
  }

  /**
   * 次のページへ移動する
   */
  function nextPage() {
    if (!state.examData) return;
    if (state.pageIndex >= state.examData.pages.length - 1) {
      showNavToast('最後のページです');
      announce('最後のページです。');
      return;
    }
    goToPage(state.pageIndex + 1);
  }

  /**
   * 前のページへ移動する
   */
  function prevPage() {
    if (!state.examData) return;
    if (state.pageIndex <= 0) {
      showNavToast('最初のページです');
      announce('最初のページです。');
      return;
    }
    goToPage(state.pageIndex - 1);
  }

  /**
   * 科目選択ビューへ戻る（終了）
   */
  function exitToSubjects() {
    stopSpeech();
    state.currentSubject = null;
    state.examData = null;
    state.pageIndex = 0;
    state.zoneIndex = -1;
    state.pdfDoc = null;
    state.renderedPageNumber = null;
    state.renderedStageWidth = 0;

    dom.viewExam.classList.add('hidden');
    dom.viewSubjects.classList.remove('hidden');
    dom.appHeader.classList.remove('hidden');
    document.body.classList.remove('exam-active');
    dom.appMain.className = 'mx-auto max-w-7xl px-4 py-6';

    announce('科目選択画面に戻りました。');
  }

  /**
   * 下部1/4タップ領域のフラッシュ＆ミニトースト表示
   */
  function triggerBottomNavFeedback(btn, label) {
    btn.classList.add('is-pressed');
    window.setTimeout(() => {
      btn.classList.remove('is-pressed');
    }, 300);
    showNavToast(label);
  }

  /**
   * ステージ下部に短時間ミニトーストを表示する
   */
  function showNavToast(message) {
    if (!dom.navToast) return;
    dom.navToast.textContent = message;
    dom.navToast.classList.add('is-visible');
    if (state.toastTimer) {
      clearTimeout(state.toastTimer);
    }
    state.toastTimer = window.setTimeout(() => {
      dom.navToast.classList.remove('is-visible');
      state.toastTimer = null;
    }, 1000);
  }

  /**
   * aria-live 領域へメッセージを送出する
   */
  function announce(message) {
    if (!dom.liveAnnouncer || !message) return;
    dom.liveAnnouncer.textContent = '';
    window.setTimeout(() => {
      dom.liveAnnouncer.textContent = message;
    }, 30);
  }

  /**
   * UIボタン・スワイプ・リサイズ・キーボードイベントを紐付ける
   */
  function bindEvents() {
    dom.speechRateSelect.addEventListener('change', (e) => {
      state.speechRate = parseFloat(e.target.value) || 1.0;
      e.target.blur();
      announce(`読み上げ速度を ${state.speechRate} 倍に変更しました`);
    });

    dom.btnBackSubjects.addEventListener('click', exitToSubjects);
    dom.btnPrevPage.addEventListener('click', () => {
      unlockSpeechAudio();
      prevPage();
    });
    dom.btnNextPage.addEventListener('click', () => {
      unlockSpeechAudio();
      nextPage();
    });

    dom.btnPlay.addEventListener('click', () => {
      unlockSpeechAudio();
      playCurrentOrFirstZone();
    });
    dom.btnPauseResume.addEventListener('click', () => {
      unlockSpeechAudio();
      togglePauseResume();
    });
    dom.btnStop.addEventListener('click', () => {
      stopSpeech();
      announce('読み上げを停止しました。');
    });
    dom.btnPrevZone.addEventListener('click', () => {
      unlockSpeechAudio();
      prevZone();
    });
    dom.btnNextZone.addEventListener('click', () => {
      unlockSpeechAudio();
      nextZone();
    });

    // 下部1/4分割タップ領域
    dom.btnBottomPrev.addEventListener('click', (e) => {
      if (Date.now() < state.swipeSuppressUntil) {
        e.preventDefault();
        return;
      }
      unlockSpeechAudio();
      triggerBottomNavFeedback(dom.btnBottomPrev, '◀ 前の問題');
      prevZone();
    });

    dom.btnBottomNext.addEventListener('click', (e) => {
      if (Date.now() < state.swipeSuppressUntil) {
        e.preventDefault();
        return;
      }
      unlockSpeechAudio();
      triggerBottomNavFeedback(dom.btnBottomNext, '次の問題 ▶');
      nextZone();
    });

    // タッチスワイプ検知（左右スワイプでページ移動）
    let touchStartX = 0;
    let touchStartY = 0;
    let touchTracking = false;

    dom.examStageWrapper.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length !== 1) {
          touchTracking = false;
          return;
        }
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchTracking = true;
      },
      { passive: true }
    );

    dom.examStageWrapper.addEventListener(
      'touchend',
      (e) => {
        if (!touchTracking || e.changedTouches.length !== 1) {
          touchTracking = false;
          return;
        }
        touchTracking = false;
        const touch = e.changedTouches[0];
        const dx = touch.clientX - touchStartX;
        const dy = touch.clientY - touchStartY;

        // 誤爆防止しきい値：横移動 50px 以上かつ縦移動の 1.5 倍超
        if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          state.swipeSuppressUntil = Date.now() + 350;
          if (dx < 0) {
            nextPage();
          } else {
            prevPage();
          }
        }
      },
      { passive: true }
    );

    // ウィンドウリサイズ・画面回転時にステージサイズとRetina描画を更新
    const handleViewportChange = () => {
      if (!state.currentSubject) return;
      if (state.resizeTimer) {
        clearTimeout(state.resizeTimer);
      }
      state.resizeTimer = window.setTimeout(() => {
        state.resizeTimer = null;
        const page = getCurrentPage();
        if (page) {
          renderPdfPage(page.pageNumber, true);
        } else {
          resizePdfStage();
        }
      }, 120);
    };

    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('orientationchange', handleViewportChange);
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
          unlockSpeechAudio();
          selectSubject(state.subjects[index]);
        }
      }
      return;
    }

    // テスト演習画面のショートカット
    if (event.code === 'Space') {
      event.preventDefault();
      unlockSpeechAudio();
      togglePauseResume();
      return;
    }

    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        unlockSpeechAudio();
        prevPage();
        break;
      case 'ArrowRight':
        event.preventDefault();
        unlockSpeechAudio();
        nextPage();
        break;
      case 'ArrowUp':
        event.preventDefault();
        unlockSpeechAudio();
        prevZone();
        break;
      case 'ArrowDown':
        event.preventDefault();
        unlockSpeechAudio();
        nextZone();
        break;
      case 'r':
      case 'R':
        event.preventDefault();
        unlockSpeechAudio();
        playCurrentOrFirstZone();
        break;
      case 'Enter':
        // ボタンにフォーカスがある場合はネイティブのクリック動作に委ねる
        if (tagName !== 'BUTTON') {
          event.preventDefault();
          unlockSpeechAudio();
          playCurrentOrFirstZone();
        }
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
