import { useEffect, useRef, useState } from 'react';
import type * as DooTaskTools from '@dootask/tools';
import { CheckIcon, CopyIcon } from './Icons';

interface CopyButtonProps {
  value: string;
  label?: string;
  shortLabel?: string;
  copiedLabel?: string;
  variant?: 'primary' | 'soft' | 'ghost';
  size?: 'sm' | 'md' | 'cta';
  className?: string;
  isZh?: boolean;
}

/** 宿主内使用原生 toast 提示，独立浏览器访问时由按钮内联反馈 */
async function notify(type: 'success' | 'error', text: string): Promise<void> {
  const tools: typeof DooTaskTools | null = await import('@dootask/tools').catch(() => null);
  if (tools && (await tools.isHosted())) {
    await tools.toast[type](text).catch(() => undefined);
  } else if (type === 'error') {
    window.alert(text);
  }
}

export async function copyTextWithFeedback(
  value: string,
  isZh: boolean,
): Promise<boolean> {
  let ok = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      ok = true;
    }
  } catch {
    ok = false;
  }

  if (!ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand('copy');
      document.body.removeChild(ta);
    } catch {
      ok = false;
    }
  }

  if (ok) {
    await notify('success', isZh ? '已复制' : 'Copied');
  } else {
    await notify('error', isZh ? '复制失败，请手动复制' : 'Copy failed, please copy manually');
  }
  return ok;
}

export function CopyButton({
  value,
  label,
  shortLabel,
  copiedLabel,
  variant = 'primary',
  size = 'sm',
  className = '',
  isZh: isZhProp,
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  const isZh = isZhProp ?? /^zh/i.test(document.documentElement.lang);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    const ok = await copyTextWithFeedback(value, isZh);
    if (ok) {
      setCopied(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
      }, 1800);
    }
  };

  const defaultLabel = label ?? (isZh ? '复制' : 'Copy');
  const resolvedCopied = copiedLabel ?? (isZh ? '已复制' : 'Copied');

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`mcp-copy-btn mcp-copy-btn--${variant} mcp-copy-btn--${size} ${copied ? 'is-copied' : ''} ${className}`.trim()}
      aria-label={copied ? resolvedCopied : defaultLabel}
    >
      {copied ? (
        <CheckIcon width={14} height={14} className="mcp-copy-btn__icon" />
      ) : (
        <CopyIcon width={14} height={14} className="mcp-copy-btn__icon" />
      )}
      {copied ? (
        <span>{resolvedCopied}</span>
      ) : shortLabel ? (
        <>
          <span className="mcp-label-full">{defaultLabel}</span>
          <span className="mcp-label-short">{shortLabel}</span>
        </>
      ) : (
        <span>{defaultLabel}</span>
      )}
    </button>
  );
}
