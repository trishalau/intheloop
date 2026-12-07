import OpenCC from 'opencc-js/t2cn'

const traditionalToSimplified = OpenCC.Converter({ from: 't', to: 'cn' })

/** Convert Traditional Chinese characters to Simplified, preserving other text. */
export function toSimplifiedChinese(text: string): string {
  return traditionalToSimplified(text)
}
