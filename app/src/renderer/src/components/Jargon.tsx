import { LoadingContent } from './LoadingContent'
import { useEffect, useRef, useState } from 'react'
import { BookA, Plus, X } from './Icons'
import { t } from '../../../shared/i18n'
import { addPair, addTerm, MAX_TERM, MAX_TERMS, MAX_PAIRS, type GlossaryPair } from '../../../shared/jargon'

/** Settings → Language: names, products and acronyms the person wants spelled right. Enter adds, Backspace in the empty field takes the last one off */
export function Jargon() {
  const [loaded, setLoaded] = useState(false)
  const [terms, setTerms] = useState<string[]>([])
  const [text, setText] = useState('')
  const [pairs, setPairs] = useState<GlossaryPair[]>([])
  const [heard, setHeard] = useState('')
  const [written, setWritten] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const pairInput = useRef<HTMLInputElement>(null)
  useEffect(() => { void window.yogurt.settings.get().then((p) => { setTerms(p.jargon); setPairs(p.glossary ?? []); setLoaded(true) }) }, [])
  // main cleans the list the same way, so what is shown is what is saved
  const save = (next: string[]) => { setTerms(next); void window.yogurt.settings.setJargon(next) }
  const savePairs = (next: GlossaryPair[]) => { setPairs(next); void window.yogurt.settings.setGlossary(next) }
  const nextPair = addPair(pairs, heard, written)
  const freshPair = nextPair !== pairs
  const addThePair = () => {
    if (freshPair) savePairs(nextPair)
    setHeard(''); setWritten(''); pairInput.current?.focus()
  }
  const next = addTerm(terms, text)
  const fresh = next !== terms
  const full = terms.length >= MAX_TERMS
  const add = () => {
    if (fresh) save(next)
    // a term already there is let go (its chip is right there); with the list full, what was typed stays
    if (fresh || (text.trim() && !full)) setText('')
    input.current?.focus()
  }
  const keys = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); add() }
    else if (e.key === 'Escape' && text) { e.preventDefault(); setText('') }
    else if (e.key === 'Backspace' && !text && terms.length) { e.preventDefault(); save(terms.slice(0, -1)) }
  }
  return (
    <LoadingContent pending={!loaded}><div className="settings-row">
      <span className="settings-permission-icon"><BookA size={17} aria-hidden="true" /></span>
      <div className="settings-row-copy">
        <label htmlFor="jargon-input" className="settings-label">{t('Custom words')}</label>
        <p className="settings-description">{t('Memuar uses these words to spell names and terms in your transcripts and notes.')}</p>
        <div data-testid="jargon-field" className="settings-jargon-field" onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); input.current?.focus() } }}>
          {terms.map((term) => (
            <span key={term.toLowerCase()} data-testid="jargon-chip" className="settings-jargon-chip">
              <span dir="auto">{term}</span>
              <button type="button" aria-label={t('Remove {name}', { name: term })} onClick={() => { save(terms.filter((x) => x !== term)); input.current?.focus() }} className="settings-jargon-remove">
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          ))}
          <input ref={input} id="jargon-input" data-testid="jargon-input" value={text} maxLength={MAX_TERM + 20} autoComplete="off" spellCheck={false}
            role="combobox" aria-expanded={fresh} aria-controls="jargon-suggestions" aria-autocomplete="list" aria-activedescendant={fresh ? 'jargon-suggest' : undefined}
            placeholder={full ? t('The list is full.') : t('Add a term and press Enter')}
            onChange={(e) => setText(e.target.value)} onKeyDown={keys} className="settings-jargon-input" />
          <ul id="jargon-suggestions" role="listbox" aria-label={t('Custom words')} hidden={!fresh} className="settings-jargon-suggest">
            {fresh && (
              // keeps the field focused, so the next term can be typed straight away
              <li id="jargon-suggest" data-testid="jargon-suggest" role="option" aria-selected="true" onMouseDown={(e) => e.preventDefault()} onClick={add} className="settings-jargon-option">
                <Plus size={14} aria-hidden="true" className="shrink-0 text-muted" />
                <span dir="auto" className="truncate">{t('Add "{term}"', { term: next.at(-1)! })}</span>
              </li>
            )}
          </ul>
        </div>
      </div>
    </div>
    <div className="settings-row" data-testid="glossary-row">
      <span className="settings-permission-icon"><BookA size={17} aria-hidden="true" /></span>
      <div className="settings-row-copy">
        <span className="settings-label">{t('Glossary')}</span>
        <p className="settings-description">{t('Explicit replacements for words speech to text hears wrong. They apply to transcripts, summaries and exports.')}</p>
        {pairs.length > 0 && <ul data-testid="glossary-pairs" className="settings-glossary-pairs">
          {pairs.map((p) => <li key={p.from.toLowerCase()} data-testid="glossary-pair" className="settings-jargon-chip">
            <span dir="auto">{p.from} → {p.to}</span>
            <button type="button" aria-label={t('Remove {name}', { name: p.from })} onClick={() => savePairs(pairs.filter((x) => x.from !== p.from))} className="settings-jargon-remove">
              <X size={12} aria-hidden="true" />
            </button>
          </li>)}
        </ul>}
        <div className="settings-glossary-add">
          <input ref={pairInput} data-testid="glossary-heard" value={heard} maxLength={MAX_TERM} placeholder={t('As heard')} spellCheck={false} autoComplete="off" onChange={(e) => setHeard(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addThePair() } }} className="settings-jargon-input" />
          <span aria-hidden="true">→</span>
          <input data-testid="glossary-written" value={written} maxLength={MAX_TERM} placeholder={t('Write as')} spellCheck={false} autoComplete="off" onChange={(e) => setWritten(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addThePair() } }} className="settings-jargon-input" />
          <button type="button" data-testid="glossary-add" disabled={!freshPair || pairs.length >= MAX_PAIRS} onClick={addThePair} className="workspace-button"><Plus size={13} aria-hidden="true" />{t('Add replacement')}</button>
        </div>
      </div>
    </div></LoadingContent>
  )
}
