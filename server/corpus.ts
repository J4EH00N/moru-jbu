import { readFileSync, statSync } from 'node:fs'
import type { Corpus } from '../src/chat/types.ts'

export function corpusReader(file: string, seed: Corpus = { builtAt: '', docs: [] }) {
  let current = seed
  let modified: number | undefined
  return () => {
    const next = statSync(file, { throwIfNoEntry: false })?.mtimeMs
    if (next !== undefined && next !== modified) {
      try {
        const data = JSON.parse(readFileSync(file, 'utf8')) as Corpus
        if (Array.isArray(data.docs) && data.docs.length) {
          // 같은 날 자동 수집한 글은 유지하고 새 배포에서 추가된 URL만 보충한다.
          if (data.builtAt >= seed.builtAt && seed.docs.length) {
            const urls = new Set(data.docs.map(doc => doc.url))
            data.docs.push(...seed.docs.filter(doc => !urls.has(doc.url)))
          }
          current = data.builtAt >= seed.builtAt ? data : seed
          modified = next
        }
      } catch { /* A full crawl may still be writing. Keep the previous snapshot. */ }
    }
    return current
  }
}
