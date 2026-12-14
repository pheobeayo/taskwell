export function Wordmark({
  className = "text-2xl",
  accent = "#F0A202",
}: {
  className?: string;
  accent?: string;
}) {
  return (
    <span
      role="img"
      aria-label="Taskwell"
      className={`inline-flex items-end font-display font-extrabold leading-none tracking-[-0.045em] ${className}`}
    >
      <span aria-hidden>task</span>
      <span aria-hidden style={{ color: accent }}>
        well
      </span>
    </span>
  );
}
