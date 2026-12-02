import { describe, expect, it } from 'vitest'
import { CENTER_CELL, createInitialCells, type BoardCell } from './board'
import { buildBackup, createBoard, parseBackupFile, type AppData } from './boards'
import {
  MIGRATE_HASH_PREFIX,
  NEW_ORIGIN,
  decodeMigration,
  encodeMigration,
  isOldHost,
  migrationUrl,
  withoutExistingBoards,
} from './migrate'

function cellsWith(entries: Record<number, Partial<BoardCell>>) {
  const cells = createInitialCells()
  for (const [index, cell] of Object.entries(entries)) {
    cells[Number(index)] = { ...cells[Number(index)], ...cell }
  }
  return cells
}

function sampleData(): AppData {
  const first = { ...createBoard('건강', cellsWith({ [CENTER_CELL]: { text: '건강 🏃' } }), 1), id: 'a' }
  const second = { ...createBoard('공부', cellsWith({ 0: { text: '책 읽기', done: true } }), 2), id: 'b' }
  return { boards: [first, second], currentBoardId: 'b', theme: 'dark', colorTheme: 'winter', language: 'ko' }
}

describe('새 주소 이사 (#53)', () => {
  it('옛 주소만 알아본다', () => {
    expect(isOldHost('ninegrid.veriquest.workers.dev')).toBe(true)
    expect(isOldHost('abc123-ninegrid.veriquest.workers.dev')).toBe(false)
    expect(isOldHost('ninegrid.veriquest.kr')).toBe(false)
    expect(isOldHost('localhost')).toBe(false)
  })

  it('넘긴 보드를 그대로 다시 읽는다 (한글·이모지·테마·언어 포함)', async () => {
    const data = sampleData()
    const payload = await encodeMigration(buildBackup(data, 'all'))
    const url = migrationUrl(payload)
    expect(url.startsWith(`${NEW_ORIGIN}/${MIGRATE_HASH_PREFIX}`)).toBe(true)
    expect(payload).toMatch(/^[a-zA-Z0-9_-]+$/)

    const decoded = await decodeMigration(new URL(url).hash)
    expect(decoded).toEqual(parseBackupFile(buildBackup(data, 'all')))
    expect(decoded?.boards).toHaveLength(2)
    expect(decoded?.currentIndex).toBe(1)
    expect(decoded?.colorTheme).toBe('winter')
  })

  it('압축하지 않은 값도 읽는다', async () => {
    const json = JSON.stringify(buildBackup(sampleData(), 'all'))
    const bytes = new TextEncoder().encode(json)
    const base64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const decoded = await decodeMigration(`${MIGRATE_HASH_PREFIX}j${base64}`)
    expect(decoded?.boards).toHaveLength(2)
  })

  it('이사 값이 아니거나 망가진 값은 null', async () => {
    expect(await decodeMigration('')).toBeNull()
    expect(await decodeMigration('#main')).toBeNull()
    expect(await decodeMigration(`${MIGRATE_HASH_PREFIX}zabc`)).toBeNull()
    expect(await decodeMigration(`${MIGRATE_HASH_PREFIX}x123`)).toBeNull()
    const notBackup = btoa(JSON.stringify({ hello: 1 }))
    expect(await decodeMigration(`${MIGRATE_HASH_PREFIX}j${notBackup}`)).toBeNull()
  })

  it('이미 있는 보드는 다시 넣지 않는다', () => {
    const data = sampleData()
    const backup = parseBackupFile(buildBackup(data, 'all'))!
    expect(withoutExistingBoards(backup, data.boards).boards).toHaveLength(0)

    const fresh = withoutExistingBoards(backup, [data.boards[0]])
    expect(fresh.boards.map((board) => board.name)).toEqual(['공부'])
    expect(fresh.currentIndex).toBe(0)

    // 이름이 같아도 칸이 다르면 다른 보드
    const edited = { ...data.boards[1], cells: createInitialCells() }
    expect(withoutExistingBoards(backup, [data.boards[0], edited]).boards).toHaveLength(1)
  })
})
