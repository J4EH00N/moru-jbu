// 문장을 384차원 벡터로 바꾼다. multilingual-e5-small(int8, 118MB)은 처음 쓸 때 한 번 내려받아 캐시한다.
// e5는 질문에 'query: ', 자료와 주제 설명에 'passage: '를 붙여야 제 성능이 난다.
import type { FeatureExtractionPipeline } from '@huggingface/transformers'

export type Embed = (texts: string[], kind: 'query' | 'passage') => Promise<Float32Array[]>

let extractor: Promise<FeatureExtractionPipeline> | undefined

// 무거운 라이브러리라 첫 질문 때 불러온다. 내려받기에 실패하면 다음 요청에서 다시 시도한다.
const load = () => import('@huggingface/transformers')
  .then(t => t.pipeline('feature-extraction', 'Xenova/multilingual-e5-small', { dtype: 'q8' }))
  .catch(error => { extractor = undefined; throw error })

export const embed: Embed = async (texts, kind) => {
  extractor ??= load()
  const out = await (await extractor)(texts.map(t => `${kind}: ${t}`), { pooling: 'mean', normalize: true })
  const size = out.dims.at(-1)!
  const data = out.data as Float32Array
  return texts.map((_, i) => data.slice(i * size, (i + 1) * size))
}
