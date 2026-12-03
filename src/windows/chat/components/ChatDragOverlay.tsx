import { chatThemeFontSize } from "../../../shared/chatAppearance";

export function ChatDragOverlay({ isDraggingOver }: { isDraggingOver: boolean }) {
  if (!isDraggingOver) return null;

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: "oklch(0.95 0.04 60 / 0.85)",
        border: "3px dashed oklch(0.55 0.13 60)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 100,
        pointerEvents: "none",
        borderRadius: "inherit",
      }}
    >
      <div
        className="serif"
        style={{
          fontSize: chatThemeFontSize(18),
          fontWeight: 600,
          color: "var(--ink)",
          letterSpacing: 0.5,
        }}
      >
        松开发送文件
      </div>
    </div>
  );
}
