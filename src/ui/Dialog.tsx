import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Icon } from './Icon'

export function Dialog({ title, children, onClose, variant }: {
  title: string; children: ReactNode; onClose: () => void; variant?: 'controls' | 'search'
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useLayoutEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
    return () => { if (element?.open) element.close() }
  }, [])
  return <dialog ref={dialog} className={`dialog ${variant ? `dialog--${variant}` : ''}`} aria-labelledby={heading}
    onCancel={(event) => { event.preventDefault(); onClose() }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div className="dialog-content">
      <header className="panel-header"><h2 id={heading}>{title}</h2>
        <button type="button" className="icon-button" aria-label={`關閉${title}`} onClick={onClose}><Icon name="close" /></button>
      </header>
      {children}
    </div>
  </dialog>
}
