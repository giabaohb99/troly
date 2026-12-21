// Chia phần chữ (không phải bảng) của tin trả lời thành khối để vẽ dễ đọc: đoạn văn (cách nhau bằng dòng trống),
// danh sách gạch đầu dòng, danh sách số, dòng tiêu đề (# ...). Không dựng HTML; mỗi khối vẫn qua RichText.

export type TextBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'heading'; text: string }
  | { type: 'bullets'; items: string[] }
  | { type: 'numbers'; items: string[]; start: number }

const HEADING = /^\s{0,3}#{1,4}\s+(.+)$/
const BULLET = /^\s{0,3}[-*•]\s+(.+)$/
const NUMBER = /^\s{0,3}(\d{1,3})[.)]\s+(.+)$/

export function splitBlocks(text: string): TextBlock[] {
  const blocks: TextBlock[] = []
  let para: string[] = []
  const flushPara = () => {
    if (para.length) blocks.push({ type: 'paragraph', text: para.join('\n') })
    para = []
  }
  for (const line of text.split('\n')) {
    const last = blocks[blocks.length - 1]
    const heading = HEADING.exec(line)
    const bullet = BULLET.exec(line)
    const number = NUMBER.exec(line)
    if (!line.trim()) {
      flushPara()
    } else if (heading) {
      flushPara()
      blocks.push({ type: 'heading', text: heading[1].trim() })
    } else if (bullet) {
      flushPara()
      if (last?.type === 'bullets' && !para.length) last.items.push(bullet[1])
      else blocks.push({ type: 'bullets', items: [bullet[1]] })
    } else if (number) {
      flushPara()
      if (last?.type === 'numbers') last.items.push(number[2])
      else blocks.push({ type: 'numbers', items: [number[2]], start: Number(number[1]) })
    } else if (!para.length && (last?.type === 'bullets' || last?.type === 'numbers') && /^\s{2,}\S/.test(line)) {
      // Dòng thụt vào ngay dưới một mục: nối vào mục đó.
      last.items[last.items.length - 1] += `\n${line.trim()}`
    } else {
      para.push(line)
    }
  }
  flushPara()
  return blocks
}
