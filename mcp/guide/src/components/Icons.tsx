import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

function baseProps(props: IconProps): IconProps {
  return {
    width: 16,
    height: 16,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    ...props,
  };
}

/** Official MCP emblem mark derived from logo.svg */
export function McpLogoMark(props: IconProps) {
  return (
    <svg width={17} height={17} viewBox="0 0 200 200" fill="none" aria-hidden="true" {...props}>
      <path
        d="M106.58 42.81c-2.66.5-5.13 1.76-7.1 3.62L38.68 104.79c-2.24 2.1-5.72 2.13-7.99.06a5.4 5.4 0 0 1-1.69-3.75 5.4 5.4 0 0 1 1.62-3.79L91.43 38.94c2.3-2.22 6.97-5.62 13.23-6.65 6.68-1.08 14.26.73 21.43 7.62 6.76 6.48 7.83 13.79 6.94 19.65 7.58-1.14 15.25 1.4 20.66 6.84 7.3 6.99 9.17 14.21 7.98 20.55-1.1 5.97-4.75 10.35-6.98 12.48l-53.71 51.57 14.5 13.93a5.4 5.4 0 0 1 1.63 3.79 5.4 5.4 0 0 1-1.69 3.76c-2.28 2.05-5.74 2.02-7.98-.07l-18.41-17.66a5.4 5.4 0 0 1-1.62-3.75c0-1.42.59-2.77 1.62-3.74l57.62-55.31a12.8 12.8 0 0 0 3.91-6.84c.5-2.61.08-6.43-4.91-11.23-4.41-4.23-8.83-4.35-12.47-3.46-2.21.55-4.32 1.46-6.24 2.7l-.15.08-47.71 45.82c-2.24 2.09-5.7 2.12-7.98.06a5.4 5.4 0 0 1-1.69-3.75 5.4 5.4 0 0 1 1.62-3.79l47.66-45.76.07-.1a14.4 14.4 0 0 0 2.8-6.19c.93-3.69.75-8.01-3.52-12.11-4.8-4.61-8.73-5.01-11.46-4.56Z"
        fill="currentColor"
      />
      <path
        d="M112.6 52.53a5.4 5.4 0 0 1 1.7 3.77 5.4 5.4 0 0 1-1.63 3.8l-47.9 45.9a14.3 14.3 0 0 0-2.95 6.2c-.96 3.59-.8 7.93 3.64 12.2 4.43 4.25 8.89 4.35 12.54 3.46 2.27-.56 4.43-1.5 6.39-2.8l47.89-45.9c2.25-2.1 5.73-2.12 8.01-.06a5.4 5.4 0 0 1 1.71 3.76 5.4 5.4 0 0 1-1.62 3.8l-48.2 46.2c-.16.15-.33.29-.51.42l-.27.23-.65.43a24.3 24.3 0 0 1-9.91 4.31c-6.64 1.57-15.54 1.21-23.44-6.36-7.86-7.54-8.22-16-6.58-22.26a24.2 24.2 0 0 1 4.9-10.07l.2-.25.05-.05 4.49 3.25-4.48-3.26c.14-.18.28-.34.44-.49l48.2-46.19c2.25-2.1 5.74-2.13 8.02-.06Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect width="14" height="14" x="8" y="8" rx="2.5" ry="2.5" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

export function KeyIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="m21 2-9.6 9.6" />
      <path d="m15.5 7.5 3 3L22 7l-3-3" />
    </svg>
  );
}

export function LinkIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

export function TerminalIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <polyline points="4 17 10 11 4 5" />
      <line x1="12" x2="20" y1="19" y2="19" />
    </svg>
  );
}

export function EyeIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M2.06 12.35a1 1 0 0 1 0-.7C3.42 7.75 7.36 5 12 5s8.58 2.75 9.94 6.65a1 1 0 0 1 0 .7C20.58 16.25 16.64 19 12 19s-8.58-2.75-9.94-6.65Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function EyeOffIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M10.73 5.08A10.74 10.74 0 0 1 12 5c4.64 0 8.58 2.75 9.94 6.65a1 1 0 0 1 0 .7 10.6 10.6 0 0 1-1.67 2.88" />
      <path d="M6.61 6.61A10.62 10.62 0 0 0 2.06 11.65a1 1 0 0 0 0 .7C3.42 16.25 7.36 19 12 19a10.6 10.6 0 0 0 5.39-1.61" />
      <line x1="2" x2="22" y1="2" y2="22" />
    </svg>
  );
}

export function XIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="11" cy="11" r="7.5" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export function ShieldCheckIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

export function AlertCircleIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="12" cy="12" r="9.5" />
      <line x1="12" x2="12" y1="8" y2="12.5" />
      <line x1="12" x2="12.01" y1="16" y2="16" />
    </svg>
  );
}

export function SparklesIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M12 3l1.9 4.9L19 9.8l-5.1 1.9L12 16.6l-1.9-4.9L5 9.8l5.1-1.9L12 3Z" />
      <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" />
    </svg>
  );
}

export function CheckSquareIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect width="18" height="18" x="3" y="3" rx="3" />
      <path d="m8.5 12 2.2 2.2L15.8 9" />
    </svg>
  );
}

export function FolderKanbanIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z" />
      <path d="M8 10v4" />
      <path d="M12 10v2" />
      <path d="M16 10v6" />
    </svg>
  );
}

export function FileTextIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="M10 9H8" />
      <path d="M16 13H8" />
      <path d="M16 17H8" />
    </svg>
  );
}

export function MessageSquareIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" />
    </svg>
  );
}

export function FilesIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M20 7h-3a2 2 0 0 1-2-2V2" />
      <path d="M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z" />
      <path d="M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8" />
    </svg>
  );
}

export function LayoutGridIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect width="7" height="7" x="3" y="3" rx="1.5" />
      <rect width="7" height="7" x="14" y="3" rx="1.5" />
      <rect width="7" height="7" x="14" y="14" rx="1.5" />
      <rect width="7" height="7" x="3" y="14" rx="1.5" />
    </svg>
  );
}

export function HelpCircleIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4" />
      <path d="M12 17h.01" />
    </svg>
  );
}
