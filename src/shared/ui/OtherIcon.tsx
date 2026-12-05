/** Shared overflow symbol for the rail and preferences. */
export function OtherIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="6" />
      <circle cx="7.5" cy="12" r=".8" fill="currentColor" />
      <circle cx="12" cy="12" r=".8" fill="currentColor" />
      <circle cx="16.5" cy="12" r=".8" fill="currentColor" />
    </svg>
  );
}
