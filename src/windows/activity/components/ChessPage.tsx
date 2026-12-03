import { useState, useEffect, useCallback, useRef, type CSSProperties } from "react";
import {
  chessApi,
  type ChessState,
  type ChessMoveEntry,
  type ChessOpponent,
  type ChessAiStyle,
} from "../../../shared/api/activity-api";
import { CompanionSidebar } from "./CompanionSidebar";
import { ChessBoard } from "../chess/ChessBoard";
import { Btn, StatusTag } from "../chess/ChessUi";
import {
  deriveChessTargets,
  fenToBoard,
  getMoveFollowUp,
  isCurrentTurnPiece,
  normalizeChessState,
  resolveChessMove,
  toSquareName,
} from "../chess/rules";
import { GameSetupControls, type GameSetupOption } from "./GameSetupControls";
import { getUIPref, onUIPrefChange } from "../../../shared/uiPreferences";
import { getActiveCharacterName } from "../../../shared/activeCharacter";
import { useI18n } from "../../../shared/i18n";

const AI_OPPONENT: ChessOpponent = "character_ai";

const BOARD_THEMES: Record<string, Record<string, string>> = {
  classic_wood: {},
  cool_grey: {
    "--board-light": "#dee3e6",
    "--board-dark": "#8ca2ad",
    "--board-select": "#f0f070",
    "--board-target-light": "#b8c060",
    "--board-target-dark": "#8a8e3a",
    "--board-coord-light": "#8ca2ad",
    "--board-coord-dark": "#dee3e6",
  },
};

const SQUARE = 54; // default square size
const MIN_SQUARE = 28;

export function ChessPage() {
  const [gameState, setGameState] = useState<ChessState | null>(null);
  const [selected, setSelected] = useState<[number, number] | null>(null);
  const [selectedPiece, setSelectedPiece] = useState<string | null>(null);
  const [selectedMoves, setSelectedMoves] = useState<string[]>([]); // full legal UCI list for the selected piece
  const [loading, setLoading] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [boardTheme, setBoardTheme] = useState(() => getUIPref("activity.board.theme", "classic_wood"));
  const [pieceStyle, setPieceStyle] = useState(() => getUIPref("activity.chess.pieceStyle", "unicode"));
  const [showDebug, setShowDebug] = useState(() => getUIPref("activity.debug", false));
  const [opponent, setOpponent] = useState<ChessOpponent>(AI_OPPONENT);
  const [aiStyle, setAiStyle] = useState<ChessAiStyle>("balanced");
  const { t } = useI18n();

  const opponentOptions: GameSetupOption[] = [
    { value: AI_OPPONENT, label: `${getActiveCharacterName()}执黑 / AI 对手` },
    { value: "human", label: t("activity.gameSetup.opponent.human") },
  ];
  const styleOptions: GameSetupOption[] = [
    { value: "balanced", label: t("activity.gameSetup.style.balanced") },
    { value: "gentle", label: t("activity.gameSetup.style.gentle") },
    { value: "serious", label: t("activity.gameSetup.style.serious") },
    { value: "teaching", label: t("activity.gameSetup.style.teaching") },
  ];

  const boardContainerRef = useRef<HTMLDivElement>(null);
  const [dynamicSquare, setDynamicSquare] = useState(SQUARE);
  const aiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAiTimer = useCallback(() => {
    if (aiTimerRef.current) {
      clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearAiTimer, [clearAiTimer]);

  useEffect(() => {
    const el = boardContainerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      if (w > 0) {
        const fit = Math.floor(w / 8);
        setDynamicSquare(Math.max(MIN_SQUARE, Math.min(SQUARE, fit)));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(
    () =>
      onUIPrefChange((key) => {
        if (key === "activity.board.theme") setBoardTheme(getUIPref("activity.board.theme", "classic_wood"));
        if (key === "activity.chess.pieceStyle") setPieceStyle(getUIPref("activity.chess.pieceStyle", "unicode"));
        if (key === "activity.debug") setShowDebug(getUIPref("activity.debug", false));
      }),
    [],
  );

  const refreshState = useCallback(async () => {
    try {
      const s = await chessApi.state();
      if ("active" in s && s.active === false) {
        setGameState(null);
      } else {
        setGameState(normalizeChessState(s as ChessState));
      }
    } catch {
      setGameState(null);
    }
  }, []);

  useEffect(() => {
    refreshState();
  }, [refreshState]);

  const fireComment = useCallback((sessionId: string) => {
    chessApi
      .comment(sessionId)
      .then((res) => {
        if (!res.comment) return;
        window.dispatchEvent(
          new CustomEvent("activity-companion-push", {
            detail: {
              activityId: "chess",
              sessionId,
              text: res.comment,
              grounding: res.grounding,
            },
          }),
        );
      })
      .catch((e) => console.debug("[chess] comment fetch failed", e));
  }, []);

  const triggerAiMove = useCallback(
    async (sessionId: string) => {
      try {
        const result = await chessApi.aiMove(sessionId);
        setGameState((prev) => normalizeChessState(result, prev));
        fireComment(sessionId);
      } catch (e: any) {
        setError(String(e?.message ?? e));
      } finally {
        setAiThinking(false);
      }
    },
    [fireComment],
  );

  const scheduleAiMove = useCallback(
    (sessionId: string) => {
      setAiThinking(true);
      const delay = 3000 + Math.random() * 5000; // 3–8s thinking window
      aiTimerRef.current = setTimeout(() => {
        aiTimerRef.current = null;
        triggerAiMove(sessionId);
      }, delay);
    },
    [triggerAiMove],
  );

  const handleStart = async () => {
    clearAiTimer();
    setAiThinking(false);
    setLoading(true);
    setError(null);
    setSelected(null);
    setSelectedPiece(null);
    setSelectedMoves([]);
    try {
      const s = await chessApi.start({ opponent, ai_style: aiStyle });
      setGameState(
        normalizeChessState({
          ...s,
          result: null,
          termination: null,
          move_history: [],
          last_move: null,
        }),
      );
    } catch (e: any) {
      setError(String(e?.message ?? e));
    } finally {
      setLoading(false);
    }
  };

  const handleClose = async () => {
    clearAiTimer();
    setAiThinking(false);
    setLoading(true);
    setError(null);
    setSelected(null);
    setSelectedPiece(null);
    setSelectedMoves([]);
    try {
      if (gameState?.session_id) {
        await chessApi.close(gameState.session_id);
      }
      setGameState(null);
    } catch (e: any) {
      setError(String(e?.message ?? e));
    } finally {
      setLoading(false);
    }
  };

  const handleSquareClick = async (row: number, col: number) => {
    if (!gameState || gameState.status !== "active" || loading || aiThinking) return;
    if (gameState.turn === gameState.ai_player) return;

    const board = fenToBoard(gameState.fen);
    const piece = board[row]?.[col] ?? null;
    const sqName = toSquareName(row, col);

    if (!selected) {
      if (isCurrentTurnPiece(piece, gameState.turn)) {
        setSelected([row, col]);
        setSelectedPiece(piece);
        try {
          const { legal_moves } = await chessApi.legalMoves(gameState.session_id!);
          const fromSq = toSquareName(row, col);
          setSelectedMoves(legal_moves.filter((m) => m.startsWith(fromSq)));
        } catch {
          setSelectedMoves([]);
        }
      }
      return;
    }

    const fromSq = toSquareName(selected[0], selected[1]);
    const uci = selectedPiece ? resolveChessMove(sqName, fromSq, selectedPiece, selectedMoves) : null;
    if (uci) {
      const sid = gameState.session_id!;
      setSelected(null);
      setSelectedPiece(null);
      setSelectedMoves([]);
      setLoading(true);
      setError(null);
      try {
        const result = await chessApi.move(sid, uci);
        setGameState((prev) => normalizeChessState(result, prev));
        const followUp = getMoveFollowUp(result);
        if (followUp === "ai") scheduleAiMove(sid);
        else if (followUp === "comment") fireComment(sid);
      } catch (e: any) {
        setError(String(e?.message ?? e));
      } finally {
        setLoading(false);
      }
    } else if (isCurrentTurnPiece(piece, gameState.turn)) {
      setSelected([row, col]);
      setSelectedPiece(piece);
      try {
        const { legal_moves } = await chessApi.legalMoves(gameState.session_id!);
        setSelectedMoves(legal_moves.filter((m) => m.startsWith(sqName)));
      } catch {
        setSelectedMoves([]);
      }
    } else {
      setSelected(null);
      setSelectedPiece(null);
      setSelectedMoves([]);
    }
  };

  const isActive = gameState?.status === "active";
  const isFinished = !isActive && !!gameState?.session_id;

  const displayBoard = fenToBoard(gameState?.fen ?? "8/8/8/8/8/8/8/8 w - - 0 1");
  const selectedSqName = selected ? toSquareName(selected[0], selected[1]) : null;
  const legalTargets = deriveChessTargets(selectedMoves, selectedSqName, selectedPiece, displayBoard);

  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        padding: "28px 32px",
        gap: 20,
        overflowY: "auto",
        background: "var(--paper)",
        color: "var(--ink)",
      }}
    >
      {/* header */}
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 12,
          flexWrap: "wrap",
          minWidth: 0,
        }}
      >
        <div className="serif" style={{ fontSize: 22, fontWeight: 600, letterSpacing: -0.3 }}>
          国际象棋
        </div>
        {gameState?.status && <StatusTag text={gameState.status} ok={isActive} />}
        {gameState?.result && (
          <span
            className="mono"
            style={{
              fontSize: 12,
              color: "var(--accent)",
              fontWeight: 700,
              letterSpacing: 0.5,
            }}
          >
            {gameState.result}
            {gameState.termination ? ` · ${gameState.termination}` : ""}
          </span>
        )}
      </div>

      {/* error */}
      {error && (
        <div
          className="mono activity-game-error"
          style={{
            padding: "8px 12px",
            background: "oklch(0.95 0.05 20)",
            border: "1px solid oklch(0.80 0.10 20)",
            borderRadius: "var(--radius-sm)",
            fontSize: 11,
            color: "oklch(0.40 0.14 20)",
            letterSpacing: 0.5,
          }}
        >
          {error}
        </div>
      )}

      {/* controls */}
      <div
        style={{
          display: "flex",
          gap: 10,
          alignItems: "center",
          flexWrap: "wrap",
        }}
      >
        {!isActive && !isFinished && (
          <GameSetupControls
            opponentOptions={opponentOptions}
            opponentValue={opponent}
            onOpponentChange={(v) => setOpponent(v as ChessOpponent)}
            styleOptions={styleOptions}
            styleValue={aiStyle}
            onStyleChange={(v) => setAiStyle(v as ChessAiStyle)}
            showStyleSelect={opponent === AI_OPPONENT}
            onStart={handleStart}
            startLabel={loading ? t("activity.gameSetup.starting") : t("activity.gameSetup.start")}
            loading={loading}
          />
        )}
        {(isActive || isFinished) && (
          <>
            {isFinished && (
              <Btn variant="solid" onClick={handleStart} disabled={loading}>
                再来一局
              </Btn>
            )}
            <Btn onClick={handleClose} disabled={loading}>
              结束对局
            </Btn>
          </>
        )}
        {isActive && (
          <span
            className="mono"
            style={{
              fontSize: 11.5,
              color: "var(--ink-3)",
              letterSpacing: 0.8,
            }}
          >
            当前回合：{gameState?.turn === "white" ? "♔ 白方" : "♚ 黑方"}
            {aiThinking ? ` · ${getActiveCharacterName()}思考中…` : loading ? " · 等待中…" : ""}
          </span>
        )}
      </div>

      {/* board row: left=board+info, right=companion */}
      <div
        className="activity-game-layout"
        style={{
          display: "flex",
          gap: 24,
          alignItems: "flex-start",
          position: "relative",
        }}
      >
        {/* left: board (responsive) + instructions + move history */}
        <div
          ref={boardContainerRef}
          className="activity-game-board-column"
          style={{
            flex: 1,
            minWidth: 0,
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          <div style={BOARD_THEMES[boardTheme] as CSSProperties}>
            <ChessBoard
              board={displayBoard}
              selected={selected}
              legalTargets={legalTargets}
              onSquareClick={handleSquareClick}
              disabled={!isActive || loading || aiThinking || gameState?.turn === gameState?.ai_player}
              pieceStyle={pieceStyle}
              squareSize={dynamicSquare}
            />
          </div>

          {isActive && (
            <div
              style={{
                padding: "12px 14px",
                background: "var(--paper-2)",
                border: "1px solid var(--paper-edge)",
                borderRadius: "var(--radius-md)",
              }}
            >
              <div
                className="mono"
                style={{
                  fontSize: 10,
                  letterSpacing: 1.2,
                  color: "var(--ink-3)",
                  fontWeight: 600,
                  marginBottom: 8,
                }}
              >
                操作说明
              </div>
              <div style={{ fontSize: 12, color: "var(--ink-2)", lineHeight: 1.8 }}>
                {gameState?.opponent === AI_OPPONENT ? (
                  <>
                    <div>你执白，{getActiveCharacterName()}执黑</div>
                    <div>走完白方等 AI 应手</div>
                  </>
                ) : (
                  <>
                    <div>本地双人裁判模式</div>
                    <div>白方与黑方轮流走棋</div>
                  </>
                )}
              </div>
              <div
                className="mono"
                style={{
                  marginTop: 10,
                  fontSize: 10,
                  color: "var(--ink-3)",
                  letterSpacing: 0.5,
                }}
              >
                点击棋子选中，
                <br />
                再点击目标格移动。
              </div>
            </div>
          )}

          {gameState?.move_history && gameState.move_history.length > 0 && (
            <div
              style={{
                padding: "12px 14px",
                background: "var(--paper-2)",
                border: "1px solid var(--paper-edge)",
                borderRadius: "var(--radius-md)",
                maxHeight: 200,
                overflowY: "auto",
              }}
            >
              <div
                className="mono"
                style={{
                  fontSize: 10,
                  letterSpacing: 1.2,
                  color: "var(--ink-3)",
                  fontWeight: 600,
                  marginBottom: 8,
                }}
              >
                走棋记录
              </div>
              <div className="mono" style={{ fontSize: 11, color: "var(--ink-2)", lineHeight: 1.9 }}>
                {gameState.move_history.map((m: ChessMoveEntry, i) => (
                  <span key={i} style={{ marginRight: 6 }}>
                    {i % 2 === 0 && (
                      <span style={{ color: "var(--ink-4)", marginRight: 2 }}>{Math.floor(i / 2) + 1}.</span>
                    )}
                    {m.san}{" "}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* right: companion sidebar */}
        <CompanionSidebar
          activityId="chess"
          sessionId={gameState?.session_id ?? null}
          sessionActive={isActive}
          sessionFinished={isFinished}
        />
      </div>

      {showDebug && gameState && (
        <div
          className="mono"
          style={{
            padding: "8px 12px",
            background: "var(--paper-2)",
            border: "1px solid var(--paper-edge)",
            borderRadius: "var(--radius-sm)",
            fontSize: 10.5,
            color: "var(--ink-3)",
            letterSpacing: 0.5,
          }}
        >
          session_id: {gameState.session_id ?? "—"} · FEN: {gameState.fen} · sq: {dynamicSquare}
        </div>
      )}
    </div>
  );
}
