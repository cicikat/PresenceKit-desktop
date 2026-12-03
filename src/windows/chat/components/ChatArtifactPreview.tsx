import { chatThemeFontSize } from "../../../shared/chatAppearance";

type ArtifactPreview = { filename: string; html: string } | null;

export function ChatArtifactPreview({
  artifactPreview,
  onClose,
  closeLabel,
}: {
  artifactPreview: ArtifactPreview;
  onClose: () => void;
  closeLabel: string;
}) {
  if (!artifactPreview) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={artifactPreview.filename}
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        background: "oklch(0.20 0.02 60 / 0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(92vw, 1100px)",
          height: "min(86vh, 900px)",
          background: "var(--paper)",
          border: "1px solid var(--paper-edge)",
          borderRadius: "var(--radius-md)",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 18px 48px oklch(0.30 0.04 60 / 0.28)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "10px 14px",
            borderBottom: "1px solid var(--paper-edge)",
          }}
        >
          <span
            className="mono"
            style={{
              flex: 1,
              fontSize: chatThemeFontSize(11),
              color: "var(--ink-2)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {artifactPreview.filename}
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "transparent",
              border: "1px solid var(--paper-edge)",
              borderRadius: "var(--radius-xs)",
              cursor: "pointer",
              color: "var(--ink-3)",
              padding: "2px 8px",
              fontSize: chatThemeFontSize(11),
            }}
          >
            {closeLabel}
          </button>
        </div>
        <iframe
          sandbox=""
          referrerPolicy="no-referrer"
          title={artifactPreview.filename}
          srcDoc={artifactPreview.html}
          style={{
            width: "100%",
            flex: 1,
            minHeight: 0,
            border: "none",
            background: "#fff",
          }}
        />
      </div>
    </div>
  );
}
