/**
 * Main UI Controller for Chess.com-style Web Chess Application.
 * Handles board rendering, click & drag-and-drop, promotions, timers,
 * move history navigation, bot integration, and audio feedback.
 */
(function () {
  'use strict';

  const { ChessEngine, FILES, RANKS } = window.ChessEngineLib;
  const { getPieceSVG, PIECE_NAMES_KK } = window.ChessPieces;
  const { chooseBestMove, evaluatePositionInPawns } = window.ChessAI;
  const { ChessAudio } = window.ChessAudio ? { ChessAudio: window.ChessAudio } : {};

  // DOM References
  const el = {
    chessboard: document.getElementById('chessboard'),
    boardWrapper: document.getElementById('boardWrapper'),
    dragGhost: document.getElementById('dragGhost'),
    promotionOverlay: document.getElementById('promotionOverlay'),
    promotionMenu: document.getElementById('promotionMenu'),

    statusDot: document.getElementById('statusDot'),
    statusText: document.getElementById('statusText'),

    evalToggleBtn: document.getElementById('evalToggleBtn'),
    evalBarWrap: document.getElementById('evalBarWrap'),
    evalBar: document.getElementById('evalBar'),
    evalFillWhite: document.getElementById('evalFillWhite'),
    evalScore: document.getElementById('evalScore'),

    soundToggleBtn: document.getElementById('soundToggleBtn'),
    soundOnIcon: document.getElementById('soundOnIcon'),
    soundOffIcon: document.getElementById('soundOffIcon'),
    headerFlipBtn: document.getElementById('headerFlipBtn'),

    topAvatar: document.getElementById('topAvatar'),
    topPlayerName: document.getElementById('topPlayerName'),
    topPlayerTag: document.getElementById('topPlayerTag'),
    topCaptured: document.getElementById('topCaptured'),
    topMaterialAdv: document.getElementById('topMaterialAdv'),
    topClock: document.getElementById('topClock'),

    bottomAvatar: document.getElementById('bottomAvatar'),
    bottomPlayerName: document.getElementById('bottomPlayerName'),
    bottomPlayerTag: document.getElementById('bottomPlayerTag'),
    bottomCaptured: document.getElementById('bottomCaptured'),
    bottomMaterialAdv: document.getElementById('bottomMaterialAdv'),
    bottomClock: document.getElementById('bottomClock'),

    modeSelector: document.getElementById('modeSelector'),
    botSettings: document.getElementById('botSettings'),
    difficultySelector: document.getElementById('difficultySelector'),
    sideSelector: document.getElementById('sideSelector'),
    timeSelector: document.getElementById('timeSelector'),

    newGameBtn: document.getElementById('newGameBtn'),
    undoBtn: document.getElementById('undoBtn'),
    flipBtn: document.getElementById('flipBtn'),
    resignBtn: document.getElementById('resignBtn'),

    moveCounter: document.getElementById('moveCounter'),
    reviewBanner: document.getElementById('reviewBanner'),
    returnLiveBtn: document.getElementById('returnLiveBtn'),
    moveListScroll: document.getElementById('moveListScroll'),
    moveListEmpty: document.getElementById('moveListEmpty'),
    moveListGrid: document.getElementById('moveListGrid'),

    navFirstBtn: document.getElementById('navFirstBtn'),
    navPrevBtn: document.getElementById('navPrevBtn'),
    navNextBtn: document.getElementById('navNextBtn'),
    navLastBtn: document.getElementById('navLastBtn'),

    gameOverModal: document.getElementById('gameOverModal'),
    modalBanner: document.getElementById('modalBanner'),
    modalTrophy: document.getElementById('modalTrophy'),
    modalTitle: document.getElementById('modalTitle'),
    modalSubtitle: document.getElementById('modalSubtitle'),
    modalModeStat: document.getElementById('modalModeStat'),
    modalMovesStat: document.getElementById('modalMovesStat'),
    modalNewGameBtn: document.getElementById('modalNewGameBtn'),
    modalInspectBtn: document.getElementById('modalInspectBtn')
  };

  const DIFFICULTY_LABELS = {
    easy: 'Жеңіл',
    medium: 'Орташа',
    hard: 'Қиын'
  };

  // Application State
  const engine = new ChessEngine();
  const audio = new ChessAudio();

  const settings = {
    mode: '2p', // '2p' | 'bot'
    difficulty: 'medium', // 'easy' | 'medium' | 'hard'
    sidePreference: 'w', // 'w' | 'b' | 'random'
    minutes: 5, // 3 | 5 | 10 | 0
    showEval: false
  };

  let humanColor = 'w';
  let flipped = false;
  let selectedSquare = null; // { row, col }
  let legalTargets = []; // moves from selectedSquare
  let pendingPromotion = null; // { fromRow, fromCol, toRow, toCol, color }
  let viewPly = null; // null = live, 0..history.length-1 = historical snapshot
  let lastPlacedSquare = null; // { row, col } for pop animation

  let gameId = 0;
  let botTimeoutId = null;
  let botThinking = false;

  // Timers
  let whiteTimeMs = 5 * 60 * 1000;
  let blackTimeMs = 5 * 60 * 1000;
  let lastTickTs = null;
  let timerIntervalId = null;
  let lastLowTickSecond = { w: null, b: null };

  // Drag-and-drop state
  let dragState = null;

  function isBotTurn() {
    return settings.mode === 'bot' && !engine.gameOver.over && engine.turn !== humanColor;
  }

  function clearBotTimer() {
    if (botTimeoutId !== null) {
      clearTimeout(botTimeoutId);
      botTimeoutId = null;
    }
    botThinking = false;
  }

  function stopClockInterval() {
    if (timerIntervalId !== null) {
      clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
    lastTickTs = null;
  }

  function startClockInterval() {
    stopClockInterval();
    if (settings.minutes === 0 || engine.gameOver.over) return;

    lastTickTs = performance.now();
    timerIntervalId = setInterval(() => {
      if (engine.gameOver.over || settings.minutes === 0) {
        stopClockInterval();
        return;
      }

      const now = performance.now();
      const delta = Math.max(0, now - lastTickTs);
      lastTickTs = now;

      if (engine.turn === 'w') {
        whiteTimeMs = Math.max(0, whiteTimeMs - delta);
        checkLowTimeBeep('w', whiteTimeMs);
        if (whiteTimeMs <= 0) {
          handleTimeout('w');
          return;
        }
      } else {
        blackTimeMs = Math.max(0, blackTimeMs - delta);
        checkLowTimeBeep('b', blackTimeMs);
        if (blackTimeMs <= 0) {
          handleTimeout('b');
          return;
        }
      }

      renderClocks();
    }, 100);
  }

  function checkLowTimeBeep(color, ms) {
    if (ms > 0 && ms < 10000) {
      const sec = Math.ceil(ms / 1000);
      if (lastLowTickSecond[color] !== sec) {
        lastLowTickSecond[color] = sec;
        // Only tick for human side (or both in 2p)
        if (settings.mode === '2p' || color === humanColor) {
          audio.playLowTime();
        }
      }
    }
  }

  function handleTimeout(loserColor) {
    stopClockInterval();
    clearBotTimer();
    pendingPromotion = null;
    el.promotionOverlay.classList.add('hidden');
    engine.declareTimeout(loserColor);
    renderAll();
    playGameEndSound();
    showGameOverModal();
  }

  function formatClock(ms) {
    if (settings.minutes === 0) return '∞';
    if (ms <= 0) return '00:00';
    if (ms < 20000) {
      const tenths = Math.floor((ms % 1000) / 100);
      const secs = Math.floor(ms / 1000);
      return `${String(secs).padStart(2, '0')}.${tenths}`;
    }
    const totalSecs = Math.ceil(ms / 1000);
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function startNewGame() {
    gameId += 1;
    clearBotTimer();
    stopClockInterval();

    engine.reset();
    selectedSquare = null;
    legalTargets = [];
    pendingPromotion = null;
    viewPly = null;
    lastPlacedSquare = null;
    dragState = null;
    el.dragGhost.classList.add('hidden');
    el.promotionOverlay.classList.add('hidden');
    el.gameOverModal.classList.add('hidden');

    if (settings.mode === 'bot') {
      if (settings.sidePreference === 'random') {
        humanColor = Math.random() < 0.5 ? 'w' : 'b';
      } else {
        humanColor = settings.sidePreference;
      }
      flipped = humanColor === 'b';
    } else {
      humanColor = 'w';
      flipped = false;
    }

    const initialMs = settings.minutes * 60 * 1000;
    whiteTimeMs = initialMs;
    blackTimeMs = initialMs;
    lastLowTickSecond = { w: null, b: null };

    renderAll();
    startClockInterval();
    maybeTriggerBotMove();
  }

  function maybeTriggerBotMove() {
    if (!isBotTurn()) return;

    const currentId = gameId;
    botThinking = true;
    renderStatus();

    botTimeoutId = setTimeout(() => {
      botTimeoutId = null;
      if (currentId !== gameId || engine.gameOver.over || !isBotTurn()) {
        botThinking = false;
        renderStatus();
        return;
      }

      const best = chooseBestMove(engine, settings.difficulty);
      botThinking = false;

      if (!best) {
        renderAll();
        return;
      }

      executeMove(best.fromRow, best.fromCol, best.toRow, best.toCol, best.promotion);
    }, 340);
  }

  function attemptMove(fromRow, fromCol, toRow, toCol) {
    if (viewPly !== null || engine.gameOver.over || isBotTurn()) return false;

    const matching = legalTargets.filter((m) => m.toRow === toRow && m.toCol === toCol);
    if (matching.length === 0) return false;

    // Check if this move is a pawn promotion (4 choices)
    if (matching.some((m) => m.promotion)) {
      openPromotionMenu(fromRow, fromCol, toRow, toCol, engine.turn);
      return true;
    }

    return executeMove(fromRow, fromCol, toRow, toCol, null);
  }

  function executeMove(fromRow, fromCol, toRow, toCol, promotion = null) {
    // Flush elapsed delta for current player's turn before recording clock snapshot
    if (lastTickTs !== null && settings.minutes > 0 && !engine.gameOver.over) {
      const now = performance.now();
      const delta = Math.max(0, now - lastTickTs);
      lastTickTs = now;
      if (engine.turn === 'w') {
        whiteTimeMs = Math.max(0, whiteTimeMs - delta);
      } else {
        blackTimeMs = Math.max(0, blackTimeMs - delta);
      }
    }

    const clockBefore = { whiteTimeMs, blackTimeMs };
    const record = engine.makeMove(fromRow, fromCol, toRow, toCol, promotion, clockBefore);
    if (!record) return false;

    selectedSquare = null;
    legalTargets = [];
    pendingPromotion = null;
    viewPly = null;
    lastPlacedSquare = { row: toRow, col: toCol };
    el.promotionOverlay.classList.add('hidden');

    // Play appropriate synthesized Web Audio effect
    if (engine.gameOver.over) {
      stopClockInterval();
      playMoveSound(record);
      setTimeout(() => playGameEndSound(), 180);
    } else {
      playMoveSound(record);
      lastTickTs = performance.now();
    }

    renderAll();

    if (engine.gameOver.over) {
      setTimeout(() => {
        if (engine.gameOver.over) showGameOverModal();
      }, 280);
    } else {
      maybeTriggerBotMove();
    }

    return true;
  }

  function playMoveSound(record) {
    if (record.isCheckmate || record.isCheck) {
      audio.playCheck();
    } else if (record.move.promotion) {
      audio.playPromote();
    } else if (record.move.isCastle) {
      audio.playCastle();
    } else if (record.move.captured) {
      audio.playCapture();
    } else {
      audio.playMove();
    }
  }

  function playGameEndSound() {
    if (!engine.gameOver.over) return;
    if (engine.gameOver.result === 'draw') {
      audio.playGameEnd('draw');
    } else if (settings.mode === 'bot') {
      audio.playGameEnd(engine.gameOver.result === humanColor ? 'win' : 'lose');
    } else {
      audio.playGameEnd('win');
    }
  }

  function openPromotionMenu(fromRow, fromCol, toRow, toCol, color) {
    pendingPromotion = { fromRow, fromCol, toRow, toCol, color };

    const displayCol = flipped ? 7 - toCol : toCol;
    const displayRow = flipped ? 7 - toRow : toRow;
    const stackUp = displayRow === 7;

    el.promotionMenu.innerHTML = '';
    el.promotionMenu.style.left = `${displayCol * 12.5}%`;
    if (stackUp) {
      el.promotionMenu.style.top = 'auto';
      el.promotionMenu.style.bottom = '0';
      el.promotionMenu.style.flexDirection = 'column-reverse';
    } else {
      el.promotionMenu.style.top = '0';
      el.promotionMenu.style.bottom = 'auto';
      el.promotionMenu.style.flexDirection = 'column';
    }

    const choices = ['Q', 'N', 'R', 'B'];
    choices.forEach((pieceType) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'promo-choice';
      btn.title = PIECE_NAMES_KK[pieceType] || pieceType;
      btn.innerHTML = getPieceSVG(color + pieceType);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!pendingPromotion) return;
        const p = pendingPromotion;
        executeMove(p.fromRow, p.fromCol, p.toRow, p.toCol, pieceType);
      });
      el.promotionMenu.appendChild(btn);
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'promo-cancel';
    cancelBtn.textContent = 'Бас тарту';
    cancelBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      cancelPromotion();
    });
    el.promotionMenu.appendChild(cancelBtn);

    el.promotionOverlay.classList.remove('hidden');
  }

  function cancelPromotion() {
    pendingPromotion = null;
    selectedSquare = null;
    legalTargets = [];
    el.promotionOverlay.classList.add('hidden');
    renderBoard();
  }

  function canUndo() {
    if (engine.history.length === 0) return false;
    if (settings.mode === 'bot' && humanColor === 'b' && engine.history.length <= 1) {
      return false;
    }
    return true;
  }

  function undoLastMove() {
    if (!canUndo()) return;

    clearBotTimer();
    pendingPromotion = null;
    el.promotionOverlay.classList.add('hidden');
    el.gameOverModal.classList.add('hidden');
    selectedSquare = null;
    legalTargets = [];
    viewPly = null;
    lastPlacedSquare = null;

    let popped = null;
    if (settings.mode === 'bot') {
      // If it's human's turn (bot just moved or game ended on bot move), undo 2 plies
      if (engine.turn === humanColor && engine.history.length >= 2) {
        engine.undo();
        popped = engine.undo();
      } else {
        popped = engine.undo();
      }
    } else {
      popped = engine.undo();
    }

    if (popped && popped.clockBefore && settings.minutes > 0) {
      whiteTimeMs = popped.clockBefore.whiteTimeMs;
      blackTimeMs = popped.clockBefore.blackTimeMs;
      lastLowTickSecond = { w: null, b: null };
    }

    if (!engine.gameOver.over && settings.minutes > 0) {
      startClockInterval();
    }

    audio.playMove();
    renderAll();
  }

  function flipBoard() {
    flipped = !flipped;
    if (pendingPromotion) {
      const p = pendingPromotion;
      openPromotionMenu(p.fromRow, p.fromCol, p.toRow, p.toCol, p.color);
    }
    renderAll();
  }

  function resignGame() {
    if (engine.gameOver.over || engine.history.length === 0) return;

    clearBotTimer();
    stopClockInterval();
    pendingPromotion = null;
    el.promotionOverlay.classList.add('hidden');

    const loser = settings.mode === 'bot' ? humanColor : engine.turn;
    engine.declareResignation(loser);
    renderAll();
    playGameEndSound();
    showGameOverModal();
  }

  function getDisplayedSnapshot() {
    if (viewPly === null) {
      return {
        board: engine.board,
        turn: engine.turn,
        captured: engine.captured,
        lastMove: engine.history.length > 0 ? engine.history[engine.history.length - 1].move : null,
        isLive: true
      };
    }

    if (viewPly === 0) {
      return {
        board: engine.history[0].prevState.board,
        turn: 'w',
        captured: { w: [], b: [] },
        lastMove: null,
        isLive: false
      };
    }

    const entry = engine.history[viewPly - 1];
    return {
      board: entry.afterState.board,
      turn: entry.afterState.turn,
      captured: entry.afterState.captured,
      lastMove: entry.move,
      isLive: false
    };
  }

  function renderAll() {
    renderBoard();
    renderPlayerBars();
    renderClocks();
    renderStatus();
    renderMoveHistory();
    renderEvalBar();
    updateActionButtons();
  }

  function renderBoard() {
    const snap = getDisplayedSnapshot();
    const board = snap.board;
    const lastMove = snap.lastMove;
    const inCheckKing = engine.isInCheck(snap.turn, board) ? engine.findKing(snap.turn, board) : null;

    // Group legal destination targets by square for fast lookup
    const targetMap = new Map();
    if (snap.isLive) {
      for (const m of legalTargets) {
        const key = `${m.toRow},${m.toCol}`;
        if (!targetMap.has(key)) {
          targetMap.set(key, Boolean(m.captured || m.isEnPassant));
        }
      }
    }

    const fragment = document.createDocumentFragment();

    for (let vr = 0; vr < 8; vr++) {
      for (let vc = 0; vc < 8; vc++) {
        const r = flipped ? 7 - vr : vr;
        const c = flipped ? 7 - vc : vc;

        const sq = document.createElement('div');
        const isLight = (r + c) % 2 === 0;
        sq.className = `square ${isLight ? 'light' : 'dark'}`;
        sq.dataset.row = String(r);
        sq.dataset.col = String(c);
        sq.setAttribute('role', 'gridcell');

        // Last move highlight (yellow)
        if (
          lastMove &&
          ((lastMove.fromRow === r && lastMove.fromCol === c) ||
            (lastMove.toRow === r && lastMove.toCol === c))
        ) {
          sq.classList.add('last-move');
        }

        // Selected square
        if (snap.isLive && selectedSquare && selectedSquare.row === r && selectedSquare.col === c) {
          sq.classList.add('selected');
        }

        // King in check
        if (inCheckKing && inCheckKing.row === r && inCheckKing.col === c) {
          sq.classList.add('in-check');
        }

        // Edge coordinates (Chess.com style inside left column & bottom row)
        if (vc === 0) {
          const rankLabel = document.createElement('span');
          rankLabel.className = 'coord-rank';
          rankLabel.textContent = RANKS[r];
          sq.appendChild(rankLabel);
        }
        if (vr === 7) {
          const fileLabel = document.createElement('span');
          fileLabel.className = 'coord-file';
          fileLabel.textContent = FILES[c];
          sq.appendChild(fileLabel);
        }

        // Piece
        const piece = board[r][c];
        if (piece) {
          const pieceNode = document.createElement('div');
          pieceNode.className = 'piece-node';
          if (lastPlacedSquare && lastPlacedSquare.row === r && lastPlacedSquare.col === c) {
            pieceNode.classList.add('pop-in');
          }
          pieceNode.innerHTML = getPieceSVG(piece);
          sq.appendChild(pieceNode);
        }

        // Legal move dot or capture ring
        const key = `${r},${c}`;
        if (targetMap.has(key)) {
          const isCapture = targetMap.get(key);
          const indicator = document.createElement('span');
          indicator.className = isCapture ? 'capture-ring' : 'move-dot';
          sq.appendChild(indicator);
        }

        fragment.appendChild(sq);
      }
    }

    el.chessboard.innerHTML = '';
    el.chessboard.appendChild(fragment);
    lastPlacedSquare = null;
  }

  function getPlayerProfile(color) {
    if (settings.mode === 'bot') {
      if (color === humanColor) {
        return {
          name: color === 'w' ? 'Сіз (Ақтар)' : 'Сіз (Қаралар)',
          tag: 'Сіз',
          isBot: false
        };
      }
      return {
        name: `Бот (${DIFFICULTY_LABELS[settings.difficulty]})`,
        tag: 'AI',
        isBot: true
      };
    }

    return {
      name: color === 'w' ? 'Ақтар' : 'Қаралар',
      tag: null,
      isBot: false
    };
  }

  function renderAvatarIcon(color, isBot) {
    if (isBot) {
      return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3" y="8" width="18" height="12" rx="3"/>
        <path d="M12 2v6"/>
        <circle cx="9" cy="14" r="1.3" fill="currentColor"/>
        <circle cx="15" cy="14" r="1.3" fill="currentColor"/>
      </svg>`;
    }
    return `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
      <path d="M12 12a4.5 4.5 0 1 0-4.5-4.5A4.5 4.5 0 0 0 12 12zm0 2c-4.42 0-8 2.24-8 5v1h16v-1c0-2.76-3.58-5-8-5z"/>
    </svg>`;
  }

  function renderPlayerBars() {
    const snap = getDisplayedSnapshot();
    const topColor = flipped ? 'w' : 'b';
    const bottomColor = flipped ? 'b' : 'w';
    const matInfo = engine.getMaterialInfo(snap.board);

    renderSingleBar('top', topColor, snap.captured[topColor], matInfo.diff);
    renderSingleBar('bottom', bottomColor, snap.captured[bottomColor], matInfo.diff);
  }

  function renderSingleBar(position, color, capturedList, materialDiff) {
    const profile = getPlayerProfile(color);
    const avatarEl = position === 'top' ? el.topAvatar : el.bottomAvatar;
    const nameEl = position === 'top' ? el.topPlayerName : el.bottomPlayerName;
    const tagEl = position === 'top' ? el.topPlayerTag : el.bottomPlayerTag;
    const capEl = position === 'top' ? el.topCaptured : el.bottomCaptured;
    const advEl = position === 'top' ? el.topMaterialAdv : el.bottomMaterialAdv;

    avatarEl.className = `player-avatar ${color === 'w' ? 'white-avatar' : 'black-avatar'}`;
    avatarEl.innerHTML = renderAvatarIcon(color, profile.isBot);
    nameEl.textContent = profile.name;

    if (profile.tag) {
      tagEl.textContent = profile.tag;
      tagEl.className = `player-tag ${profile.isBot ? 'bot-tag' : ''}`;
    } else {
      tagEl.className = 'player-tag hidden';
    }

    capEl.innerHTML = '';
    for (const p of capturedList) {
      const span = document.createElement('span');
      span.className = 'captured-mini';
      span.innerHTML = getPieceSVG(p);
      capEl.appendChild(span);
    }

    const advantage = color === 'w' ? materialDiff : -materialDiff;
    if (advantage > 0) {
      advEl.textContent = `+${advantage}`;
      advEl.classList.remove('hidden');
    } else {
      advEl.classList.add('hidden');
    }
  }

  function renderClocks() {
    const topColor = flipped ? 'w' : 'b';
    const bottomColor = flipped ? 'b' : 'w';

    applyClockStyle(el.topClock, topColor, topColor === 'w' ? whiteTimeMs : blackTimeMs);
    applyClockStyle(el.bottomClock, bottomColor, bottomColor === 'w' ? whiteTimeMs : blackTimeMs);
  }

  function applyClockStyle(clockEl, color, ms) {
    clockEl.textContent = formatClock(ms);
    clockEl.classList.remove('active-white', 'active-black', 'low-time', 'unlimited');

    if (settings.minutes === 0) {
      clockEl.classList.add('unlimited');
      return;
    }

    if (!engine.gameOver.over && engine.turn === color) {
      clockEl.classList.add(color === 'w' ? 'active-white' : 'active-black');
      if (ms > 0 && ms < 20000) {
        clockEl.classList.add('low-time');
      }
    }
  }

  function renderStatus() {
    el.statusDot.className = 'status-dot';

    if (engine.gameOver.over) {
      el.statusText.textContent = engine.gameOver.reasonText;
      if (engine.gameOver.result === 'b') el.statusDot.classList.add('turn-b');
      if (engine.gameOver.reasonCode === 'checkmate') el.statusDot.classList.add('check');
      return;
    }

    if (botThinking) {
      el.statusDot.classList.add('thinking');
      el.statusText.textContent = 'Бот ойлануда...';
      return;
    }

    const inCheck = engine.isInCheck(engine.turn);
    if (engine.turn === 'b') el.statusDot.classList.add('turn-b');
    if (inCheck) el.statusDot.classList.add('check');

    const turnLabel = engine.turn === 'w' ? 'Ақтардың жүрісі' : 'Қаралардың жүрісі';
    el.statusText.textContent = inCheck ? `${turnLabel} — Шах!` : turnLabel;
  }

  function renderMoveHistory() {
    const history = engine.history;
    const totalFullMoves = Math.ceil(history.length / 2);
    el.moveCounter.textContent = `${history.length} жартылай жүріс`;

    if (history.length === 0) {
      el.moveListEmpty.classList.remove('hidden');
      el.moveListGrid.innerHTML = '';
      el.reviewBanner.classList.add('hidden');
    } else {
      el.moveListEmpty.classList.add('hidden');
      if (viewPly !== null) {
        el.reviewBanner.classList.remove('hidden');
      } else {
        el.reviewBanner.classList.add('hidden');
      }

      const activePly = viewPly === null ? history.length : viewPly;
      const frag = document.createDocumentFragment();

      for (let i = 0; i < history.length; i += 2) {
        const moveNum = i / 2 + 1;
        const row = document.createElement('div');
        row.className = 'move-row';

        const numSpan = document.createElement('span');
        numSpan.className = 'move-num';
        numSpan.textContent = `${moveNum}.`;
        row.appendChild(numSpan);

        const whiteBtn = document.createElement('button');
        whiteBtn.type = 'button';
        whiteBtn.className = 'move-cell';
        if (activePly === i + 1) whiteBtn.classList.add('active-ply');
        whiteBtn.textContent = history[i].san;
        whiteBtn.addEventListener('click', () => jumpToPly(i + 1));
        row.appendChild(whiteBtn);

        if (i + 1 < history.length) {
          const blackBtn = document.createElement('button');
          blackBtn.type = 'button';
          blackBtn.className = 'move-cell';
          if (activePly === i + 2) blackBtn.classList.add('active-ply');
          blackBtn.textContent = history[i + 1].san;
          blackBtn.addEventListener('click', () => jumpToPly(i + 2));
          row.appendChild(blackBtn);
        } else {
          const spacer = document.createElement('span');
          row.appendChild(spacer);
        }

        frag.appendChild(row);
      }

      el.moveListGrid.innerHTML = '';
      el.moveListGrid.appendChild(frag);

      if (viewPly === null) {
        el.moveListScroll.scrollTop = el.moveListScroll.scrollHeight;
      }
    }

    // Update history nav buttons
    const currentPly = viewPly === null ? history.length : viewPly;
    el.navFirstBtn.disabled = history.length === 0 || currentPly === 0;
    el.navPrevBtn.disabled = history.length === 0 || currentPly === 0;
    el.navNextBtn.disabled = history.length === 0 || viewPly === null;
    el.navLastBtn.disabled = history.length === 0 || viewPly === null;
  }

  function jumpToPly(ply) {
    if (engine.history.length === 0) return;
    if (ply >= engine.history.length) {
      viewPly = null;
    } else if (ply <= 0) {
      viewPly = 0;
    } else {
      viewPly = ply;
    }
    selectedSquare = null;
    legalTargets = [];
    renderBoard();
    renderPlayerBars();
    renderMoveHistory();
  }

  function renderEvalBar() {
    if (!settings.showEval) {
      el.evalBarWrap.classList.add('hidden');
      return;
    }
    el.evalBarWrap.classList.remove('hidden');
    el.evalBar.classList.toggle('flipped', flipped);

    const { pawns, text } = evaluatePositionInPawns(engine);
    // Sigmoid mapping of centipawn advantage to 5%..95% bar height
    const clamped = Math.max(-12, Math.min(12, pawns));
    const whitePct =
      pawns >= 90 ? 100 : pawns <= -90 ? 0 : Math.round(50 + 45 * Math.tanh(clamped / 4));

    el.evalFillWhite.style.height = `${whitePct}%`;
    el.evalScore.textContent = text;
  }

  function updateActionButtons() {
    el.undoBtn.disabled = !canUndo();
    el.resignBtn.disabled = engine.gameOver.over || engine.history.length === 0;
  }

  function showGameOverModal() {
    const { result, reasonText } = engine.gameOver;
    const isDraw = result === 'draw';

    el.modalBanner.classList.toggle('draw-banner', isDraw);
    el.modalTrophy.innerHTML = isDraw
      ? `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M8 12h8"/>
          <circle cx="12" cy="12" r="9"/>
        </svg>`
      : `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/>
          <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/>
          <path d="M4 22h16"/>
          <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/>
          <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/>
          <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>
        </svg>`;

    if (isDraw) {
      el.modalTitle.textContent = 'Тең ойын';
    } else if (settings.mode === 'bot') {
      el.modalTitle.textContent = result === humanColor ? 'Сіз жеңдіңіз!' : 'Бот жеңді';
    } else {
      el.modalTitle.textContent = result === 'w' ? 'Ақтар жеңді!' : 'Қаралар жеңді!';
    }

    el.modalSubtitle.textContent = reasonText || '';
    el.modalModeStat.textContent =
      settings.mode === 'bot' ? `Бот (${DIFFICULTY_LABELS[settings.difficulty]})` : 'Екі ойыншы';
    el.modalMovesStat.textContent = `${Math.ceil(engine.history.length / 2)}`;

    el.gameOverModal.classList.remove('hidden');
  }

  // Coordinate mapping from client (x, y) to board (row, col)
  function getSquareFromPoint(clientX, clientY) {
    const rect = el.chessboard.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }

    const vc = Math.min(7, Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * 8)));
    const vr = Math.min(7, Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * 8)));

    return {
      row: flipped ? 7 - vr : vr,
      col: flipped ? 7 - vc : vc,
      squareSize: rect.width / 8
    };
  }

  // Board Pointer Events (Unified Click-to-Move + Drag-and-Drop)
  el.chessboard.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (viewPly !== null || engine.gameOver.over || pendingPromotion || isBotTurn()) return;

    const hit = getSquareFromPoint(e.clientX, e.clientY);
    if (!hit) return;

    const { row, col, squareSize } = hit;

    // 1. If a piece is already selected and clicked square is a legal destination -> move immediately
    if (selectedSquare) {
      const isLegalDest = legalTargets.some((m) => m.toRow === row && m.toCol === col);
      if (isLegalDest) {
        attemptMove(selectedSquare.row, selectedSquare.col, row, col);
        return;
      }
    }

    // 2. If clicked square holds a piece belonging to current turn -> select & arm drag
    const piece = engine.board[row][col];
    if (piece && piece[0] === engine.turn) {
      const wasAlreadySelected =
        selectedSquare && selectedSquare.row === row && selectedSquare.col === col;

      selectedSquare = { row, col };
      legalTargets = engine.getLegalMovesFrom(row, col);

      dragState = {
        fromRow: row,
        fromCol: col,
        piece,
        startX: e.clientX,
        startY: e.clientY,
        squareSize,
        isDragging: false,
        wasAlreadySelected
      };

      renderBoard();
      return;
    }

    // 3. Otherwise clear selection
    if (selectedSquare) {
      selectedSquare = null;
      legalTargets = [];
      renderBoard();
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (!dragState) return;

    if (!dragState.isDragging) {
      const dist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
      if (dist < 5) return;

      dragState.isDragging = true;
      el.dragGhost.innerHTML = getPieceSVG(dragState.piece);
      el.dragGhost.style.width = `${dragState.squareSize * 0.94}px`;
      el.dragGhost.style.height = `${dragState.squareSize * 0.94}px`;
      el.dragGhost.classList.remove('hidden');

      const originSquareEl = el.chessboard.querySelector(
        `.square[data-row="${dragState.fromRow}"][data-col="${dragState.fromCol}"] .piece-node`
      );
      if (originSquareEl) originSquareEl.classList.add('dragging-origin');
    }

    el.dragGhost.style.left = `${e.clientX}px`;
    el.dragGhost.style.top = `${e.clientY}px`;

    // Clear previous hover indicator
    const prevHover = el.chessboard.querySelector('.square.drag-over');
    if (prevHover) prevHover.classList.remove('drag-over');

    const hit = getSquareFromPoint(e.clientX, e.clientY);
    if (hit && legalTargets.some((m) => m.toRow === hit.row && m.toCol === hit.col)) {
      const targetEl = el.chessboard.querySelector(
        `.square[data-row="${hit.row}"][data-col="${hit.col}"]`
      );
      if (targetEl) targetEl.classList.add('drag-over');
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (!dragState) return;

    const currentDrag = dragState;
    dragState = null;

    if (currentDrag.isDragging) {
      el.dragGhost.classList.add('hidden');
      const prevHover = el.chessboard.querySelector('.square.drag-over');
      if (prevHover) prevHover.classList.remove('drag-over');

      const hit = getSquareFromPoint(e.clientX, e.clientY);
      if (hit && legalTargets.some((m) => m.toRow === hit.row && m.toCol === hit.col)) {
        attemptMove(currentDrag.fromRow, currentDrag.fromCol, hit.row, hit.col);
        return;
      }

      // Snap back: keep selected if dropped back on origin, else deselect
      if (!hit || hit.row !== currentDrag.fromRow || hit.col !== currentDrag.fromCol) {
        selectedSquare = null;
        legalTargets = [];
      }
      renderBoard();
    } else if (currentDrag.wasAlreadySelected) {
      // Pure second click on already selected piece toggles selection off
      selectedSquare = null;
      legalTargets = [];
      renderBoard();
    }
  });

  // Right click cancels selection cleanly
  el.chessboard.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (selectedSquare && !dragState) {
      selectedSquare = null;
      legalTargets = [];
      renderBoard();
    }
  });

  // Promotion overlay click outside cancels promotion
  el.promotionOverlay.addEventListener('click', (e) => {
    if (e.target === el.promotionOverlay) {
      cancelPromotion();
    }
  });

  // Control Bar Listeners
  el.modeSelector.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mode]');
    if (!btn) return;
    const mode = btn.dataset.mode;
    if (mode === settings.mode) return;

    settings.mode = mode;
    el.modeSelector.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === mode);
    });
    el.botSettings.classList.toggle('hidden', mode !== 'bot');
    startNewGame();
  });

  el.difficultySelector.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-diff]');
    if (!btn) return;
    const diff = btn.dataset.diff;
    if (diff === settings.difficulty) return;

    settings.difficulty = diff;
    el.difficultySelector.querySelectorAll('.pill-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.diff === diff);
    });
    renderPlayerBars();
  });

  el.sideSelector.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-side]');
    if (!btn) return;
    const side = btn.dataset.side;
    settings.sidePreference = side;

    el.sideSelector.querySelectorAll('.pill-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.side === side);
    });
    if (settings.mode === 'bot') {
      startNewGame();
    }
  });

  el.timeSelector.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-minutes]');
    if (!btn) return;
    const minutes = Number(btn.dataset.minutes);
    if (minutes === settings.minutes) return;

    settings.minutes = minutes;
    el.timeSelector.querySelectorAll('.pill-btn').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.minutes) === minutes);
    });
    startNewGame();
  });

  el.newGameBtn.addEventListener('click', startNewGame);
  el.modalNewGameBtn.addEventListener('click', startNewGame);
  el.modalInspectBtn.addEventListener('click', () => {
    el.gameOverModal.classList.add('hidden');
  });

  el.undoBtn.addEventListener('click', undoLastMove);
  el.flipBtn.addEventListener('click', flipBoard);
  el.headerFlipBtn.addEventListener('click', flipBoard);
  el.resignBtn.addEventListener('click', resignGame);

  // Sound toggle
  el.soundToggleBtn.addEventListener('click', () => {
    const nextMuted = !audio.isMuted();
    audio.setMuted(nextMuted);
    el.soundToggleBtn.setAttribute('aria-pressed', String(!nextMuted));
    el.soundOnIcon.classList.toggle('hidden', nextMuted);
    el.soundOffIcon.classList.toggle('hidden', !nextMuted);
    if (!nextMuted) audio.playMove();
  });

  // Eval bar toggle
  el.evalToggleBtn.addEventListener('click', () => {
    settings.showEval = !settings.showEval;
    el.evalToggleBtn.setAttribute('aria-pressed', String(settings.showEval));
    el.evalToggleBtn.classList.toggle('active-toggle', settings.showEval);
    renderEvalBar();
  });

  // History navigation
  el.navFirstBtn.addEventListener('click', () => jumpToPly(0));
  el.navPrevBtn.addEventListener('click', () => {
    const cur = viewPly === null ? engine.history.length : viewPly;
    jumpToPly(cur - 1);
  });
  el.navNextBtn.addEventListener('click', () => {
    if (viewPly === null) return;
    jumpToPly(viewPly + 1);
  });
  el.navLastBtn.addEventListener('click', () => jumpToPly(engine.history.length));
  el.returnLiveBtn.addEventListener('click', () => jumpToPly(engine.history.length));

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pendingPromotion) {
      cancelPromotion();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'z' || e.code === 'KeyZ')) {
      e.preventDefault();
      undoLastMove();
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key.toLowerCase() === 'f' || e.code === 'KeyF') {
        flipBoard();
      } else if (e.key === 'ArrowLeft') {
        if (engine.history.length > 0) {
          const cur = viewPly === null ? engine.history.length : viewPly;
          jumpToPly(cur - 1);
        }
      } else if (e.key === 'ArrowRight') {
        if (viewPly !== null) {
          jumpToPly(viewPly + 1);
        }
      }
    }
  });

  // Initialize first game
  startNewGame();
})();
