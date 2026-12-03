// History loading (initial load, retry, scroll-top lazy load) extracted from// ChatPanel.tsx (Phase 2). Receives the panel scope via ctx; see ChatPanel for// the call site. Internal logic is verbatim.
import {
  classifyHistoryError,
  dividerMsg,
  entriesToMsgs,
  newId,
  normalizeForDedup,
  todayStr,
  MAX_WS_MSG_ID_MAPPINGS,
  type ChatMsg,
} from "../chatPanelUtils";
import { useEffect, useCallback } from "react";
import { desktopWake } from "../../../shared/api/backend";
import { shouldSkipDesktopWake, markDesktopWakeFired } from "../../../shared/desktopWakeGate";
import { loadChatLogDates, loadChatLogDay } from "../../../shared/api/backend";
import { classifyHttpError } from "../../../shared/api/httpError";
import { mergeHistoryMessages } from "../chatHistoryMerge";
import { setBoundedMapEntry } from "../correlation";

// Module-level session guard: ChatPanel can remount mid-session (e.g. when Dream opens/closes).
// This flag ensures desktop_wake fires at most once per page/window session regardless of remounts.
let _desktopWakeFired = false;

export function useChatHistorySync(ctx: any) {
  // ── 启动加载 ─────────────────────────────────────────────────────────────

  // 可重入：首次挂载调用一次；ctx.historyStatus 落入 error 后，WS connected / 轮询兜底会再次调用。
  const init = useCallback(
    async (refreshOnly = false) => {
      if (ctx.initInFlightRef.current || ctx.isLoadingMoreRef.current) {
        if (refreshOnly) ctx.historyRefreshPending.current = true;
        return;
      }
      ctx.initInFlightRef.current = true;
      const rereadLoaded = ctx.controlRereadDates.current;
      ctx.controlRereadDates.current = false;
      const mounted = () => ctx.mountedRef.current;
      try {
        const datesResp = await loadChatLogDates();
        if (!mounted()) return;
        ctx.availableDatesRef.current = datesResp.dates; // 倒序，最新在前

        const today = todayStr();
        const dates = ctx.availableDatesRef.current;

        if (dates.length === 0) {
          ctx.setMessages((previous: ChatMsg[]) =>
            previous.filter((item: ChatMsg) => item.delivery || (item.role === "assistant" && !item.historyDate)),
          );
          ctx.loadedDatesRef.current = [];
          ctx.setHistoryStatus({ kind: "empty" });
          ctx.noMoreHistoryRef.current = true;
          ctx.setNoMoreHistory(true);
          return;
        }

        let msgs: ChatMsg[] = [];
        let firstDate: string;
        const previouslyLoaded = ctx.loadedDatesRef.current;

        if (dates.includes(today)) {
          // 拉今日
          const day = await loadChatLogDay(today);
          if (!mounted()) return;
          msgs = entriesToMsgs(today, day.entries, day.raw_fallback);
          ctx.loadedDatesRef.current = [today];
          firstDate = today;

          // 不够 10 条，兜底拉前一天
          if (msgs.filter((m: ChatMsg) => m.role === "user" || m.role === "assistant").length < 10) {
            const todayIdx = dates.indexOf(today);
            const prevDate = dates[todayIdx + 1];
            if (prevDate) {
              const prevDay = await loadChatLogDay(prevDate);
              if (!mounted()) return;
              const prevMsgs = entriesToMsgs(prevDate, prevDay.entries, prevDay.raw_fallback);
              msgs = [...prevMsgs, dividerMsg(today), ...msgs];
              ctx.loadedDatesRef.current = [prevDate, today];
              firstDate = prevDate;
            }
          }
        } else {
          // 今天没聊，直接拉最近一天
          const recentDate = dates[0];
          const day = await loadChatLogDay(recentDate);
          if (!mounted()) return;
          msgs = entriesToMsgs(recentDate, day.entries, day.raw_fallback);
          ctx.loadedDatesRef.current = [recentDate];
          firstDate = recentDate;
        }

        // A visibility change must re-read older loaded pages too, not retain a
        // deleted-page cache after another device restores a round there.
        if (rereadLoaded) {
          for (const date of previouslyLoaded
            .filter((date: string) => date < firstDate && dates.includes(date))
            .sort()
            .reverse()) {
            const day = await loadChatLogDay(date);
            if (!mounted()) return;
            msgs = [...entriesToMsgs(date, day.entries, day.raw_fallback), dividerMsg(firstDate), ...msgs];
            ctx.loadedDatesRef.current = [date, ...ctx.loadedDatesRef.current];
            firstDate = date;
          }
        }

        // A background refresh replaces the recent days while keeping earlier pages already on screen.
        const retainedDates = new Set(
          refreshOnly ? previouslyLoaded.filter((date: string) => date < firstDate && dates.includes(date)) : [],
        );
        ctx.loadedDatesRef.current = [...retainedDates, ...ctx.loadedDatesRef.current];
        const noMore = ctx.loadedDatesRef.current[0] === dates[dates.length - 1];
        ctx.noMoreHistoryRef.current = noMore;
        ctx.setNoMoreHistory(noMore);
        const topMarker: ChatMsg = {
          id: "history:no_more",
          role: "no_more",
          text: "",
          time: 0,
        };
        const recentDivider = dividerMsg(firstDate);

        const historyAssistantCount = msgs.filter((m: ChatMsg) => m.role === "assistant").length;
        console.log(
          "[chat] appendSource: history-replay | phase: init | assistantBubbles:",
          historyAssistantCount,
          "| totalMsgs:",
          msgs.length,
        );
        const knownRequestTurns: ReadonlyMap<string, { turn_id?: string }> = new Map(ctx.recoveryIdentities.current);
        ctx.setMessages((previous: ChatMsg[]) => {
          const earlier = previous.filter((item: ChatMsg) => item.historyDate && retainedDates.has(item.historyDate));
          const history = earlier.length ? [...earlier, recentDivider, ...msgs] : [...msgs];
          if (noMore) history.unshift(previous.find((item: ChatMsg) => item.role === "no_more") ?? topMarker);
          // 原位对账（Phase C.2）：未落盘气泡/工具/实时回复按因果序插回，
          // 已被历史覆盖的轮次不再尾部重推。规则见 chatHistoryMerge.ts。
          return mergeHistoryMessages({ previous, history, knownRequestTurns });
        });

        // Register canonical turn IDs and hashes for WS cross-path dedup.
        const _histInitNow = Date.now();
        const historyIdsByTurn = new Map<string, string[]>();
        for (const _m of msgs) {
          if (_m.role === "assistant") {
            if (_m.turnId) {
              const ids = historyIdsByTurn.get(_m.turnId) ?? [];
              ids.push(_m.id);
              historyIdsByTurn.set(_m.turnId, ids);
            }
            const _h = normalizeForDedup(_m.text);
            if (_h) {
              ctx.recentHistoryHashesRef.current.set(_h, _histInitNow);
              console.log(
                "[chat] appendSource: history-replay-register | phase: init | hash:",
                _h,
                "| textPreview:",
                _m.text.slice(0, 40),
              );
            }
          }
        }
        historyIdsByTurn.forEach((ids: string[], turnId: string) => {
          setBoundedMapEntry(ctx.historyLocalIdsByTurnRef.current, turnId, ids, MAX_WS_MSG_ID_MAPPINGS);
        });
        ctx.reconcileHistory();

        ctx.setHistoryStatus({ kind: "ok" });

        // Phase 2B: 拉取重开问候，每次 window/page session 仅触发一次
        if (!refreshOnly && !_desktopWakeFired) {
          _desktopWakeFired = true;

          // 10min 去抖：跨刷新/重开窗口存活，排除「重登 / F5」误触发的重开问候。
          // 历史加载不受影响（上面已经拉完），只跳过 wake 这一步。
          if (shouldSkipDesktopWake()) {
            console.log("[wake] skip | reason: within WAKE_MIN_GAP_MS of last fired wake");
          } else {
            const lastAssistantMsg = msgs.filter((m: ChatMsg) => m.role === "assistant").slice(-1)[0];
            const historyCursorSec = lastAssistantMsg ? lastAssistantMsg.time / 1000 : undefined;
            console.log("[wake] start | historyCursorSec:", historyCursorSec ?? "none");
            if (mounted()) ctx.setWakeLoading(true);
            try {
              const wakeResp = await desktopWake(historyCursorSec);
              markDesktopWakeFired();
              if (mounted() && wakeResp.reply) {
                ctx.queueHttpReply({ ...wakeResp, reply: wakeResp.reply }, "wake");
              } else if (mounted()) {
                console.log("[wake] HTTP response received, no reply, source:", wakeResp.source);
                ctx.setWakeLoading(false);
              }
            } catch (wakeErr) {
              console.warn("[chat] desktop_wake 失败:", wakeErr);
              if (mounted()) ctx.setWakeLoading(false);
            }
          }
        }
      } catch (err) {
        console.warn("[chat-log] 初始化失败:", err);
        if (mounted()) ctx.setHistoryStatus({ kind: "error", ...classifyHistoryError(err) });
      } finally {
        ctx.initInFlightRef.current = false;
        if (mounted() && ctx.historyRefreshPending.current) {
          ctx.historyRefreshPending.current = false;
          ctx.refreshHistory.current();
        }
      }
    },
    [ctx.reconcileHistory],
  );
  ctx.refreshHistory.current = () => {
    void init(true);
  };

  useEffect(() => {
    ctx.mountedRef.current = true;
    init();
    return () => {
      ctx.mountedRef.current = false;
      ctx.replyFallbacks.clear();
      ctx.chatRequests.clear();
    };
  }, [init]);

  // 兜底重试：ctx.historyStatus 落在 error 时重试 init()，覆盖「先开前端后开后端」场景下 WS
  // connected 事件因某种原因未触发的情况。401 从不自动重试（重试不会让失效 token 自己变好，
  // 引导页会接管界面，见 authGate.ts）；其余错误按指数退避 + 抖动重试，上限 60s，
  // 429 响应带 retry_after 时优先遵守（cc-tasks/35 §2）。
  useEffect(() => {
    if (ctx.historyStatus.kind !== "error") {
      ctx.historyRetryDelayRef.current = 5000;
      ctx.setHistoryRetryCountdown(null);
      return;
    }
    if (ctx.historyStatus.category === "unauthorized") {
      ctx.setHistoryRetryCountdown(null);
      return;
    }
    const classified = classifyHttpError(ctx.historyStatus.detail);
    const nextDelay =
      classified.retryAfterSeconds !== null
        ? classified.retryAfterSeconds * 1000
        : Math.min(ctx.historyRetryDelayRef.current * 2, 60_000);
    ctx.historyRetryDelayRef.current = Math.min(nextDelay, 60_000);
    const jittered = Math.round(ctx.historyRetryDelayRef.current * (0.85 + Math.random() * 0.3));

    let remaining = Math.round(jittered / 1000);
    ctx.setHistoryRetryCountdown(remaining);
    const countdown = setInterval(() => {
      remaining -= 1;
      ctx.setHistoryRetryCountdown(Math.max(remaining, 0));
    }, 1000);
    const retryTimer = setTimeout(() => {
      void init();
    }, jittered);
    return () => {
      clearInterval(countdown);
      clearTimeout(retryTimer);
    };
  }, [ctx.historyStatus, init]);

  // ── 滚顶懒加载 ───────────────────────────────────────────────────────────

  const loadMore = useCallback(async () => {
    if (ctx.initInFlightRef.current || ctx.isLoadingMoreRef.current || ctx.noMoreHistoryRef.current) return;

    const dates = ctx.availableDatesRef.current;
    const loaded = ctx.loadedDatesRef.current;
    if (loaded.length === 0 || dates.length === 0) return;

    const earliestLoaded = loaded[0];
    const earliestIdx = dates.indexOf(earliestLoaded);
    const targetIdx = earliestIdx + 1;

    if (targetIdx >= dates.length) {
      ctx.noMoreHistoryRef.current = true;
      ctx.setNoMoreHistory(true);
      ctx.setMessages((prev: ChatMsg[]) => {
        if (prev[0]?.role === "no_more") return prev;
        return [{ id: newId(), role: "no_more", text: "", time: 0 }, ...prev];
      });
      return;
    }

    const targetDate = dates[targetIdx];

    // 在 ctx.setIsLoadingMore(true) 之前读取高度：indicator 出现会增加高度，
    // 而 ctx.setMessages + ctx.setIsLoadingMore(false) 在 React 18 里合批 render，
    // RAF 触发时 indicator 已消失，所以 oldScrollHeight 必须在 indicator 出现前捕获。
    const scroll = ctx.scrollRef.current;
    const oldScrollHeight = scroll ? scroll.scrollHeight : 0;

    ctx.setLoadMoreError(null);
    ctx.isLoadingMoreRef.current = true;
    ctx.setIsLoadingMore(true);

    try {
      const day = await loadChatLogDay(targetDate);
      const newMsgs = entriesToMsgs(targetDate, day.entries, day.raw_fallback);

      ctx.loadedDatesRef.current = [targetDate, ...loaded];

      const insertMsgs: ChatMsg[] = [];
      insertMsgs.push(...newMsgs);
      insertMsgs.push(dividerMsg(earliestLoaded));

      const loadMoreAssistantCount = newMsgs.filter((m: ChatMsg) => m.role === "assistant").length;
      console.log(
        "[chat] appendSource: history-replay | phase: loadMore | date:",
        targetDate,
        "| assistantBubbles:",
        loadMoreAssistantCount,
      );
      ctx.setMessages((prev: ChatMsg[]) => {
        // 移除顶部可能存在的 no_more 占位
        const withoutNoMore = prev[0]?.role === "no_more" ? prev.slice(1) : prev;
        return [...insertMsgs, ...withoutNoMore];
      });

      // Register loadMore canonical turn IDs and hashes for WS cross-path dedup.
      const _histLmNow = Date.now();
      const historyIdsByTurn = new Map<string, string[]>();
      for (const _m of newMsgs) {
        if (_m.role === "assistant") {
          if (_m.turnId) {
            const ids = historyIdsByTurn.get(_m.turnId) ?? [];
            ids.push(_m.id);
            historyIdsByTurn.set(_m.turnId, ids);
          }
          const _h = normalizeForDedup(_m.text);
          if (_h) {
            ctx.recentHistoryHashesRef.current.set(_h, _histLmNow);
            console.log(
              "[chat] appendSource: history-replay-register | phase: loadMore | hash:",
              _h,
              "| textPreview:",
              _m.text.slice(0, 40),
            );
          }
        }
      }
      historyIdsByTurn.forEach((ids: string[], turnId: string) => {
        setBoundedMapEntry(ctx.historyLocalIdsByTurnRef.current, turnId, ids, MAX_WS_MSG_ID_MAPPINGS);
      });
      ctx.reconcileHistory();

      // 补偿滚动位置
      requestAnimationFrame(() => {
        if (scroll) {
          const newScrollHeight = scroll.scrollHeight;
          scroll.scrollTop = newScrollHeight - oldScrollHeight + scroll.scrollTop;
        }
      });

      // 检查是否到头了
      if (targetIdx >= dates.length - 1) {
        ctx.noMoreHistoryRef.current = true;
        ctx.setNoMoreHistory(true);
        ctx.setMessages((prev: ChatMsg[]) => {
          if (prev[0]?.role === "no_more") return prev;
          return [{ id: "history:no_more", role: "no_more", text: "", time: 0 }, ...prev];
        });
      }
    } catch (err) {
      console.warn("[chat-log] loadMore 失败:", err);
      ctx.setLoadMoreError(classifyHistoryError(err).category);
    } finally {
      ctx.isLoadingMoreRef.current = false;
      ctx.setIsLoadingMore(false);
      if (ctx.mountedRef.current && ctx.historyRefreshPending.current) {
        ctx.historyRefreshPending.current = false;
        ctx.refreshHistory.current();
      }
    }
  }, []);

  const onScroll = useCallback(() => {
    const s = ctx.scrollRef.current;
    if (!s) return;
    ctx.stickToBottomRef.current = s.scrollHeight - s.scrollTop - s.clientHeight < 150;
    if (s.scrollTop < 200) {
      loadMore();
    }
  }, [loadMore]);

  // 消息不足以填满视口时自动补加载（防止内容太少无法触发滚动事件）
  useEffect(() => {
    if (ctx.noMoreHistoryRef.current || ctx.isLoadingMoreRef.current) return;
    const id = requestAnimationFrame(() => {
      const scroll = ctx.scrollRef.current;
      if (
        scroll &&
        !ctx.noMoreHistoryRef.current &&
        !ctx.isLoadingMoreRef.current &&
        scroll.scrollHeight <= scroll.clientHeight
      ) {
        void loadMore();
      }
    });
    return () => cancelAnimationFrame(id);
  }, [ctx.messages.length, loadMore]);
  return { init, loadMore, onScroll };
}
