/** Taskwell mark: a coin held safe in a well, like the escrow holds the price. */
export function Mark({
  size = 40,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      aria-hidden
    >
      <rect x="4" y="4" width="92" height="92" rx="26" fill="#F0A202" />
      <path
        d="M27 36 V52 a23 23 0 0 0 46 0 V36"
        fill="none"
        stroke="#24163A"
        strokeWidth="10"
        strokeLinecap="round"
      />
      <circle cx="50" cy="47" r="11" fill="#24163A" />
    </svg>
  );
}
