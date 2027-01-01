import type { Elements } from 'claude-code'

import { cellsOf } from '../../utils/cellsOf'
import { cutToCells } from '../../utils/cutToCells'
import { fileTag } from '../layout/fileTag'
import { visibleName } from '../layout/visibleName'
import type { ChangedFile } from '../types'
import { drawCounts } from './drawCounts'

/**
 * Draws a file's header: its tag, the dim folder, the bright name, and the counts at the right edge. A path that is too long
 * loses its beginning. `drawDiff` calls it for the header in the list and for the one that stays at the top.
 *
 * @param elements - The terminal's elements.
 * @param file - The file.
 * @param columns - The cells of the row.
 */
export function drawHeader(elements: Elements['terminal'], file: ChangedFile, columns: number) {
  const { Box, Text } = elements
  const tag = fileTag(file.path)
  const name = visibleName(file.path.slice(file.path.lastIndexOf('/') + 1))
  const folder = visibleName(file.path.slice(0, file.path.lastIndexOf('/') + 1))
  const before = file.oldPath === null ? '' : `${visibleName(file.oldPath)} → `
  // The tag with its blank, a blank before the counts, and the counts
  const room = Math.max(1, columns - 3 - 1 - `+${file.added} -${file.removed}`.length)
  const path = cutToCells(`${before}${folder}${name}`, room, 'start')
  // The name is at the end, so it is what is left longest
  const dim = cellsOf(path) > cellsOf(name) ? path.slice(0, path.length - name.length) : ''
  return (
    <Box height={1} width={columns} justifyContent="space-between" backgroundColor="userMessageBackground">
      <Box>
        <Text color={tag.color}>{tag.letters} </Text>
        <Text color="inactive">{dim}</Text>
        <Text color="text">{path.slice(dim.length)}</Text>
      </Box>
      {drawCounts(elements, file)}
    </Box>
  )
}
