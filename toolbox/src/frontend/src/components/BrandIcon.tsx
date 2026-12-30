export function BrandIcon({ size = 28 }: { size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      fill="none"
      width={size}
      height={size}
      className="shrink-0"
      aria-hidden="true"
    >
      <rect width="128" height="128" rx="32" fill="#0D9488" />
      <g transform="translate(64 64) scale(0.86) translate(-64 -64)">
        <path
          d="M46 44V35C46 31.134 49.134 28 53 28H75C78.866 28 82 31.134 82 35V44"
          stroke="#FFFFFF"
          strokeWidth="7.5"
          strokeLinecap="round"
        />
        <rect x="24" y="43" width="80" height="57" rx="14" fill="#FFFFFF" />
        <path d="M24 65H104" stroke="#0D9488" strokeWidth="5.5" />
        <rect x="52" y="56" width="24" height="18" rx="5" fill="#0D9488" />
        <rect x="57" y="61" width="14" height="8" rx="2.5" fill="#FFFFFF" />
      </g>
    </svg>
  )
}
