/**
 * Minimax Chess AI with Alpha-Beta Pruning, MVV-LVA Move Ordering,
 * Piece-Square Tables (Midgame/Endgame interpolation), and Quiescence Search.
 */
(function (global) {
  'use strict';

  const PIECE_CP = {
    P: 100,
    N: 320,
    B: 330,
    R: 500,
    Q: 900,
    K: 20000
  };

  // Piece-Square Tables from White's perspective (row 0 = rank 8, row 7 = rank 1)
  const PST_PAWN = [
    [  0,   0,   0,   0,   0,   0,   0,   0],
    [ 55,  55,  55,  60,  60,  55,  55,  55],
    [ 15,  15,  22,  32,  32,  22,  15,  15],
    [  6,   8,  14,  28,  28,  14,   8,   6],
    [  0,   2,   8,  24,  24,   6,   2,   0],
    [  5,  -4,  -8,   2,   2, -10,  -4,   5],
    [  5,  10,  10, -22, -22,  10,  10,   5],
    [  0,   0,   0,   0,   0,   0,   0,   0]
  ];

  const PST_KNIGHT = [
    [-50, -40, -30, -30, -30, -30, -40, -50],
    [-40, -20,   0,   4,   4,   0, -20, -40],
    [-30,   4,  14,  18,  18,  14,   4, -30],
    [-30,   6,  18,  24,  24,  18,   6, -30],
    [-30,   2,  18,  24,  24,  18,   2, -30],
    [-30,   6,  14,  16,  16,  14,   6, -30],
    [-40, -20,   0,   6,   6,   0, -20, -40],
    [-50, -40, -30, -30, -30, -30, -40, -50]
  ];

  const PST_BISHOP = [
    [-20, -10, -10, -10, -10, -10, -10, -20],
    [-10,   0,   0,   0,   0,   0,   0, -10],
    [-10,   0,   8,  12,  12,   8,   0, -10],
    [-10,   8,   6,  14,  14,   6,   8, -10],
    [-10,   0,  12,  14,  14,  12,   0, -10],
    [-10,  10,  10,  10,  10,  10,  10, -10],
    [-10,   8,   0,   0,   0,   0,   8, -10],
    [-20, -10, -10, -10, -10, -10, -10, -20]
  ];

  const PST_ROOK = [
    [  0,   0,   4,   8,   8,   4,   0,   0],
    [ 10,  16,  16,  16,  16,  16,  16,  10],
    [ -5,   0,   0,   0,   0,   0,   0,  -5],
    [ -5,   0,   0,   0,   0,   0,   0,  -5],
    [ -5,   0,   0,   0,   0,   0,   0,  -5],
    [ -5,   0,   0,   0,   0,   0,   0,  -5],
    [ -5,   0,   0,   0,   0,   0,   0,  -5],
    [  0,   0,   0,   6,   6,   0,   0,   0]
  ];

  const PST_QUEEN = [
    [-20, -10, -10,  -5,  -5, -10, -10, -20],
    [-10,   0,   0,   0,   0,   0,   0, -10],
    [-10,   0,   6,   6,   6,   6,   0, -10],
    [ -5,   0,   6,   6,   6,   6,   0,  -5],
    [  0,   0,   6,   6,   6,   6,   0,  -5],
    [-10,   6,   6,   6,   6,   6,   0, -10],
    [-10,   0,   6,   0,   0,   0,   0, -10],
    [-20, -10, -10,  -5,  -5, -10, -10, -20]
  ];

  const PST_KING_MID = [
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-20, -30, -30, -40, -40, -30, -30, -20],
    [-10, -20, -20, -20, -20, -20, -20, -10],
    [ 20,  20,   0,   0,   0,   0,  20,  20],
    [ 20,  32,  12,   0,   0,  12,  32,  20]
  ];

  const PST_KING_END = [
    [-50, -35, -25, -20, -20, -25, -35, -50],
    [-30, -15,  -5,   5,   5,  -5, -15, -30],
    [-25,  -5,  18,  26,  26,  18,  -5, -25],
    [-20,   0,  26,  36,  36,  26,   0, -20],
    [-20,   0,  26,  36,  36,  26,   0, -20],
    [-25,  -5,  18,  26,  26,  18,  -5, -25],
    [-30, -15,  -5,   5,   5,  -5, -15, -30],
    [-50, -35, -25, -20, -20, -25, -35, -50]
  ];

  const TABLES = {
    P: PST_PAWN,
    N: PST_KNIGHT,
    B: PST_BISHOP,
    R: PST_ROOK,
    Q: PST_QUEEN
  };

  /**
   * Static board evaluation in centipawns (positive = White advantage).
   */
  function evaluateStatic(engine) {
    const board = engine.board;
    let wScore = 0;
    let bScore = 0;
    let wBishops = 0;
    let bBishops = 0;
    let nonPawnMaterial = 0;
    let wKingPos = null;
    let bKingPos = null;

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (!piece) continue;

        const color = piece[0];
        const type = piece[1];

        if (type === 'K') {
          if (color === 'w') wKingPos = { r, c };
          else bKingPos = { r, c };
          continue;
        }

        const val = PIECE_CP[type];
        if (type !== 'P') nonPawnMaterial += val;

        const pstRow = color === 'w' ? r : 7 - r;
        const posBonus = TABLES[type][pstRow][c];

        if (color === 'w') {
          wScore += val + posBonus;
          if (type === 'B') wBishops++;
        } else {
          bScore += val + posBonus;
          if (type === 'B') bBishops++;
        }
      }
    }

    // Bishop pair bonus
    if (wBishops >= 2) wScore += 30;
    if (bBishops >= 2) bScore += 30;

    // Phase interpolation for King safety vs centralization (max ~6200 non-pawn material)
    const endgameWeight = Math.max(0, Math.min(1, 1 - nonPawnMaterial / 5200));
    if (wKingPos) {
      const mid = PST_KING_MID[wKingPos.r][wKingPos.c];
      const end = PST_KING_END[wKingPos.r][wKingPos.c];
      wScore += Math.round(mid * (1 - endgameWeight) + end * endgameWeight);
    }
    if (bKingPos) {
      const br = 7 - bKingPos.r;
      const mid = PST_KING_MID[br][bKingPos.c];
      const end = PST_KING_END[br][bKingPos.c];
      bScore += Math.round(mid * (1 - endgameWeight) + end * endgameWeight);
    }

    return wScore - bScore;
  }

  function scoreMoveForOrdering(move) {
    let score = 0;
    if (move.captured) {
      // MVV-LVA: prioritize high-value captures with low-value attackers
      score += 10000 + PIECE_CP[move.captured[1]] * 10 - PIECE_CP[move.piece[1]];
    }
    if (move.promotion) {
      score += 8000 + PIECE_CP[move.promotion];
    }
    if (move.isCastle) {
      score += 250;
    }
    // Slight central bias
    const centerDist = Math.abs(3.5 - move.toRow) + Math.abs(3.5 - move.toCol);
    score += Math.round((7 - centerDist) * 4);
    return score;
  }

  function orderMoves(moves) {
    return moves.sort((a, b) => scoreMoveForOrdering(b) - scoreMoveForOrdering(a));
  }

  const MATE_SCORE = 100000;

  function quiescence(engine, alpha, beta, maximizingWhite, qDepth, ply) {
    if (engine.halfMoveClock >= 100) return 0;

    const inCheck = engine.isInCheck(engine.turn);
    if (!inCheck) {
      const standPat = evaluateStatic(engine);
      if (maximizingWhite) {
        if (standPat >= beta) return beta;
        if (standPat > alpha) alpha = standPat;
      } else {
        if (standPat <= alpha) return alpha;
        if (standPat < beta) beta = standPat;
      }
      if (qDepth <= 0) return standPat;
    } else if (qDepth <= 0) {
      return evaluateStatic(engine);
    }

    let moves = engine.getAllLegalMoves(engine.turn);
    if (moves.length === 0) {
      if (inCheck) {
        return maximizingWhite ? -MATE_SCORE + ply : MATE_SCORE - ply;
      }
      return 0;
    }

    if (!inCheck) {
      moves = moves.filter((m) => m.captured || m.promotion === 'Q');
      if (moves.length === 0) {
        return maximizingWhite ? alpha : beta;
      }
    }

    orderMoves(moves);

    if (maximizingWhite) {
      let best = alpha;
      for (let i = 0; i < moves.length; i++) {
        const move = moves[i];
        const undo = engine.applyMoveFast(move);
        const val = quiescence(engine, best, beta, false, qDepth - 1, ply + 1);
        engine.unapplyMoveFast(move, undo);
        if (val > best) best = val;
        if (best >= beta) return beta;
      }
      return best;
    } else {
      let best = beta;
      for (let i = 0; i < moves.length; i++) {
        const move = moves[i];
        const undo = engine.applyMoveFast(move);
        const val = quiescence(engine, alpha, best, true, qDepth - 1, ply + 1);
        engine.unapplyMoveFast(move, undo);
        if (val < best) best = val;
        if (best <= alpha) return alpha;
      }
      return best;
    }
  }

  function alphaBeta(engine, depth, alpha, beta, maximizingWhite, ply, useQuiescence) {
    if (engine.halfMoveClock >= 100) return 0;

    const moves = engine.getAllLegalMoves(engine.turn);
    if (moves.length === 0) {
      if (engine.isInCheck(engine.turn)) {
        return maximizingWhite ? -MATE_SCORE + ply : MATE_SCORE - ply;
      }
      return 0; // Stalemate
    }

    if (depth <= 0) {
      if (useQuiescence) {
        return quiescence(engine, alpha, beta, maximizingWhite, 3, ply);
      }
      return evaluateStatic(engine);
    }

    orderMoves(moves);

    if (maximizingWhite) {
      let maxEval = -Infinity;
      for (let i = 0; i < moves.length; i++) {
        const move = moves[i];
        const undo = engine.applyMoveFast(move);
        const ev = alphaBeta(engine, depth - 1, alpha, beta, false, ply + 1, useQuiescence);
        engine.unapplyMoveFast(move, undo);
        if (ev > maxEval) maxEval = ev;
        if (ev > alpha) alpha = ev;
        if (beta <= alpha) break;
      }
      return maxEval;
    } else {
      let minEval = Infinity;
      for (let i = 0; i < moves.length; i++) {
        const move = moves[i];
        const undo = engine.applyMoveFast(move);
        const ev = alphaBeta(engine, depth - 1, alpha, beta, true, ply + 1, useQuiescence);
        engine.unapplyMoveFast(move, undo);
        if (ev < minEval) minEval = ev;
        if (ev < beta) beta = ev;
        if (beta <= alpha) break;
      }
      return minEval;
    }
  }

  /**
   * Selects the best move for the current turn of `engine`.
   * difficulty: 'easy' | 'medium' | 'hard'
   */
  function chooseBestMove(engine, difficulty = 'medium') {
    const searchEngine = engine.cloneForSearch();
    const aiColor = searchEngine.turn;
    const maximizingWhite = aiColor === 'w';
    const legalMoves = searchEngine.getAllLegalMoves(aiColor);

    if (legalMoves.length === 0) return null;
    if (legalMoves.length === 1) return legalMoves[0];

    const config = {
      easy: { depth: 1, quiescence: false, jitter: 35, topPool: 3 },
      medium: { depth: 2, quiescence: true, jitter: 10, topPool: 2 },
      hard: { depth: 3, quiescence: true, jitter: 4, topPool: 1 }
    }[difficulty] || { depth: 2, quiescence: true, jitter: 10, topPool: 2 };

    orderMoves(legalMoves);

    // Track existing position occurrences to discourage accidental threefold draws when ahead
    const recentCounts = engine.positionCounts;
    const scoredMoves = [];

    for (let i = 0; i < legalMoves.length; i++) {
      const move = legalMoves[i];
      const undo = searchEngine.applyMoveFast(move);

      let score = alphaBeta(
        searchEngine,
        config.depth - 1,
        -Infinity,
        Infinity,
        !maximizingWhite,
        1,
        config.quiescence
      );

      // Avoid repeating positions if winning
      if (recentCounts && recentCounts.size > 0) {
        const nextKey = searchEngine.getPositionKey();
        const prevHits = recentCounts.get(nextKey) || 0;
        if (prevHits >= 2) {
          // Only take threefold draw if currently losing
          const perspectiveScore = maximizingWhite ? score : -score;
          if (perspectiveScore > 50) {
            score = 0;
          }
        } else if (prevHits === 1) {
          const perspectiveScore = maximizingWhite ? score : -score;
          if (perspectiveScore > 80) {
            score += maximizingWhite ? -25 : 25;
          }
        }
      }

      searchEngine.unapplyMoveFast(move, undo);

      // Add subtle controlled tie-breaking noise
      const noise = (Math.random() - 0.5) * 2 * config.jitter;
      scoredMoves.push({
        move,
        exactScore: score,
        noisyScore: score + noise
      });
    }

    scoredMoves.sort((a, b) =>
      maximizingWhite ? b.noisyScore - a.noisyScore : a.noisyScore - b.noisyScore
    );

    if (config.topPool > 1 && scoredMoves.length > 1) {
      // Only sample from moves close to the best exact score (so Easy still plays obvious mates/captures)
      const bestExact = scoredMoves[0].exactScore;
      const threshold = difficulty === 'easy' ? 120 : 25;
      const candidates = scoredMoves
        .slice(0, config.topPool)
        .filter((item) => Math.abs(item.exactScore - bestExact) <= threshold);

      if (candidates.length > 0) {
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        return pick.move;
      }
    }

    return scoredMoves[0].move;
  }

  /**
   * Computes a quick evaluation in pawns (White positive) for the UI evaluation bar.
   */
  function evaluatePositionInPawns(engine) {
    if (engine.gameOver.over) {
      if (engine.gameOver.result === 'w') return { pawns: 100, text: '1-0' };
      if (engine.gameOver.result === 'b') return { pawns: -100, text: '0-1' };
      return { pawns: 0, text: '0.0' };
    }
    const cp = evaluateStatic(engine);
    const pawns = cp / 100;
    const abs = Math.abs(pawns).toFixed(1);
    const text = pawns > 0.05 ? `+${abs}` : pawns < -0.05 ? `-${abs}` : '0.0';
    return { pawns, text };
  }

  const api = {
    chooseBestMove,
    evaluateStatic,
    evaluatePositionInPawns
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.ChessAI = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
