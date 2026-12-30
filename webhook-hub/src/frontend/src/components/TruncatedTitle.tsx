import { Suspense, lazy, useState } from 'react'

const TruncatedTitlePopover = lazy(() =>
  import('#/components/TruncatedTitlePopover').then((m) => ({
    default: m.TruncatedTitlePopover,
  })),
)

export function TruncatedTitle({
  text,
  className = '',
}: {
  text: string
  className?: string
}) {
  const [activated, setActivated] = useState(false)

  if (!activated) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          setActivated(true)
        }}
        title={text}
        className={`block max-w-full truncate text-left ${className}`}
      >
        {text}
      </button>
    )
  }

  return (
    <Suspense
      fallback={
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          title={text}
          className={`block max-w-full truncate text-left ${className}`}
        >
          {text}
        </button>
      }
    >
      <TruncatedTitlePopover text={text} className={className} defaultOpen />
    </Suspense>
  )
}
