// The app's own words in the suite's eight languages. The key is the English,
// so English needs no file and a missing translation falls back to it. The
// knowledge base (src/knowledge) speaks the same eight.
import { useMemo } from 'react'
import { useLanguage } from '@unisim/sdk'
import de, { type Key } from './de'
import es from './es'
import fr from './fr'
import it from './it'
import ptBR from './pt-BR'
import ptPT from './pt-PT'
import tr from './tr'

export type { Key }
type Vars = Record<string, string | number>

const DICTS: Record<string, Record<Key, string>> = { de, es, fr, it, 'pt-BR': ptBR, 'pt-PT': ptPT, tr }

export function translate(lang: string, text: string, vars?: Vars): string {
  const dict = DICTS[lang] ?? DICTS[lang.split('-')[0]] ?? (lang.startsWith('pt') ? ptPT : undefined)
  const out = (dict as Record<string, string> | undefined)?.[text] ?? text
  return vars ? out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : out
}

export function useT() {
  const { language } = useLanguage()
  return useMemo(() => ({
    /** A line written in the code: checked against the dictionaries. */
    t: (key: Key, vars?: Vars) => translate(language, key, vars),
    /** A line held as data (a source's name, an error message): as it is when unknown. */
    tr: (text: string) => translate(language, text),
    /** For dates: the SDK's plain `en` means the device's own English. */
    locale: language === 'en' ? undefined : language,
  }), [language])
}
