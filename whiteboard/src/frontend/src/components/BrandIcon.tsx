export function BrandIcon({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      fill="none"
      className={`${className} shrink-0 select-none`}
      aria-hidden="true"
    >
      <rect width="128" height="128" rx="32" fill="#5B6EF5" />
      <g transform="translate(64 64) scale(0.85) translate(-64 -64)">
        <rect x="20" y="24" width="88" height="68" rx="12" fill="#FFFFFF" />
        <path
          d="M36 66C44 50 54 50 60 62C66 74 76 74 84 56"
          stroke="#5B6EF5"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="88" cy="44" r="6" fill="#5B6EF5" />
        <path
          d="M44 92L36 108M84 92L92 108M64 92V106"
          stroke="#FFFFFF"
          strokeWidth="7"
          strokeLinecap="round"
        />
      </g>
    </svg>
  )
}
