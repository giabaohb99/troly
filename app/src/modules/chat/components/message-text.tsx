import { cn } from '@/shared/utils/cn'
import { RichText } from '@/shared/components/rich-text'
import { splitBlocks } from '@/shared/utils/text-blocks'
import { splitTables } from '@/shared/utils/text-tables'

// Phần chữ: đoạn văn cách nhau rõ, gạch đầu dòng và danh sách số thành danh sách thật, dòng # thành tiêu đề đậm.
function TextBlocks({ text }: { text: string }) {
  return (
    <>
      {splitBlocks(text).map((block, i) => {
        if (block.type === 'heading')
          return (
            <span key={i} className="mt-1 block font-semibold">
              <RichText text={block.text} />
            </span>
          )
        if (block.type === 'paragraph')
          return (
            <span key={i} className="block">
              <RichText text={block.text} />
            </span>
          )
        const List = block.type === 'bullets' ? 'ul' : 'ol'
        return (
          <List key={i} start={block.type === 'numbers' ? block.start : undefined} className={cn('flex flex-col gap-1 pl-6', block.type === 'bullets' ? 'list-disc' : 'list-decimal')}>
            {block.items.map((item, j) => (
              <li key={j} className="pl-1 marker:text-muted-foreground">
                <RichText text={item} />
              </li>
            ))}
          </List>
        )
      })}
    </>
  )
}

// Chữ trả lời: giữ xuống dòng, in đậm **...**, link và số điện thoại bấm được (QĐ-44); bảng Markdown vẽ thành bảng
// thật, rộng hơn khung thì kéo ngang. Không dựng HTML.
export function MessageText({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-3">
      {splitTables(text).map((part, i) =>
        part.type === 'text' ? (
          <TextBlocks key={i} text={part.value} />
        ) : (
          <span key={i} className="block overflow-x-auto rounded-lg border">
            <table className="w-full border-collapse text-[0.92em] whitespace-normal tabular-nums">
              <thead className="bg-secondary">
                <tr>
                  {part.header.map((h, j) => (
                    <th key={j} className="border-b px-2.5 py-1.5 text-left font-semibold">
                      <RichText text={h} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {part.rows.map((row, r) => (
                  <tr key={r} className="border-b last:border-b-0">
                    {row.map((cell, j) => (
                      <td key={j} className="px-2.5 py-1.5 align-top">
                        <RichText text={cell} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </span>
        ),
      )}
    </div>
  )
}
