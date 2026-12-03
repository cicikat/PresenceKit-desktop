import { toSquareName } from "./rules";

const SQUARE = 54;

// piece notation → Unicode
const PIECE_UNICODE: Record<string, string> = {
  K: "♔",
  Q: "♕",
  R: "♖",
  B: "♗",
  N: "♘",
  P: "♙",
  k: "♚",
  q: "♛",
  r: "♜",
  b: "♝",
  n: "♞",
  p: "♟",
};

export function ChessBoard({
  board,
  selected,
  legalTargets,
  onSquareClick,
  disabled,
  pieceStyle,
  squareSize = SQUARE,
}: {
  board: (string | null)[][];
  selected: [number, number] | null;
  legalTargets: string[];
  onSquareClick: (row: number, col: number) => void;
  disabled: boolean;
  pieceStyle: string;
  squareSize?: number;
}) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(8, ${squareSize}px)`,
        gridTemplateRows: `repeat(8, ${squareSize}px)`,
        border: "2px solid var(--paper-edge)",
        borderRadius: "var(--radius-sm)",
        overflow: "hidden",
        userSelect: "none",
        flexShrink: 0,
      }}
    >
      {Array.from({ length: 8 }).map((_, row) =>
        Array.from({ length: 8 }).map((_, col) => {
          const isLight = (row + col) % 2 === 0;
          const piece = board[row]?.[col] ?? null;
          const isSelected = selected?.[0] === row && selected?.[1] === col;
          const sqName = toSquareName(row, col);
          const isTarget = legalTargets.includes(sqName);

          let bg = isLight ? "var(--board-light)" : "var(--board-dark)";
          if (isSelected) bg = "var(--board-select)";
          else if (isTarget) bg = isLight ? "var(--board-target-light)" : "var(--board-target-dark)";

          return (
            <div
              key={`${row}-${col}`}
              onClick={() => !disabled && onSquareClick(row, col)}
              style={{
                width: squareSize,
                height: squareSize,
                background: bg,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: disabled ? "default" : "pointer",
                position: "relative",
                transition: "background 0.1s",
              }}
            >
              {/* rank/file labels */}
              {col === 0 && (
                <span
                  style={{
                    position: "absolute",
                    top: 2,
                    left: 3,
                    fontSize: Math.max(7, squareSize / 7),
                    fontWeight: 700,
                    fontFamily: "var(--font-mono)",
                    color: isLight ? "var(--board-coord-light)" : "var(--board-coord-dark)",
                    lineHeight: 1,
                  }}
                >
                  {8 - row}
                </span>
              )}
              {row === 7 && (
                <span
                  style={{
                    position: "absolute",
                    bottom: 2,
                    right: 3,
                    fontSize: Math.max(7, squareSize / 7),
                    fontWeight: 700,
                    fontFamily: "var(--font-mono)",
                    color: isLight ? "var(--board-coord-light)" : "var(--board-coord-dark)",
                    lineHeight: 1,
                  }}
                >
                  {String.fromCharCode(97 + col)}
                </span>
              )}

              {/* piece */}
              {piece && (
                <span
                  style={{
                    fontSize: squareSize - 14,
                    lineHeight: 1,
                    userSelect: "none",
                    filter: "drop-shadow(0 1px 1px rgba(0,0,0,0.35))",
                    ...(pieceStyle === "letter"
                      ? {
                          fontFamily: "var(--font-mono)",
                          fontWeight: 700,
                          color: piece === piece.toUpperCase() ? "#fff" : "#111",
                          textShadow:
                            piece === piece.toUpperCase()
                              ? "0 0 3px #000, 0 1px 3px #000"
                              : "0 0 2px #fff, 0 1px 2px #fff",
                        }
                      : {}),
                  }}
                >
                  {pieceStyle === "letter" ? piece.toUpperCase() : (PIECE_UNICODE[piece] ?? piece)}
                </span>
              )}

              {/* target dot (no piece) */}
              {isTarget && !piece && (
                <div
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: "50%",
                    background: "rgba(0,0,0,0.20)",
                  }}
                />
              )}

              {/* target ring (has piece = capture) */}
              {isTarget && piece && (
                <div
                  style={{
                    position: "absolute",
                    inset: 3,
                    borderRadius: "50%",
                    border: "3px solid rgba(0,0,0,0.25)",
                    pointerEvents: "none",
                  }}
                />
              )}
            </div>
          );
        }),
      )}
    </div>
  );
}
