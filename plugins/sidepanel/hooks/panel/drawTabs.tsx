import type { Elements } from 'claude-code'

import type { TabCell } from './layoutTabs'

/** What a press in the strip does. */
type Actions = { show: (id: string) => Promise<void>; close: (id: string) => Promise<void>; add: () => Promise<void>; toggleWhole: () => Promise<void> }

/**
 * Names the spinner of a tab in the drawing, by which a click on it is known.
 *
 * @param id - The tab.
 */
export const spinnerKey = (id: string) => `spinner-${id}`

/**
 * Draws the row of tabs over a tool; the panel's drawing calls it.
 *
 * @param elements - The terminal's elements.
 * @param tabs - The tabs that fit, from `layoutTabs`.
 * @param actions - What the presses do.
 * @returns One row: the tabs, `+`, and `⤢` at the right edge.
 */
export function drawTabs({ Box, Button, Client, Text }: Elements['terminal'], tabs: readonly TabCell[], actions: Actions) {
  return (
    <Box height={1} justifyContent="space-between">
      <Box columnGap={2}>
        {tabs.map(tab => (
          <Box key={`tab-box-${tab.id}`} backgroundColor={tab.isActive ? 'userMessageBackground' : undefined} hover={{ backgroundColor: 'userMessageBackground' }}>
            {tab.isBusy ? (
              <Box width={1} marginRight={1}>
                <Client key={spinnerKey(tab.id)} module="../utils/spinner.tsx" width={1} height={1} props={{}} />
              </Box>
            ) : null}
            <Button key={`show-${tab.id}`} plain onPress={() => actions.show(tab.id)}>
              <Text color={tab.isActive ? 'text' : 'inactive'} bold={tab.isActive}>
                {[tab.isBusy ? '' : tab.icon, tab.title].filter(part => part !== '').join(' ')}
              </Text>
            </Button>
            {tab.isActive ? (
              <Box marginLeft={1}>
                <Button key={`close-${tab.id}`} plain onPress={() => actions.close(tab.id)}>
                  ×
                </Button>
              </Box>
            ) : null}
          </Box>
        ))}
        <Box key="add-box" hover={{ scope: 'tip-add' }}>
          <Button key="add" plain onPress={actions.add}>
            +
          </Button>
        </Box>
      </Box>
      <Button key="whole" plain onPress={actions.toggleWhole}>
        ⤢
      </Button>
    </Box>
  )
}
