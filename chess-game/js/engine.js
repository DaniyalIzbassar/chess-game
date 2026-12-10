/**
 * Complete FIDE-compliant Chess Engine.
 * Coordinates:
 *   row 0..7 => rank 8..1
 *   col 0..7 => file a..h
 * Pieces: 'wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'
 */
(function (global) {
  'use strict';

  const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

  const PIECE_VALUES = {
    P: 1,
    N: 3,
    B: 3,
    R: 5,
    Q: 9,
    K: 0
  };

  const KNIGHT_OFFSETS = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1]
  ];

  const KING_OFFSETS = [
    [-1, -1], [-1, 0], [-1, 1],
    [0, -1],           [0, 1],
    [1, -1],  [1, 0],  [1, 1]
  ];

  const ORTHO_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const DIAG_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

  const CAPTURE_SORT_ORDER = { Q: 0, R: 1, B: 2, N: 3, P: 4 };

  function opponent(color) {
    return color === 'w' ? 'b' : 'w';
  }

  function inBounds(r, c) {
    return r >= 0 && r < 8 && c >= 0 && c < 8;
  }

  function cloneBoard(board) {
    const out = new Array(8);
    for (let r = 0; r < 8; r++) {
      out[r] = board[r].slice();
    }
    return out;
  }

  function createInitialBoard() {
    return [
      ['bR', 'bN', 'bB', 'bQ', 'bK', 'bB', 'bN', 'bR'],
      ['bP', 'bP', 'bP', 'bP', 'bP', 'bP', 'bP', 'bP'],
      [null, null, null, null, null, null, null, null],
      [null, null, null, null, null, null, null, null],
      [null, null, null, null, null, null, null, null],
      [null, null, null, null, null, null, null, null],
      ['wP', 'wP', 'wP', 'wP', 'wP', 'wP', 'wP', 'wP'],
      ['wR', 'wN', 'wB', 'wQ', 'wK', 'wB', 'wN', 'wR']
    ];
  }

  function squareToAlgebraic(r, c) {
    return FILES[c] + RANKS[r];
  }

  class ChessEngine {
    constructor() {
      this.reset();
    }

    reset() {
      this.board = createInitialBoard();
      this.turn = 'w';
      this.castling = { wK: true, wQ: true, bK: true, bQ: true };
      this.enPassant = null; // { row, col }
      this.halfMoveClock = 0;
      this.fullMoveNumber = 1;
      this.captured = { w: [], b: [] }; // w: pieces captured by White
      this.history = [];
      this.positionCounts = new Map();
      this.gameOver = {
        over: false,
        result: null, // 'w' | 'b' | 'draw'
        reasonCode: null, // 'checkmate' | 'stalemate' | 'insufficient' | 'repetition' | 'fifty_moves' | 'timeout' | 'resign'
        reasonText: null
      };

      const initialKey = this.getPositionKey();
      this.positionCounts.set(initialKey, 1);
    }

    /**
     * Produces a lightweight clone suitable for AI search without history overhead.
     */
    cloneForSearch() {
      const copy = Object.create(ChessEngine.prototype);
      copy.board = cloneBoard(this.board);
      copy.turn = this.turn;
      copy.castling = { ...this.castling };
      copy.enPassant = this.enPassant ? { ...this.enPassant } : null;
      copy.halfMoveClock = this.halfMoveClock;
      copy.fullMoveNumber = this.fullMoveNumber;
      copy.captured = { w: [], b: [] };
      copy.history = [];
      copy.positionCounts = new Map();
      copy.gameOver = { over: false, result: null, reasonCode: null, reasonText: null };
      return copy;
    }

    createStateSnapshot() {
      return {
        board: cloneBoard(this.board),
        turn: this.turn,
        castling: { ...this.castling },
        enPassant: this.enPassant ? { ...this.enPassant } : null,
        halfMoveClock: this.halfMoveClock,
        fullMoveNumber: this.fullMoveNumber,
        captured: {
          w: this.captured.w.slice(),
          b: this.captured.b.slice()
        },
        gameOver: { ...this.gameOver }
      };
    }

    restoreStateSnapshot(snap) {
      this.board = cloneBoard(snap.board);
      this.turn = snap.turn;
      this.castling = { ...snap.castling };
      this.enPassant = snap.enPassant ? { ...snap.enPassant } : null;
      this.halfMoveClock = snap.halfMoveClock;
      this.fullMoveNumber = snap.fullMoveNumber;
      this.captured = {
        w: snap.captured.w.slice(),
        b: snap.captured.b.slice()
      };
      this.gameOver = { ...snap.gameOver };
    }

    findKing(color, boardRef = this.board) {
      const target = color + 'K';
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          if (boardRef[r][c] === target) {
            return { row: r, col: c };
          }
        }
      }
      return null;
    }

    isSquareAttacked(row, col, byColor, boardRef = this.board) {
      // Pawn attacks
      const pawnDir = byColor === 'w' ? 1 : -1; // attacker pawn row relative to target
      const pawnPiece = byColor + 'P';
      const pr = row + pawnDir;
      if (pr >= 0 && pr < 8) {
        if (col - 1 >= 0 && boardRef[pr][col - 1] === pawnPiece) return true;
        if (col + 1 < 8 && boardRef[pr][col + 1] === pawnPiece) return true;
      }

      // Knight attacks
      const knightPiece = byColor + 'N';
      for (let i = 0; i < 8; i++) {
        const nr = row + KNIGHT_OFFSETS[i][0];
        const nc = col + KNIGHT_OFFSETS[i][1];
        if (inBounds(nr, nc) && boardRef[nr][nc] === knightPiece) return true;
      }

      // King attacks
      const kingPiece = byColor + 'K';
      for (let i = 0; i < 8; i++) {
        const kr = row + KING_OFFSETS[i][0];
        const kc = col + KING_OFFSETS[i][1];
        if (inBounds(kr, kc) && boardRef[kr][kc] === kingPiece) return true;
      }

      // Orthogonal rays (Rook / Queen)
      const rookPiece = byColor + 'R';
      const queenPiece = byColor + 'Q';
      for (let d = 0; d < 4; d++) {
        const dr = ORTHO_DIRS[d][0];
        const dc = ORTHO_DIRS[d][1];
        let r = row + dr;
        let c = col + dc;
        while (inBounds(r, c)) {
          const p = boardRef[r][c];
          if (p) {
            if (p === rookPiece || p === queenPiece) return true;
            break;
          }
          r += dr;
          c += dc;
        }
      }

      // Diagonal rays (Bishop / Queen)
      const bishopPiece = byColor + 'B';
      for (let d = 0; d < 4; d++) {
        const dr = DIAG_DIRS[d][0];
        const dc = DIAG_DIRS[d][1];
        let r = row + dr;
        let c = col + dc;
        while (inBounds(r, c)) {
          const p = boardRef[r][c];
          if (p) {
            if (p === bishopPiece || p === queenPiece) return true;
            break;
          }
          r += dr;
          c += dc;
        }
      }

      return false;
    }

    isInCheck(color = this.turn, boardRef = this.board) {
      const king = this.findKing(color, boardRef);
      if (!king) return false;
      return this.isSquareAttacked(king.row, king.col, opponent(color), boardRef);
    }

    generatePseudoLegalMoves(color = this.turn) {
      const moves = [];
      const board = this.board;
      const opp = opponent(color);

      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const piece = board[r][c];
          if (!piece || piece[0] !== color) continue;

          const type = piece[1];

          if (type === 'P') {
            const dir = color === 'w' ? -1 : 1;
            const startRow = color === 'w' ? 6 : 1;
            const promoRow = color === 'w' ? 0 : 7;

            // Single push
            const oneR = r + dir;
            if (inBounds(oneR, c) && !board[oneR][c]) {
              if (oneR === promoRow) {
                for (const promo of ['Q', 'R', 'B', 'N']) {
                  moves.push({
                    fromRow: r, fromCol: c, toRow: oneR, toCol: c,
                    piece, captured: null, promotion: promo, isEnPassant: false, isCastle: null
                  });
                }
              } else {
                moves.push({
                  fromRow: r, fromCol: c, toRow: oneR, toCol: c,
                  piece, captured: null, promotion: null, isEnPassant: false, isCastle: null
                });

                // Double push from start row
                const twoR = r + dir * 2;
                if (r === startRow && !board[twoR][c]) {
                  moves.push({
                    fromRow: r, fromCol: c, toRow: twoR, toCol: c,
                    piece, captured: null, promotion: null, isEnPassant: false, isCastle: null
                  });
                }
              }
            }

            // Captures + En Passant
            for (const dc of [-1, 1]) {
              const tc = c + dc;
              if (!inBounds(oneR, tc)) continue;

              const target = board[oneR][tc];
              if (target && target[0] === opp) {
                if (oneR === promoRow) {
                  for (const promo of ['Q', 'R', 'B', 'N']) {
                    moves.push({
                      fromRow: r, fromCol: c, toRow: oneR, toCol: tc,
                      piece, captured: target, promotion: promo, isEnPassant: false, isCastle: null
                    });
                  }
                } else {
                  moves.push({
                    fromRow: r, fromCol: c, toRow: oneR, toCol: tc,
                    piece, captured: target, promotion: null, isEnPassant: false, isCastle: null
                  });
                }
              } else if (
                this.enPassant &&
                this.enPassant.row === oneR &&
                this.enPassant.col === tc &&
                board[r][tc] === opp + 'P'
              ) {
                moves.push({
                  fromRow: r, fromCol: c, toRow: oneR, toCol: tc,
                  piece, captured: opp + 'P', promotion: null, isEnPassant: true, isCastle: null
                });
              }
            }
          } else if (type === 'N') {
            for (let i = 0; i < 8; i++) {
              const nr = r + KNIGHT_OFFSETS[i][0];
              const nc = c + KNIGHT_OFFSETS[i][1];
              if (!inBounds(nr, nc)) continue;
              const target = board[nr][nc];
              if (!target || target[0] === opp) {
                moves.push({
                  fromRow: r, fromCol: c, toRow: nr, toCol: nc,
                  piece, captured: target || null, promotion: null, isEnPassant: false, isCastle: null
                });
              }
            }
          } else if (type === 'B' || type === 'R' || type === 'Q') {
            const dirs = type === 'B' ? DIAG_DIRS : type === 'R' ? ORTHO_DIRS : [...ORTHO_DIRS, ...DIAG_DIRS];
            for (let d = 0; d < dirs.length; d++) {
              const dr = dirs[d][0];
              const dc = dirs[d][1];
              let nr = r + dr;
              let nc = c + dc;
              while (inBounds(nr, nc)) {
                const target = board[nr][nc];
                if (!target) {
                  moves.push({
                    fromRow: r, fromCol: c, toRow: nr, toCol: nc,
                    piece, captured: null, promotion: null, isEnPassant: false, isCastle: null
                  });
                } else {
                  if (target[0] === opp) {
                    moves.push({
                      fromRow: r, fromCol: c, toRow: nr, toCol: nc,
                      piece, captured: target, promotion: null, isEnPassant: false, isCastle: null
                    });
                  }
                  break;
                }
                nr += dr;
                nc += dc;
              }
            }
          } else if (type === 'K') {
            for (let i = 0; i < 8; i++) {
              const kr = r + KING_OFFSETS[i][0];
              const kc = c + KING_OFFSETS[i][1];
              if (!inBounds(kr, kc)) continue;
              const target = board[kr][kc];
              if (!target || target[0] === opp) {
                moves.push({
                  fromRow: r, fromCol: c, toRow: kr, toCol: kc,
                  piece, captured: target || null, promotion: null, isEnPassant: false, isCastle: null
                });
              }
            }

            // Castling
            const homeRow = color === 'w' ? 7 : 0;
            if (r === homeRow && c === 4 && !this.isSquareAttacked(homeRow, 4, opp, board)) {
              const ksRight = color === 'w' ? this.castling.wK : this.castling.bK;
              if (
                ksRight &&
                board[homeRow][7] === color + 'R' &&
                !board[homeRow][5] &&
                !board[homeRow][6] &&
                !this.isSquareAttacked(homeRow, 5, opp, board) &&
                !this.isSquareAttacked(homeRow, 6, opp, board)
              ) {
                moves.push({
                  fromRow: homeRow, fromCol: 4, toRow: homeRow, toCol: 6,
                  piece, captured: null, promotion: null, isEnPassant: false, isCastle: 'K'
                });
              }

              const qsRight = color === 'w' ? this.castling.wQ : this.castling.bQ;
              if (
                qsRight &&
                board[homeRow][0] === color + 'R' &&
                !board[homeRow][3] &&
                !board[homeRow][2] &&
                !board[homeRow][1] &&
                !this.isSquareAttacked(homeRow, 3, opp, board) &&
                !this.isSquareAttacked(homeRow, 2, opp, board)
              ) {
                moves.push({
                  fromRow: homeRow, fromCol: 4, toRow: homeRow, toCol: 2,
                  piece, captured: null, promotion: null, isEnPassant: false, isCastle: 'Q'
                });
              }
            }
          }
        }
      }

      return moves;
    }

    /**
     * Fast apply/unapply for search and legality verification.
     */
    applyMoveFast(move) {
      const undo = {
        capturedPiece: this.board[move.toRow][move.toCol],
        epCapturedPiece: null,
        castling: { ...this.castling },
        enPassant: this.enPassant,
        halfMoveClock: this.halfMoveClock,
        fullMoveNumber: this.fullMoveNumber,
        turn: this.turn
      };

      const color = move.piece[0];
      const type = move.piece[1];

      // Move piece
      this.board[move.fromRow][move.fromCol] = null;
      this.board[move.toRow][move.toCol] = move.promotion ? color + move.promotion : move.piece;

      // En passant capture
      if (move.isEnPassant) {
        undo.epCapturedPiece = this.board[move.fromRow][move.toCol];
        this.board[move.fromRow][move.toCol] = null;
      }

      // Castling rook move
      if (move.isCastle === 'K') {
        this.board[move.fromRow][5] = this.board[move.fromRow][7];
        this.board[move.fromRow][7] = null;
      } else if (move.isCastle === 'Q') {
        this.board[move.fromRow][3] = this.board[move.fromRow][0];
        this.board[move.fromRow][0] = null;
      }

      // Update castling rights
      if (type === 'K') {
        if (color === 'w') {
          this.castling.wK = false;
          this.castling.wQ = false;
        } else {
          this.castling.bK = false;
          this.castling.bQ = false;
        }
      } else if (type === 'R') {
        if (color === 'w') {
          if (move.fromRow === 7 && move.fromCol === 7) this.castling.wK = false;
          if (move.fromRow === 7 && move.fromCol === 0) this.castling.wQ = false;
        } else {
          if (move.fromRow === 0 && move.fromCol === 7) this.castling.bK = false;
          if (move.fromRow === 0 && move.fromCol === 0) this.castling.bQ = false;
        }
      }

      // Revoke castling if rook captured on its home square
      if (move.toRow === 7 && move.toCol === 7) this.castling.wK = false;
      if (move.toRow === 7 && move.toCol === 0) this.castling.wQ = false;
      if (move.toRow === 0 && move.toCol === 7) this.castling.bK = false;
      if (move.toRow === 0 && move.toCol === 0) this.castling.bQ = false;

      // Update en passant square
      if (type === 'P' && Math.abs(move.toRow - move.fromRow) === 2) {
        this.enPassant = {
          row: (move.fromRow + move.toRow) / 2,
          col: move.fromCol
        };
      } else {
        this.enPassant = null;
      }

      // Clocks
      if (type === 'P' || move.captured) {
        this.halfMoveClock = 0;
      } else {
        this.halfMoveClock += 1;
      }
      if (color === 'b') {
        this.fullMoveNumber += 1;
      }

      this.turn = opponent(color);
      return undo;
    }

    unapplyMoveFast(move, undo) {
      const color = move.piece[0];

      this.board[move.fromRow][move.fromCol] = move.piece;
      this.board[move.toRow][move.toCol] = undo.capturedPiece;

      if (move.isEnPassant) {
        this.board[move.fromRow][move.toCol] = undo.epCapturedPiece;
      }

      if (move.isCastle === 'K') {
        this.board[move.fromRow][7] = this.board[move.fromRow][5];
        this.board[move.fromRow][5] = null;
      } else if (move.isCastle === 'Q') {
        this.board[move.fromRow][0] = this.board[move.fromRow][3];
        this.board[move.fromRow][3] = null;
      }

      this.castling = undo.castling;
      this.enPassant = undo.enPassant;
      this.halfMoveClock = undo.halfMoveClock;
      this.fullMoveNumber = undo.fullMoveNumber;
      this.turn = undo.turn;
    }

    getAllLegalMoves(color = this.turn) {
      const pseudo = this.generatePseudoLegalMoves(color);
      const legal = [];

      for (let i = 0; i < pseudo.length; i++) {
        const move = pseudo[i];
        const undo = this.applyMoveFast(move);
        const kingInCheck = this.isInCheck(color);
        this.unapplyMoveFast(move, undo);
        if (!kingInCheck) {
          legal.push(move);
        }
      }

      return legal;
    }

    getLegalMovesFrom(row, col) {
      const piece = this.board[row][col];
      if (!piece || piece[0] !== this.turn || this.gameOver.over) return [];
      const all = this.getAllLegalMoves(this.turn);
      return all.filter((m) => m.fromRow === row && m.fromCol === col);
    }

    /**
     * Generates a canonical FIDE position key for Threefold Repetition detection.
     */
    getPositionKey() {
      let rows = '';
      for (let r = 0; r < 8; r++) {
        let empty = 0;
        for (let c = 0; c < 8; c++) {
          const p = this.board[r][c];
          if (!p) {
            empty++;
          } else {
            if (empty > 0) {
              rows += empty;
              empty = 0;
            }
            rows += p;
          }
        }
        if (empty > 0) rows += empty;
        if (r < 7) rows += '/';
      }

      const cast =
        (this.castling.wK ? 'K' : '') +
        (this.castling.wQ ? 'Q' : '') +
        (this.castling.bK ? 'k' : '') +
        (this.castling.bQ ? 'q' : '') || '-';

      let ep = '-';
      if (this.enPassant) {
        // Under FIDE rules, en passant only differentiates positions if a legal ep capture exists
        const epMoves = this.getAllLegalMoves(this.turn).filter((m) => m.isEnPassant);
        if (epMoves.length > 0) {
          ep = squareToAlgebraic(this.enPassant.row, this.enPassant.col);
        }
      }

      return `${rows} ${this.turn} ${cast} ${ep}`;
    }

    buildSAN(move, allLegalMovesBefore, isCheckAfter, isCheckmateAfter) {
      let san = '';

      if (move.isCastle === 'K') {
        san = 'O-O';
      } else if (move.isCastle === 'Q') {
        san = 'O-O-O';
      } else {
        const type = move.piece[1];
        if (type === 'P') {
          if (move.captured || move.isEnPassant) {
            san += FILES[move.fromCol] + 'x';
          }
          san += squareToAlgebraic(move.toRow, move.toCol);
          if (move.promotion) {
            san += '=' + move.promotion;
          }
        } else {
          san += type;

          // Disambiguation if another identical piece can legally move to the same square
          const others = allLegalMovesBefore.filter(
            (m) =>
              m.piece === move.piece &&
              m.toRow === move.toRow &&
              m.toCol === move.toCol &&
              (m.fromRow !== move.fromRow || m.fromCol !== move.fromCol)
          );

          if (others.length > 0) {
            const sameFile = others.some((m) => m.fromCol === move.fromCol);
            const sameRank = others.some((m) => m.fromRow === move.fromRow);
            if (!sameFile) {
              san += FILES[move.fromCol];
            } else if (!sameRank) {
              san += RANKS[move.fromRow];
            } else {
              san += FILES[move.fromCol] + RANKS[move.fromRow];
            }
          }

          if (move.captured) {
            san += 'x';
          }
          san += squareToAlgebraic(move.toRow, move.toCol);
        }
      }

      if (isCheckmateAfter) {
        san += '#';
      } else if (isCheckAfter) {
        san += '+';
      }

      return san;
    }

    isInsufficientMaterial() {
      const pieces = { w: [], b: [] };
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = this.board[r][c];
          if (!p || p[1] === 'K') continue;
          pieces[p[0]].push({ type: p[1], squareColor: (r + c) % 2 });
        }
      }

      const wCount = pieces.w.length;
      const bCount = pieces.b.length;

      // K vs K
      if (wCount === 0 && bCount === 0) return true;

      // K+B vs K or K+N vs K
      if (wCount === 1 && bCount === 0 && (pieces.w[0].type === 'B' || pieces.w[0].type === 'N')) {
        return true;
      }
      if (bCount === 1 && wCount === 0 && (pieces.b[0].type === 'B' || pieces.b[0].type === 'N')) {
        return true;
      }

      // K+B vs K+B with same-colored bishops
      if (
        wCount === 1 &&
        bCount === 1 &&
        pieces.w[0].type === 'B' &&
        pieces.b[0].type === 'B' &&
        pieces.w[0].squareColor === pieces.b[0].squareColor
      ) {
        return true;
      }

      return false;
    }

    hasMatingMaterial(color) {
      const nonKings = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = this.board[r][c];
          if (!p || p[0] !== color || p[1] === 'K') continue;
          if (p[1] === 'P' || p[1] === 'R' || p[1] === 'Q') return true;
          nonKings.push(p[1]);
        }
      }
      return nonKings.length >= 2;
    }

    /**
     * Executes a validated legal move in an active game, updates history & end-of-game status.
     */
    makeMove(fromRow, fromCol, toRow, toCol, promotion = null, clockSnapshot = null) {
      if (this.gameOver.over) return null;

      const allLegalBefore = this.getAllLegalMoves(this.turn);
      const matching = allLegalBefore.filter(
        (m) => m.fromRow === fromRow && m.fromCol === fromCol && m.toRow === toRow && m.toCol === toCol
      );

      if (matching.length === 0) return null;

      let chosen = matching[0];
      if (matching.length > 1) {
        const promoTarget = promotion || 'Q';
        chosen = matching.find((m) => m.promotion === promoTarget) || matching[0];
      }

      const prevState = this.createStateSnapshot();
      const movingColor = this.turn;

      // Apply move
      this.applyMoveFast(chosen);

      // Record capture
      if (chosen.captured) {
        this.captured[movingColor].push(chosen.captured);
        this.captured[movingColor].sort(
          (a, b) => CAPTURE_SORT_ORDER[a[1]] - CAPTURE_SORT_ORDER[b[1]]
        );
      }

      // Evaluate post-move status
      const nextLegalMoves = this.getAllLegalMoves(this.turn);
      const isCheck = this.isInCheck(this.turn);
      const isCheckmate = isCheck && nextLegalMoves.length === 0;
      const isStalemate = !isCheck && nextLegalMoves.length === 0;

      const san = this.buildSAN(chosen, allLegalBefore, isCheck, isCheckmate);

      // Update repetition count
      const posKey = this.getPositionKey();
      const nextCount = (this.positionCounts.get(posKey) || 0) + 1;
      this.positionCounts.set(posKey, nextCount);

      if (isCheckmate) {
        this.gameOver = {
          over: true,
          result: movingColor,
          reasonCode: 'checkmate',
          reasonText: movingColor === 'w' ? 'Мат! Ақтар жеңді' : 'Мат! Қаралар жеңді'
        };
      } else if (isStalemate) {
        this.gameOver = {
          over: true,
          result: 'draw',
          reasonCode: 'stalemate',
          reasonText: 'Пат! Тең ойын'
        };
      } else if (this.isInsufficientMaterial()) {
        this.gameOver = {
          over: true,
          result: 'draw',
          reasonCode: 'insufficient',
          reasonText: 'Тең ойын! Жеткіліксіз материал'
        };
      } else if (nextCount >= 3) {
        this.gameOver = {
          over: true,
          result: 'draw',
          reasonCode: 'repetition',
          reasonText: 'Тең ойын! Позиция үш рет қайталанды'
        };
      } else if (this.halfMoveClock >= 100) {
        this.gameOver = {
          over: true,
          result: 'draw',
          reasonCode: 'fifty_moves',
          reasonText: 'Тең ойын! 50 жүріс ережесі'
        };
      }

      const afterState = this.createStateSnapshot();
      const record = {
        move: { ...chosen },
        san,
        isCheck,
        isCheckmate,
        posKey,
        prevState,
        afterState,
        clockBefore: clockSnapshot ? { ...clockSnapshot } : null
      };

      this.history.push(record);
      return record;
    }

    /**
     * Undoes the last half-move (ply) and returns its record (including clockBefore).
     */
    undo() {
      if (this.history.length === 0) return null;
      const last = this.history.pop();

      const count = this.positionCounts.get(last.posKey) || 1;
      if (count <= 1) {
        this.positionCounts.delete(last.posKey);
      } else {
        this.positionCounts.set(last.posKey, count - 1);
      }

      this.restoreStateSnapshot(last.prevState);
      return last;
    }

    declareTimeout(loserColor) {
      if (this.gameOver.over) return;
      const winner = opponent(loserColor);
      if (!this.hasMatingMaterial(winner)) {
        this.gameOver = {
          over: true,
          result: 'draw',
          reasonCode: 'insufficient',
          reasonText: 'Уақыт бітті — Тең ойын (жеткіліксіз материал)'
        };
      } else {
        this.gameOver = {
          over: true,
          result: winner,
          reasonCode: 'timeout',
          reasonText: winner === 'w' ? 'Уақыт бітті! Ақтар жеңді' : 'Уақыт бітті! Қаралар жеңді'
        };
      }
    }

    declareResignation(loserColor) {
      if (this.gameOver.over) return;
      const winner = opponent(loserColor);
      this.gameOver = {
        over: true,
        result: winner,
        reasonCode: 'resign',
        reasonText: winner === 'w' ? 'Қаралар берілді! Ақтар жеңді' : 'Ақтар берілді! Қаралар жеңді'
      };
    }

    /**
     * Computes live material counts and advantage from the board (standard P=1, N=3, B=3, R=5, Q=9).
     */
    getMaterialInfo(boardRef = this.board) {
      let wMat = 0;
      let bMat = 0;
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = boardRef[r][c];
          if (!p) continue;
          const val = PIECE_VALUES[p[1]];
          if (p[0] === 'w') wMat += val;
          else bMat += val;
        }
      }
      return {
        wMat,
        bMat,
        diff: wMat - bMat // >0 White ahead, <0 Black ahead
      };
    }
  }

  const api = {
    ChessEngine,
    FILES,
    RANKS,
    PIECE_VALUES,
    squareToAlgebraic
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.ChessEngineLib = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
