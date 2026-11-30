import { describe, expect, it } from 'vitest'
import { CENTER_CELL, applyTextEdit, createInitialCells, toggleCellDone } from './board'
import {
  SHARE_FORMATS,
  SHARE_SIZES,
  buildShareCells,
  fitText,
  getShareFontSizes,
  getShareLayout,
  truncateLine,
  wrapText,
  type MeasureText,
} from './share'

// 가짜 글자 너비: 한·중·일 글자는 글자 크기만큼, 그 밖의 글자는 절반 너비로 본다.
const measure: MeasureText = (text, fontSize) =>
  Array.from(text).reduce(
    (width, char) => width + (/[぀-鿿가-힯]/.test(char) ? fontSize : fontSize / 2),
    0,
  )

describe('getShareLayout', () => {
  it.each(SHARE_FORMATS)('keeps the whole board inside the %s image', (format) => {
    const layout = getShareLayout(format)
    const { width, height } = SHARE_SIZES[format]
    expect(layout.cells).toHaveLength(81)
    for (const cell of layout.cells) {
      expect(cell.x).toBeGreaterThanOrEqual(0)
      expect(cell.y).toBeGreaterThanOrEqual(layout.header.y + layout.header.height)
      expect(cell.x + cell.width).toBeLessThanOrEqual(width)
      expect(cell.y + cell.height).toBeLessThanOrEqual(layout.footer.y)
    }
    expect(layout.footer.y + layout.footer.height).toBeLessThanOrEqual(height)
  })

  it('keeps cells large enough to read on a phone', () => {
    // 1080px 이미지에서 칸이 90px보다 작아지면 휴대폰 화면에서 글자가 너무 작아진다.
    for (const format of SHARE_FORMATS) {
      expect(getShareLayout(format).cellSize).toBeGreaterThanOrEqual(90)
    }
  })

  it('places cells left to right and top to bottom without overlap', () => {
    const { cells } = getShareLayout('portrait')
    expect(cells[1].x).toBeGreaterThan(cells[0].x + cells[0].width)
    expect(cells[9].y).toBeGreaterThan(cells[0].y + cells[0].height)
    // 블록 사이 간격은 칸 사이 간격보다 넓다.
    const cellGap = cells[1].x - (cells[0].x + cells[0].width)
    const blockGap = cells[3].x - (cells[2].x + cells[2].width)
    expect(blockGap).toBeGreaterThan(cellGap)
  })
})

describe('wrapText', () => {
  it('breaks a Korean word longer than a line by character', () => {
    expect(wrapText('매일아침운동하기', 40, 10, measure)).toEqual(['매일아침', '운동하기'])
  })

  it('breaks Korean text at spaces, not inside a word', () => {
    expect(wrapText('계단 이용하기', 50, 10, measure)).toEqual(['계단', '이용하기'])
  })

  it('breaks Chinese and Japanese text by character', () => {
    expect(wrapText('每天早上跑步', 30, 10, measure)).toEqual(['每天早', '上跑步'])
  })

  it('breaks Latin text at spaces', () => {
    expect(wrapText('read ten pages', 50, 10, measure)).toEqual(['read ten', 'pages'])
  })

  it('splits a word longer than a line', () => {
    expect(wrapText('abcdefghij', 25, 10, measure)).toEqual(['abcde', 'fghij'])
  })

  it('keeps line breaks the user typed', () => {
    expect(wrapText('운동\n독서', 100, 10, measure)).toEqual(['운동', '독서'])
  })

  it('returns one empty line for empty text', () => {
    expect(wrapText('   ', 100, 10, measure)).toEqual([''])
  })
})

describe('fitText', () => {
  it('uses the largest font size that fits', () => {
    const fitted = fitText('운동', { width: 100, height: 100 }, [20, 16, 12], measure)
    expect(fitted.fontSize).toBe(20)
    expect(fitted.lines).toEqual(['운동'])
  })

  it('shrinks the font for longer text', () => {
    const text = '가'.repeat(30)
    const fitted = fitText(text, { width: 100, height: 100 }, [20, 16, 12], measure)
    expect(fitted.fontSize).toBeLessThan(20)
    expect(fitted.lines.join('')).toBe(text)
  })

  it('ends with an ellipsis when even the smallest font overflows', () => {
    const fitted = fitText('가'.repeat(70), { width: 90, height: 90 }, [20, 16, 12], measure)
    expect(fitted.fontSize).toBe(12)
    expect(fitted.lines.length).toBe(Math.floor(90 / fitted.lineHeight))
    expect(fitted.lines.at(-1)?.endsWith('…')).toBe(true)
    for (const line of fitted.lines) {
      expect(measure(line, fitted.fontSize)).toBeLessThanOrEqual(90)
    }
  })
})

describe('truncateLine', () => {
  it('fits the ellipsis inside the width', () => {
    const line = truncateLine('가나다라마', 40, 10, measure)
    expect(line).toBe('가나다…')
    expect(measure(line, 10)).toBeLessThanOrEqual(40)
  })
})

describe('getShareFontSizes', () => {
  it('lists sizes from large to small, with the center goal largest', () => {
    const hub = getShareFontSizes('hub', 104)
    const action = getShareFontSizes('action', 104)
    expect(hub[0]).toBeGreaterThan(action[0])
    expect([...action].sort((a, b) => b - a)).toEqual(action)
  })
})

describe('buildShareCells', () => {
  function sampleCells() {
    let cells = createInitialCells()
    cells = applyTextEdit(cells, CENTER_CELL, '건강한 한 해')
    cells = applyTextEdit(cells, 0, '아침 운동')
    cells = toggleCellDone(cells, 0) ?? cells
    return cells
  }

  it('returns 81 cells in board order', () => {
    const shareCells = buildShareCells(sampleCells(), true)
    expect(shareCells.map((cell) => cell.index)).toEqual(
      Array.from({ length: 81 }, (_, index) => index),
    )
    expect(shareCells[CENTER_CELL]).toMatchObject({ kind: 'hub', text: '건강한 한 해' })
  })

  it('shows check marks only when progress is included', () => {
    expect(buildShareCells(sampleCells(), true)[0].done).toBe(true)
    expect(buildShareCells(sampleCells(), false)[0].done).toBe(false)
  })
})
