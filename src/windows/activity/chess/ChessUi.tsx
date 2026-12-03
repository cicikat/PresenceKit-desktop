import type { MouseEventHandler, ReactNode } from "react";

export function StatusTag({ text, ok }: { text: string; ok?: boolean }) {
  return (
    <span
      className="mono"
      style={{
        display: "inline-block",
        padding: "2px 7px",
        fontSize: 10,
        letterSpacing: 1.2,
        fontWeight: 700,
        background: ok ? "oklch(0.38 0.13 145)" : "var(--ink)",
        color: ok ? "oklch(0.97 0.04 145)" : "var(--paper)",
        borderRadius: "var(--radius-xs)",
        textTransform: "uppercase",
      }}
    >
      {text}
    </span>
  );
}

export function Btn({
  children,
  onClick,
  variant = "ghost",
  disabled,
}: {
  children?: ReactNode;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  variant?: "ghost" | "solid";
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        fontFamily: "inherit",
        fontSize: 12.5,
        padding: "7px 14px",
        borderRadius: "var(--radius-sm)",
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.45 : 1,
        letterSpacing: 0.3,
        transition: "background 0.15s",
        border: variant === "solid" ? "1px solid var(--ink)" : "1px solid var(--paper-edge)",
        background: variant === "solid" ? "var(--ink)" : "var(--paper-2)",
        color: variant === "solid" ? "var(--paper)" : "var(--ink)",
        fontWeight: variant === "ghost" ? 500 : 600,
      }}
    >
      {children}
    </button>
  );
}
