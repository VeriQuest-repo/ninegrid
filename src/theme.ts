// 색상 테마 (#43)
// - 기존 theme(light/dark)는 그대로 두고, 계절·연도 테마는 colorTheme 칸에 따로 저장한다.
//   옛 버전(캐시된 PWA·롤백)은 theme이 light/dark가 아니면 보드 목록 전체를 버리므로 theme 값을 넓히지 않는다.
//   옛 버전은 colorTheme을 모르고 무시하므로, 그때는 theme(밝음/어두움)으로 보인다.
// - colorTheme이 없거나 모르는 값이면 기본 테마(theme의 라이트/다크)로 본다. 마이그레이션은 필요 없다.
// - 색은 App.css의 :root[data-color-theme="..."] 변수 블록에 있다.
import type { Theme } from './board'

export const COLOR_THEMES = ['spring', 'summer', 'autumn', 'winter', 'sheep2027', 'minimal', 'minimalDark'] as const
export type ColorTheme = (typeof COLOR_THEMES)[number]

// 화면에서 고르는 테마 9개: 라이트·다크 + 계절·연도 테마 + 미니멀(#69)
export const THEME_CHOICES = ['light', 'dark', ...COLOR_THEMES] as const
export type ThemeChoice = (typeof THEME_CHOICES)[number]

// 색상 테마의 밝음/어두움. 겨울("시린 겨울밤")과 미니멀 다크가 어둡다.
// colorTheme을 고르면 theme에도 이 값을 저장해서, 옛 버전에서도 비슷한 밝기로 보이게 한다.
export const COLOR_THEME_BASE: Record<ColorTheme, Theme> = {
  spring: 'light',
  summer: 'light',
  autumn: 'light',
  winter: 'dark',
  sheep2027: 'light',
  minimal: 'light',
  minimalDark: 'dark',
}

// 색뿐 아니라 모양(표 모양 보드, 테두리 없는 버튼)까지 바꾸는 테마 (#69)
// <html data-style="minimal">로 표시하고, 모양 규칙은 minimal.css에 있다.
export type ThemeStyle = 'minimal'

export function themeStyleOf(colorTheme: ColorTheme | null): ThemeStyle | null {
  return colorTheme === 'minimal' || colorTheme === 'minimalDark' ? 'minimal' : null
}

export function isColorTheme(value: unknown): value is ColorTheme {
  return typeof value === 'string' && (COLOR_THEMES as readonly string[]).includes(value)
}

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return typeof value === 'string' && (THEME_CHOICES as readonly string[]).includes(value)
}

// 저장된 값을 읽는다. 없거나 모르는 값이면 null(기본 테마)
export function parseColorTheme(value: unknown): ColorTheme | null {
  return isColorTheme(value) ? value : null
}

// 저장된 두 칸 → 화면에서 고른 테마
export function themeChoiceOf(theme: Theme, colorTheme: ColorTheme | null): ThemeChoice {
  return colorTheme ?? theme
}

// 화면에서 고른 테마 → 저장할 두 칸
export function themeFieldsOf(choice: ThemeChoice): { theme: Theme; colorTheme: ColorTheme | null } {
  if (isColorTheme(choice)) {
    return { theme: COLOR_THEME_BASE[choice], colorTheme: choice }
  }
  return { theme: choice, colorTheme: null }
}

// 화면에 적용할 밝음/어두움 (data-theme 값)
export function baseThemeOf(theme: Theme, colorTheme: ColorTheme | null): Theme {
  return colorTheme ? COLOR_THEME_BASE[colorTheme] : theme
}
