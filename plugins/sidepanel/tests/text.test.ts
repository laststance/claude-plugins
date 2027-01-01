import { describe, expect, test } from 'claude-code/testing'

import { cellsOf } from '../hooks/utils/cellsOf'
import { cutToCells } from '../hooks/utils/cutToCells'
import { visibleText } from '../hooks/utils/visibleText'

describe('text in the panel', () => {
  test('a control character is drawn as its symbol, so one line of a diff cannot leave the panel empty', () => {
    // Act, Assert
    expect(visibleText('red \u001b[31m bell\u0007 back\rspace\u007f old\u0085')).toBe('red ␛[31m bell␇ back␍space␡ old\ufffd')
  })

  test('a letter that turns the reading direction is drawn as a mark, so code cannot look different from what it is', () => {
    // Act, Assert
    expect(visibleText('if (a\u202e) b')).toBe('if (a\ufffd) b')
  })

  test('a combining mark without a letter gets a dotted circle, or Claude Code would refuse the whole panel', () => {
    // Act, Assert
    expect(visibleText('\u0305// x\nz\u0305 = 1\n\u0651')).toBe('\u25cc\u0305// x\nz\u0305 = 1\n\u25cc\u0651')
  })

  test('a tab reaches to the next fourth column, counted in cells and from the start of each line', () => {
    // Act, Assert
    expect(visibleText('\ta\tb\n構\tc')).toBe('    a   b\n構  c')
  })

  test('a text without control characters comes back unchanged, line feeds included', () => {
    // Act, Assert
    expect(visibleText('構成\n- a…')).toBe('構成\n- a…')
  })

  test('a Japanese letter and an emoji take two cells, a combining mark none', () => {
    // Act, Assert
    expect([cellsOf('menu.rs'), cellsOf('技術構成'), cellsOf('👍'), cellsOf('e\u0301')]).toEqual([7, 8, 2, 1])
  })

  // Measured in Claude Code 2.1.358: the width of a Box that holds the text and nothing else
  for (const [what, texts, cells] of [
    ['an emoji takes two cells, also one outside the emoji blocks', ['✅', '❌', '⚡', '✨', '⭐', '🟢', '🆕', '⏰', '➕', '✌', '🚀'], 2],
    ['a symbol that is drawn as text takes one', ['⚠', '✔', '❤', '→', '🖥', '🌡', '★'], 1],
    ['the same symbol takes two when a sign after it makes it an emoji', ['⚠\ufe0f', '✔\ufe0f', '❤\ufe0f', '🖥\ufe0f'], 2],
    ['a keycap, a flag, a family and a skin colour are one emoji', ['1\ufe0f\u20e3', '🇯🇵', '👨\u200d👩\u200d👧', '👍🏽', '👩🏽\u200d🚀', '🏳\ufe0f\u200d🌈'], 2],
    ['a Korean syllable takes two cells, as one letter and as three', ['한', '\u1112\u1161\u11ab'], 2],
    ['an icon of a terminal font and a letter of a small script take one', ['\ue0b0', '\uf09b', 'ꓐ', 'ꨀ'], 1],
  ] as const) {
    test(what, () => {
      // Act, Assert
      expect(texts.map(text => `${text} ${cellsOf(text)}`)).toEqual(texts.map(text => `${text} ${cells}`))
    })
  }

  test('a line with emoji is cut with the ellipsis, and no emoji is cut in two', () => {
    // Act, Assert
    expect([cutToCells('✅ done', 5), cutToCells('⚠\ufe0f⚠\ufe0f⚠\ufe0f', 4), cutToCells('👨\u200d👩\u200d👧👨\u200d👩\u200d👧', 3)]).toEqual(['✅ d…', '⚠\ufe0f…', '👨\u200d👩\u200d👧…'])
  })

  test('a text that fits is not cut', () => {
    // Act, Assert
    expect(cutToCells('menu.rs', 7)).toBe('menu.rs')
  })

  test('a cut text never takes more cells than it may, also when half a Japanese letter would fit', () => {
    // Act, Assert
    expect([cutToCells('アプリの技術構成', 8), cutToCells('アプリの技術構成', 7)]).toEqual(['アプリ…', 'アプリ…'])
  })

  test('a path loses its start and a file name its middle', () => {
    // Act, Assert
    expect([cutToCells('src-tauri/src/menu.rs', 12, 'start'), cutToCells('SettingsPage.test.tsx', 12, 'middle')]).toEqual(['…src/menu.rs', 'Settin…t.tsx'])
  })

  test('without a cell nothing is drawn', () => {
    // Act, Assert
    expect(cutToCells('menu.rs', 0)).toBe('')
  })
})
