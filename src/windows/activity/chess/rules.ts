import type { ChessState, ChessMoveResult, ChessTurn } from "../../../shared/api/activity-api";

// row/col → UCI square name (e.g. 0,0 → "a8")
export function toSquareName(row: number, col: number): string {
  return String.fromCharCode(97 + col) + String(8 - row);
}

// UCI square name → row/col (inverse of toSquareName)
export function squareNameToRowCol(sq: string): [number, number] {
  const col = sq.charCodeAt(0) - 97;
  const row = 8 - Number(sq[1]);
  return [row, col];
}

// Resolve a click on `sq` given the currently selected piece (`fromSq`/`piece`) and its
// full legal-move UCI list. Handles: normal moves, promotion (defaults to queen),
// castling by clicking the rook, and en passant by clicking the captured pawn's square.
export function resolveChessMove(sq: string, fromSq: string, piece: string, selectedMoves: string[]): string | null {
  const direct = selectedMoves.filter((m) => m.slice(2, 4) === sq);
  if (direct.length > 0) {
    const promoQueen = direct.find((m) => m.length === 5 && m.endsWith("q"));
    return promoQueen ?? direct[0];
  }

  const pieceType = piece.toUpperCase();

  // castling: king selected, click lands on own rook's home square
  if (pieceType === "K" && (fromSq === "e1" || fromSq === "e8")) {
    const rank = fromSq[1];
    if (sq === `h${rank}`) {
      const uci = `${fromSq}g${rank}`;
      if (selectedMoves.includes(uci)) return uci;
    }
    if (sq === `a${rank}`) {
      const uci = `${fromSq}c${rank}`;
      if (selectedMoves.includes(uci)) return uci;
    }
  }

  // en passant: pawn selected, click lands on the enemy pawn being captured
  // (actual UCI target is the empty square diagonally behind it)
  if (pieceType === "P") {
    const file = sq[0];
    const candidate = selectedMoves.find((m) => m.slice(2, 4)[0] === file && m.slice(2, 4) !== sq);
    if (candidate) return candidate;
  }

  return null;
}

// Visible target squares for the selected piece: normal move targets plus the
// "alias" squares users intuitively click — own rook for castling, the captured
// pawn's square for en passant.
export function deriveChessTargets(
  selectedMoves: string[],
  fromSq: string | null,
  piece: string | null,
  board: (string | null)[][],
): string[] {
  if (!fromSq || !piece) return [];
  const targets = new Set<string>();
  for (const m of selectedMoves) targets.add(m.slice(2, 4));

  const pieceType = piece.toUpperCase();
  if (pieceType === "K" && (fromSq === "e1" || fromSq === "e8")) {
    const rank = fromSq[1];
    if (selectedMoves.includes(`${fromSq}g${rank}`)) targets.add(`h${rank}`);
    if (selectedMoves.includes(`${fromSq}c${rank}`)) targets.add(`a${rank}`);
  }

  if (pieceType === "P") {
    const fromFile = fromSq[0];
    for (const m of selectedMoves) {
      const target = m.slice(2, 4);
      if (target[0] === fromFile) continue; // straight push, not a diagonal capture
      const [r, c] = squareNameToRowCol(target);
      if ((board[r]?.[c] ?? null) === null) {
        targets.add(`${target[0]}${fromSq[1]}`); // en passant: alias to captured pawn's square
      }
    }
  }

  return Array.from(targets);
}

export function fenToBoard(fen: string): (string | null)[][] {
  const rows = fen.split(" ")[0]?.split("/") ?? [];
  if (rows.length !== 8) return Array.from({ length: 8 }, () => Array(8).fill(null));

  return rows.map((rank) => {
    const row: (string | null)[] = [];
    for (const token of rank) {
      if (/\d/.test(token)) {
        row.push(...Array(Number(token)).fill(null));
      } else {
        row.push(token);
      }
    }
    return row.length === 8 ? row : Array(8).fill(null);
  });
}

export function normalizeChessState(raw: ChessState | ChessMoveResult, previous?: ChessState | null): ChessState {
  const lastMove = raw.last_move ?? null;
  const moveHistory =
    "move_history" in raw
      ? raw.move_history
      : lastMove
        ? [...(previous?.move_history ?? []), lastMove]
        : (previous?.move_history ?? []);

  return {
    session_id: raw.session_id ?? previous?.session_id ?? null,
    fen: raw.fen,
    turn: raw.turn,
    result: raw.result ?? null,
    termination: raw.termination ?? null,
    status: raw.status,
    move_history: moveHistory,
    last_move: lastMove,
    opponent: ("opponent" in raw ? raw.opponent : undefined) ?? previous?.opponent ?? null,
    ai_player: ("ai_player" in raw ? raw.ai_player : undefined) ?? previous?.ai_player ?? null,
    ai_style: previous?.ai_style ?? null,
    pending_ai_turn: ("pending_ai_turn" in raw ? raw.pending_ai_turn : undefined) ?? false,
  };
}

export function isCurrentTurnPiece(piece: string | null, turn: ChessTurn): boolean {
  if (!piece) return false;
  return turn === "white" ? piece === piece.toUpperCase() : piece === piece.toLowerCase();
}

/** Classifies the existing post-move side effects without owning async state. */
export function getMoveFollowUp(
  result: Pick<ChessMoveResult, "pending_ai_turn" | "status">,
): "ai" | "comment" | "none" {
  if (result.pending_ai_turn) return "ai";
  if (result.status !== "active") return "comment";
  return "none";
}
