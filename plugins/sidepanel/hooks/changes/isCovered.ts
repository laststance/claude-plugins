import type { ChangesView } from '../../types'

/**
 * Tells whether a menu or the tree lies over the diff. New rows wait until it is gone, so that nothing moves under a press.
 *
 * @param view - What the person chose.
 */
export const isCovered = (view: Pick<ChangesView, 'menu' | 'isTreeOver' | 'layout'>) => view.menu !== null || (view.isTreeOver && !view.layout.isWide)
