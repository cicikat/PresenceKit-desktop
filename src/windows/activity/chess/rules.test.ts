import { describe, expect, it } from "vitest";
import {
  deriveChessTargets,
  fenToBoard,
  getMoveFollowUp,
  isCurrentTurnPiece,
  normalizeChessState,
  resolveChessMove,
  toSquareName,
} from "./rules";
import type { ChessState } from "../../../shared/api/activity-api";

describe("chess rules helpers", () => {
  it("converts board coordinates and FEN without mutating the source", () => {
    expect(toSquareName(0, 0)).toBe("a8");
    expect(fenToBoard("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1")[7][4]).toBe("K");
    expect(fenToBoard("invalid")).toHaveLength(8);
  });

  it("resolves only legal destinations and defaults promotion to queen", () => {
    const legal = ["e7e8n", "e7e8q", "e7e8r", "e7e8b"];
    expect(resolveChessMove("e8", "e7", "P", legal)).toBe("e7e8q");
    expect(resolveChessMove("b3", "e7", "P", legal)).toBeNull();
  });

  it("supports castling by rook click and en passant by captured-pawn click", () => {
    expect(resolveChessMove("h1", "e1", "K", ["e1g1"])).toBe("e1g1");
    expect(resolveChessMove("d5", "e5", "P", ["e5d6"])).toBe("e5d6");
    expect(
      deriveChessTargets(
        ["e1g1"],
        "e1",
        "K",
        Array.from({ length: 8 }, () => Array(8).fill(null)),
      ),
    ).toContain("h1");
  });

  it("routes post-move transitions to AI, terminal comment, or no side effect", () => {
    expect(getMoveFollowUp({ pending_ai_turn: true, status: "active" })).toBe("ai");
    expect(getMoveFollowUp({ pending_ai_turn: false, status: "finished" })).toBe("comment");
    expect(getMoveFollowUp({ pending_ai_turn: false, status: "active" })).toBe("none");
  });

  it("checks side-to-move and retains incremental history/state fields", () => {
    expect(isCurrentTurnPiece("P", "white")).toBe(true);
    expect(isCurrentTurnPiece("p", "white")).toBe(false);
    const previous: ChessState = {
      session_id: "s",
      fen: "old",
      turn: "white",
      result: null,
      termination: null,
      status: "active",
      move_history: [
        {
          move_no: 1,
          uci: "e2e4",
          san: "e4",
          player: "white",
          fen_after: "f1",
        },
      ],
      last_move: null,
      opponent: "human",
      ai_player: null,
      ai_style: null,
      pending_ai_turn: false,
    };
    const next = normalizeChessState(
      {
        session_id: "s",
        fen: "new",
        turn: "black",
        result: null,
        termination: null,
        status: "active",
        last_move: {
          move_no: 2,
          uci: "e7e5",
          san: "e5",
          player: "black",
          fen_after: "f2",
        },
      },
      previous,
    );
    expect(next.move_history.map((m) => m.san)).toEqual(["e4", "e5"]);
    expect(next.session_id).toBe("s");
  });
});
