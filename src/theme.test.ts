// App.css를 직접 읽어 대비를 검사한다. (Vitest는 CSS를 빈 문자열로 불러오므로 파일로 읽는다.)
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  COLOR_THEMES,
  THEME_CHOICES,
  baseThemeOf,
  isColorTheme,
  parseColorTheme,
  themeChoiceOf,
  themeFieldsOf,
  themeStyleOf,
} from './theme'

describe('테마 고르기 ↔ 저장 칸', () => {
  it('라이트·다크는 theme만 쓰고 colorTheme은 비운다', () => {
    expect(themeFieldsOf('light')).toEqual({ theme: 'light', colorTheme: null })
    expect(themeFieldsOf('dark')).toEqual({ theme: 'dark', colorTheme: null })
  })

  it('계절 테마는 밝음/어두움을 theme에 함께 저장한다 (겨울·미니멀 다크만 어둡다)', () => {
    expect(themeFieldsOf('spring')).toEqual({ theme: 'light', colorTheme: 'spring' })
    expect(themeFieldsOf('winter')).toEqual({ theme: 'dark', colorTheme: 'winter' })
    expect(themeFieldsOf('sheep2027')).toEqual({ theme: 'light', colorTheme: 'sheep2027' })
    expect(themeFieldsOf('minimal')).toEqual({ theme: 'light', colorTheme: 'minimal' })
    expect(themeFieldsOf('minimalDark')).toEqual({ theme: 'dark', colorTheme: 'minimalDark' })
  })

  it('저장 칸을 다시 고른 테마로 바꾸면 같은 값이 된다', () => {
    for (const choice of THEME_CHOICES) {
      const { theme, colorTheme } = themeFieldsOf(choice)
      expect(themeChoiceOf(theme, colorTheme)).toBe(choice)
    }
  })

  it('화면 밝음/어두움은 계절 테마를 따른다', () => {
    expect(baseThemeOf('light', 'winter')).toBe('dark')
    expect(baseThemeOf('dark', 'autumn')).toBe('light')
    expect(baseThemeOf('dark', null)).toBe('dark')
  })

  it('모양까지 바꾸는 테마는 미니멀 두 가지뿐이다 (#69)', () => {
    expect(COLOR_THEMES.filter((name) => themeStyleOf(name) === 'minimal')).toEqual(['minimal', 'minimalDark'])
    expect(themeStyleOf(null)).toBeNull()
  })

  it('모르는 값은 기본 테마(null)로 본다', () => {
    expect(parseColorTheme('summer')).toBe('summer')
    expect(parseColorTheme('light')).toBeNull()
    expect(parseColorTheme(undefined)).toBeNull()
    expect(isColorTheme(42)).toBe(false)
  })
})

// ---- 대비 검사 (WCAG AA): 글자 4.5:1, 그래픽 3:1 ----

const css = readFileSync(new URL('./App.css', import.meta.url), 'utf8')

function block(selector: string) {
  const start = css.indexOf(`${selector} {`)
  expect(start, selector).toBeGreaterThanOrEqual(0)
  const body = css.slice(start, css.indexOf('}', start))
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map(([, name, value]) => [name, value]),
  )
}

const LIGHT = block(':root')
const DARK = { ...LIGHT, ...block(':root[data-theme="dark"]') }
const THEMES: Record<string, Record<string, string>> = { light: LIGHT, dark: DARK }
for (const colorTheme of COLOR_THEMES) {
  const base = baseThemeOf('light', colorTheme) === 'dark' ? DARK : LIGHT
  THEMES[colorTheme] = { ...base, ...block(`:root[data-color-theme="${colorTheme}"]`) }
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

// [글자(또는 그래픽), 배경, 기준]
const PAIRS: [string, string, number][] = [
  ['ink', 'surface', 4.5],
  ['ink', 'page', 4.5],
  ['ink', 'goal', 4.5],
  ['ink', 'accent-soft', 4.5],
  ['muted', 'surface', 4.5],
  ['muted', 'page', 4.5],
  ['faint', 'surface', 4.5],
  ['faint', 'surface-soft', 4.5],
  ['accent', 'surface', 4.5],
  ['accent-strong', 'surface', 4.5],
  ['accent-strong', 'accent-soft', 4.5],
  ['on-accent', 'accent', 4.5],
  ['on-accent', 'accent-strong', 4.5],
  ['goal-ink', 'goal', 4.5],
  ['danger', 'surface', 4.5],
  ['focus-ring', 'page', 3],
  ['focus-ring', 'surface', 3],
  ['meter-fill', 'surface', 3],
]

// 계절·연도 테마는 기본 색 변수를 모두 덮어써야 한다. (빠지면 라이트/다크 색이 섞여 보인다)
// 인쇄 색(--print-*)과 고르기 창 색 점(--swatch-*)은 테마와 상관없이 같은 값을 쓴다.
function variableNames(selector: string) {
  const start = css.indexOf(`${selector} {`)
  const body = css.slice(start, css.indexOf('}', start))
  return [...body.matchAll(/--([\w-]+):/g)]
    .map(([, name]) => name)
    .filter((name) => !name.startsWith('print-') && !name.startsWith('swatch-'))
}

it.each(COLOR_THEMES)('%s 테마는 기본 색 변수를 모두 정한다', (colorTheme) => {
  const names = variableNames(`:root[data-color-theme="${colorTheme}"]`)
  expect(names.sort()).toEqual(variableNames(':root').sort())
})

describe.each(Object.keys(THEMES))('%s 테마 대비', (name) => {
  const colors = THEMES[name]

  it('모든 색 변수가 있다', () => {
    for (const [fg, bg] of PAIRS) {
      expect(colors[fg], `${name} --${fg}`).toBeDefined()
      expect(colors[bg], `${name} --${bg}`).toBeDefined()
    }
  })

  it.each(PAIRS)('--%s / --%s ≥ %s', (fg, bg, min) => {
    expect(contrast(colors[fg], colors[bg])).toBeGreaterThanOrEqual(min)
  })
})
