import { useId, useMemo, useState } from 'react'
import type { Selection } from '../data/types'
import { searchItems, type SearchItem } from '../lib/search'
import { Icon } from './Icon'

export function SearchBox({ items, onSelect, autoFocus }: {
  items: SearchItem[]; onSelect: (selection: Selection) => void; autoFocus?: boolean
}) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(Boolean(autoFocus))
  const [active, setActive] = useState(-1)
  const results = useMemo(() => searchItems(items, query), [items, query])

  function choose(item: SearchItem) {
    setQuery(item.name)
    setOpen(false)
    setActive(-1)
    onSelect(item.selection)
  }

  return <div className="search-box">
    <label htmlFor={id}>搜尋站點或行政區</label>
    <div className="search-input">
      <Icon name="search" />
      <input id={id} type="search" role="combobox" autoComplete="off" autoFocus={autoFocus}
        placeholder="例如：奇岩、內湖區" value={query} aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined} aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        onFocus={() => setOpen(true)} onBlur={() => { setOpen(false); setActive(-1) }}
        onChange={(event) => { setQuery(event.target.value); setOpen(true); setActive(-1) }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape' && open) {
            event.stopPropagation()
            event.preventDefault()
            setOpen(false)
            setActive(-1)
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
            if (results.length) {
              const next = event.key === 'ArrowDown' ? Math.min(active + 1, results.length - 1)
                : active === -1 ? results.length - 1 : Math.max(active - 1, 0)
              setActive(next)
              document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: 'nearest' })
            }
          }
          if (event.key === 'Enter' && open && results.length) {
            event.preventDefault()
            choose(results[Math.max(0, active)])
          }
        }} />
    </div>
    {open && <div className="search-popover">
      <ul id={`${id}-list`} role="listbox" aria-label="搜尋結果">
        {results.map((item, index) => (
          <li id={`${id}-${index}`} key={`${item.selection.kind}-${item.selection.index}`} role="option"
            aria-selected={index === active} onPointerDown={(event) => event.preventDefault()}
            onClick={() => choose(item)}>
            <span>{item.name}</span><small>{item.context}</small>
          </li>
        ))}
      </ul>
      {results.length === 0 && <p role="status">找不到相符的站點或行政區。</p>}
    </div>}
  </div>
}
