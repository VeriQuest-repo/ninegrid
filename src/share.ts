// SNS 공유용 이미지 (#44).
// 화면을 그대로 찍는 'PNG 저장'과 달리, SNS 피드에서 읽기 좋은 크기로 보드를 캔버스에 새로 그린다.
// 배치 계산과 글자 줄바꿈은 순수 함수로 두어 단위 테스트(src/share.test.ts)로 고정하고,
// 색은 화면과 같은 테마 CSS 변수에서 읽는다.
import { CENTER_CELL, getProgress, hasText, type BoardCell } from './board'
import { buildPrintBlocks, type PrintCellKind } from './print'

// square: 정사각형 1:1, portrait: 피드 세로 4:5, story: 스토리 9:16
export type ShareFormat = 'square' | 'portrait' | 'story'

export const SHARE_FORMATS: ShareFormat[] = ['portrait', 'square', 'story']

// 이미지 크기(CSS 픽셀). 저장할 때 SHARE_PIXEL_RATIO배로 그려 확대해도 글자가 깨지지 않게 한다.
export const SHARE_SIZES: Record<ShareFormat, { width: number; height: number }> = {
  square: { width: 1080, height: 1080 },
  portrait: { width: 1080, height: 1350 },
  story: { width: 1080, height: 1920 },
}

export const SHARE_PIXEL_RATIO = 2
export const SHARE_SITE = 'ninegrid.veriquest.workers.dev'

// 바깥 여백·머리글·바닥글 높이. 정사각형은 세로가 짧아 보드를 크게 두려고 조금 줄인다.
const FRAME: Record<ShareFormat, { padding: number; header: number; footer: number }> = {
  square: { padding: 30, header: 80, footer: 44 },
  portrait: { padding: 44, header: 96, footer: 56 },
  story: { padding: 44, header: 96, footer: 56 },
}
const BLOCK_GAP = 12
const CELL_GAP = 4
const CELL_PADDING = 7

export type Rect = { x: number; y: number; width: number; height: number }

export type ShareLayout = {
  width: number
  height: number
  header: Rect
  board: Rect
  footer: Rect
  cellSize: number
  // 81칸의 위치. 인덱스는 보드 칸 인덱스(행 × 9 + 열)와 같다.
  cells: Rect[]
}

export function getShareLayout(format: ShareFormat): ShareLayout {
  const { width, height } = SHARE_SIZES[format]
  const { padding, header: headerHeight, footer: footerHeight } = FRAME[format]
  const maxBoard = Math.min(
    width - padding * 2,
    height - padding * 2 - headerHeight - footerHeight,
  )
  const cellSize = Math.floor((maxBoard - BLOCK_GAP * 2 - CELL_GAP * 6) / 9)
  const boardSize = cellSize * 9 + BLOCK_GAP * 2 + CELL_GAP * 6
  // 머리글·보드·바닥글 묶음을 이미지 가운데에 놓는다.
  const contentHeight = headerHeight + boardSize + footerHeight
  const top = Math.round((height - contentHeight) / 2)
  const left = Math.round((width - boardSize) / 2)

  const cells = Array.from({ length: 81 }, (_, index) => {
    const row = Math.floor(index / 9)
    const column = index % 9
    const offset = (position: number) =>
      position * cellSize +
      Math.floor(position / 3) * BLOCK_GAP +
      (position - Math.floor(position / 3)) * CELL_GAP
    return {
      x: left + offset(column),
      y: top + headerHeight + offset(row),
      width: cellSize,
      height: cellSize,
    }
  })

  return {
    width,
    height,
    header: { x: left, y: top, width: boardSize, height: headerHeight },
    board: { x: left, y: top + headerHeight, width: boardSize, height: boardSize },
    footer: { x: left, y: top + headerHeight + boardSize, width: boardSize, height: footerHeight },
    cellSize,
    cells,
  }
}

// 글자 너비를 재는 함수. 브라우저에서는 canvas의 measureText를, 테스트에서는 가짜 함수를 쓴다.
export type MeasureText = (text: string, fontSize: number) => number

// 중국어·일본어 글자는 글자마다 줄을 바꿀 수 있고, 한글과 라틴 문자는 띄어쓰기에서 바꾼다.
// 한 단어가 한 줄보다 길면 글자 단위로 자른다. 사용자가 넣은 줄바꿈은 그대로 둔다.
export function wrapText(
  text: string,
  maxWidth: number,
  fontSize: number,
  measure: MeasureText,
): string[] {
  const lines: string[] = []

  for (const paragraph of text.trim().split(/\r?\n/)) {
    let line = ''
    // line 안에서 마지막 띄어쓰기 바로 뒤 위치. 그 앞에서 줄을 나눌 수 있다.
    let breakAt = -1

    for (const char of Array.from(paragraph)) {
      const candidate = line + char
      if (line !== '' && measure(candidate, fontSize) > maxWidth && char !== ' ') {
        if (breakAt > 0 && !isCjk(char)) {
          lines.push(line.slice(0, breakAt).trimEnd())
          line = line.slice(breakAt) + char
        } else {
          lines.push(line.trimEnd())
          line = char
        }
        breakAt = -1
        continue
      }
      line = candidate
      if (char === ' ' || isCjk(char)) {
        breakAt = line.length
      }
    }

    const rest = line.trim()
    if (rest !== '' || lines.length === 0) {
      lines.push(rest)
    }
  }

  const filled = lines.filter((line) => line !== '')
  return filled.length > 0 ? filled : ['']
}

// 중국어·일본어는 띄어쓰기가 없어 글자마다 줄을 바꾼다. 한글은 띄어쓰기가 있어 낱말 단위로 바꾼다.
function isCjk(char: string) {
  return /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(char)
}

export type FittedText = {
  lines: string[]
  fontSize: number
  lineHeight: number
}

export const LINE_HEIGHT = 1.22

// 칸 안에 들어가도록 큰 글자부터 차례로 시도하고, 가장 작은 글자에서도 넘치면
// 마지막 줄 끝을 '…'로 줄인다.
export function fitText(
  text: string,
  box: { width: number; height: number },
  fontSizes: number[],
  measure: MeasureText,
): FittedText {
  for (const fontSize of fontSizes) {
    const lineHeight = Math.round(fontSize * LINE_HEIGHT)
    const maxLines = Math.max(1, Math.floor(box.height / lineHeight))
    const lines = wrapText(text, box.width, fontSize, measure)
    if (lines.length <= maxLines && lines.every((line) => measure(line, fontSize) <= box.width)) {
      return { lines, fontSize, lineHeight }
    }
  }

  const fontSize = fontSizes[fontSizes.length - 1]
  const lineHeight = Math.round(fontSize * LINE_HEIGHT)
  const maxLines = Math.max(1, Math.floor(box.height / lineHeight))
  const lines = wrapText(text, box.width, fontSize, measure).slice(0, maxLines)
  lines[lines.length - 1] = truncateLine(lines[lines.length - 1], box.width, fontSize, measure)
  return { lines, fontSize, lineHeight }
}

export function truncateLine(
  line: string,
  maxWidth: number,
  fontSize: number,
  measure: MeasureText,
) {
  const chars = Array.from(line.trimEnd())
  while (chars.length > 0 && measure(`${chars.join('')}…`, fontSize) > maxWidth) {
    chars.pop()
  }
  return `${chars.join('').trimEnd()}…`
}

// 칸 종류별 글자 크기 후보(큰 것부터). 칸 크기(약 100px)에 맞춘 값이다.
export function getShareFontSizes(kind: PrintCellKind, cellSize: number) {
  const scale = cellSize / 104
  const sizes =
    kind === 'hub'
      ? [22, 19, 17, 15, 13]
      : kind === 'action'
        ? [17, 15, 13.5, 12]
        : [18, 16, 14, 12.5]
  return sizes.map((size) => Math.round(size * scale * 10) / 10)
}

export type ShareCell = {
  index: number
  kind: PrintCellKind
  text: string
  done: boolean
}

// 그릴 칸 목록. 인쇄와 같은 칸 분류를 쓰고, 체크 표시는 '달성률 표시'를 켰을 때만 남긴다.
export function buildShareCells(cells: BoardCell[], showProgress: boolean): ShareCell[] {
  return buildPrintBlocks(cells, 'current')
    .flat()
    .sort((a, b) => a.index - b.index)
    .map((cell) => ({
      index: cell.index,
      kind: cell.kind,
      text: cell.text,
      done: showProgress && cell.check === 'done',
    }))
}

// 테마 CSS 변수에서 읽어 오는 색. 색값을 코드에 직접 쓰지 않는다.
export type ShareColors = {
  page: string
  surface: string
  surfaceSoft: string
  ink: string
  muted: string
  line: string
  lineStrong: string
  accent: string
  accentSoft: string
  onAccent: string
  goal: string
  goalInk: string
  sync: string
  meterTrack: string
  meterFill: string
}

export const SHARE_COLOR_VARIABLES: Record<keyof ShareColors, string> = {
  page: '--page',
  surface: '--surface',
  surfaceSoft: '--surface-soft',
  ink: '--ink',
  muted: '--muted',
  line: '--line',
  lineStrong: '--line-strong',
  accent: '--accent',
  accentSoft: '--accent-soft',
  onAccent: '--on-accent',
  goal: '--goal',
  goalInk: '--goal-ink',
  sync: '--sync',
  meterTrack: '--meter-track',
  meterFill: '--meter-fill',
}

export function readShareColors(element: Element): ShareColors {
  const style = getComputedStyle(element)
  return Object.fromEntries(
    Object.entries(SHARE_COLOR_VARIABLES).map(([key, variable]) => [
      key,
      style.getPropertyValue(variable).trim(),
    ]),
  ) as ShareColors
}

export type ShareLabels = {
  // 가운데 목표가 비었을 때 머리글에 쓰는 보드 이름
  boardName: string
  progress: (percent: number) => string
  brand: string
}

export type ShareImageInput = {
  cells: BoardCell[]
  format: ShareFormat
  showProgress: boolean
  colors: ShareColors
  fontFamily: string
  labels: ShareLabels
}

function roundRect(ctx: CanvasRenderingContext2D, rect: Rect, radius: number) {
  ctx.beginPath()
  ctx.roundRect(rect.x, rect.y, rect.width, rect.height, radius)
}

function cellColors(kind: PrintCellKind, done: boolean, colors: ShareColors) {
  if (kind === 'hub') {
    return { fill: colors.accent, ink: colors.onAccent, border: colors.accent }
  }
  if (kind === 'subgoal' || kind === 'title') {
    return { fill: colors.goal, ink: colors.goalInk, border: colors.goal }
  }
  if (done) {
    return { fill: colors.accentSoft, ink: colors.ink, border: colors.accent }
  }
  return { fill: colors.surface, ink: colors.ink, border: colors.line }
}

// 캔버스에 SNS 공유용 이미지를 그린다. 캔버스 크기와 배율은 부르는 쪽에서 정한다.
export function drawShareImage(ctx: CanvasRenderingContext2D, input: ShareImageInput) {
  const { colors, fontFamily, labels } = input
  const layout = getShareLayout(input.format)
  const font = (size: number, weight: number) => `${weight} ${size}px ${fontFamily}`
  const measureWith =
    (weight: number): MeasureText =>
    (text, size) => {
      ctx.font = font(size, weight)
      return ctx.measureText(text).width
    }

  ctx.fillStyle = colors.page
  ctx.fillRect(0, 0, layout.width, layout.height)
  ctx.textBaseline = 'middle'

  // 머리글: 가운데 목표(없으면 보드 이름)와 전체 달성률
  const goal = input.cells[CENTER_CELL].text.trim() || labels.boardName
  const { progress } = getProgress(input.cells)
  const showMeter = input.showProgress && progress !== null
  const meterWidth = showMeter ? 200 : 0
  const headerText = fitText(
    goal,
    { width: layout.header.width - meterWidth - 24, height: layout.header.height - 28 },
    [38, 32, 27, 23],
    measureWith(800),
  )
  ctx.fillStyle = colors.ink
  ctx.textAlign = 'left'
  ctx.font = font(headerText.fontSize, 800)
  const headerMiddle = layout.header.y + (layout.header.height - 14) / 2
  headerText.lines.forEach((line, lineIndex) => {
    const offset = (lineIndex - (headerText.lines.length - 1) / 2) * headerText.lineHeight
    ctx.fillText(line, layout.header.x, headerMiddle + offset)
  })

  if (showMeter) {
    const right = layout.header.x + layout.header.width
    ctx.textAlign = 'right'
    ctx.fillStyle = colors.accent
    ctx.font = font(26, 800)
    ctx.fillText(labels.progress(progress), right, headerMiddle - 12)
    const track = { x: right - meterWidth + 24, y: headerMiddle + 14, width: meterWidth - 24, height: 10 }
    ctx.fillStyle = colors.meterTrack
    roundRect(ctx, track, 5)
    ctx.fill()
    if (progress > 0) {
      ctx.fillStyle = colors.meterFill
      roundRect(ctx, { ...track, width: Math.max(10, (track.width * progress) / 100) }, 5)
      ctx.fill()
    }
  }

  // 81칸
  const shareCells = buildShareCells(input.cells, input.showProgress)
  for (const cell of shareCells) {
    const rect = layout.cells[cell.index]
    const palette = cellColors(cell.kind, cell.done, colors)
    roundRect(ctx, rect, 8)
    ctx.fillStyle = palette.fill
    ctx.fill()
    ctx.lineWidth = cell.done ? 2 : 1
    ctx.strokeStyle = palette.border
    ctx.stroke()

    if (cell.done) {
      // 오른쪽 위 작은 체크 표시
      const size = Math.round(layout.cellSize * 0.17)
      const cx = rect.x + rect.width - size / 2 - 5
      const cy = rect.y + size / 2 + 5
      ctx.fillStyle = colors.accent
      ctx.beginPath()
      ctx.arc(cx, cy, size / 2, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = colors.onAccent
      ctx.lineWidth = 2
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(cx - size * 0.22, cy)
      ctx.lineTo(cx - size * 0.05, cy + size * 0.18)
      ctx.lineTo(cx + size * 0.24, cy - size * 0.16)
      ctx.stroke()
    }

    if (!hasText(cell)) {
      continue
    }
    const weight = cell.kind === 'action' ? 500 : 800
    // 체크 표시와 겹치지 않도록 체크한 칸은 위쪽 여백을 조금 더 둔다.
    const topInset = cell.done ? Math.round(layout.cellSize * 0.17) + 4 : CELL_PADDING
    const box = {
      width: rect.width - CELL_PADDING * 2,
      height: rect.height - CELL_PADDING - topInset,
    }
    const fitted = fitText(
      cell.text,
      box,
      getShareFontSizes(cell.kind, layout.cellSize),
      measureWith(weight),
    )
    ctx.fillStyle = palette.ink
    ctx.textAlign = 'center'
    ctx.font = font(fitted.fontSize, weight)
    const middle = rect.y + topInset + box.height / 2
    fitted.lines.forEach((line, lineIndex) => {
      const offset = (lineIndex - (fitted.lines.length - 1) / 2) * fitted.lineHeight
      ctx.fillText(line, rect.x + rect.width / 2, middle + offset)
    })
  }

  // 바닥글: 서비스 이름과 주소
  ctx.textAlign = 'center'
  ctx.fillStyle = colors.muted
  ctx.font = font(20, 600)
  ctx.fillText(
    `${labels.brand} · ${SHARE_SITE}`,
    layout.footer.x + layout.footer.width / 2,
    layout.footer.y + layout.footer.height / 2 + 6,
  )
}

// 브라우저에서 PNG 파일을 만든다.
export async function createShareImage(input: ShareImageInput): Promise<Blob> {
  const { width, height } = SHARE_SIZES[input.format]
  const canvas = document.createElement('canvas')
  canvas.width = width * SHARE_PIXEL_RATIO
  canvas.height = height * SHARE_PIXEL_RATIO
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('The browser could not draw the image.')
  }
  await document.fonts?.ready
  ctx.scale(SHARE_PIXEL_RATIO, SHARE_PIXEL_RATIO)
  drawShareImage(ctx, input)

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob)
      } else {
        reject(new Error('The browser did not create a PNG image.'))
      }
    }, 'image/png')
  })
}
