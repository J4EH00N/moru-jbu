import { readFileSync, statSync } from 'node:fs'
import type { Corpus } from '../src/chat/types.ts'

export function corpusReader(file: string) {
  let current: Corpus = { builtAt: '', docs: [] }
  let modified: number | undefined
  return () => {
    const next = statSync(file, { throwIfNoEntry: false })?.mtimeMs
    if (next !== undefined && next !== modified) {
      try {
        const data = JSON.parse(readFileSync(file, 'utf8')) as Corpus
        if (Array.isArray(data.docs) && data.docs.length) {
          current = data
          modified = next
        }
      } catch { /* A full crawl may still be writing. Keep the previous snapshot. */ }
    }
    return current
  }
}
