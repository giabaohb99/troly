import { describe, expect, it } from 'vitest'
import { previewKind } from '@/shared/utils/mime'

describe('previewKind (QĐ-69: xem tệp ngay trong app)', () => {
  it('nhận loại theo mime hoặc đuôi tệp', () => {
    expect(previewKind('bao-cao.docx', 'application/octet-stream')).toBe('docx')
    expect(previewKind('tep', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe('xlsx')
    expect(previewKind('Sổ tay.PDF', null)).toBe('pdf')
    expect(previewKind('ghi-chu.md', null)).toBe('markdown')
    expect(previewKind('anh.webp', null)).toBe('image')
    expect(previewKind('ds.csv', 'text/csv')).toBe('text')
  })
  it('Word, Excel đời cũ (.doc, .xls) và loại lạ thì không xem trước', () => {
    expect(previewKind('cu.doc', 'application/msword')).toBeNull()
    expect(previewKind('cu.xls', 'application/vnd.ms-excel')).toBeNull()
    expect(previewKind('nen.zip', 'application/zip')).toBeNull()
  })
})
