/** A tool of the panel. Each has a folder of its own under `hooks/`, and none knows another. */
export type ToolId = 'changes' | 'side-chat'

/** One tab of the panel. */
export type Tab = {
  /** `tab-1`, `tab-2` and so on; an id is never used twice in a session. */
  id: string
  /** `null` for the `New tab` page, where a tool is picked. */
  tool: ToolId | null
  title: string
  /** Whether a spinner stands in the icon's place. */
  isBusy: boolean
}

/** The space beside the chat: which tabs it has, and which one shows. */
export type Panel = {
  isOpen: boolean
  tabs: Tab[]
  /** The tab that shows; `''` while there are no tabs. */
  activeId: string
  /** The number the next tab's id gets. */
  nextNumber: number
}

/**
 * The main prompt's draft while the panel has the whole window, which Claude Code gives only over an empty prompt.
 *
 * `opening` until the panel is drawn there, `open` until it is drawn beside the chat again, `returning` until the prompt
 * has taken the draft back; `null` otherwise.
 */
export type Whole = { phase: 'opening' | 'open' | 'returning'; draft: string } | null

/** A tool call of a side agent, as the steps of its answer list it. */
export type ChatStep = {
  /** The call's `tool_use_id`. */
  id: string
  tool: string
  summary: string
  isRunning: boolean
}

/** How a turn of a side agent stands. Only one of these at a time; `at` is when it ended. */
export type TurnEnd =
  /**
   * `isStopping`: stop was pressed, and the side agent has not stopped yet. `isAsked`: Retry runs, and the question was in the side
   * agent's conversation before.
   */
  | { kind: 'running'; isStopping: boolean; isAsked: boolean }
  | { kind: 'answered'; at: number }
  /** `at` is `null` when Claude Code was left during the answer, so nobody saw the end. */
  | { kind: 'stopped'; at: number | null }
  /** `isAsked`: the question is in the side agent's conversation, so Retry must not send it again. */
  | { kind: 'failed'; at: number; reason: string; isAsked: boolean }

/** A question and its answer. */
export type ChatTurn = {
  /** `null` when a command or subagent the side agent left running started the turn. */
  question: string | null
  /** Milliseconds since the epoch. Retry sets it anew. */
  askedAt: number
  steps: ChatStep[]
  /** Whether the steps are listed. */
  areStepsShown: boolean
  /** Empty until the turn has ended; what arrives until then is in `live`. */
  answer: string
  /** Whether the side agent was compacted since the answer began: its record no longer has the answer whole. */
  isCompacted: boolean
  end: TurnEnd
}

/** One side chat. */
export type Chat = {
  /** The forked agent; `null` before the first question. */
  agentId: string | null
  turns: ChatTurn[]
  /** Questions typed while an answer runs, oldest first. */
  queue: string[]
  /** What stands in the field, not sent. */
  draft: string
  /**
   * What the field was last given by the mod. The drawing gives it this and not the draft: a letter given back would undo the
   * ones typed since.
   */
  field: string
  /** False when Claude Code could not read the agent back after a restart. */
  isReadable: boolean
  /** The block that stands last on the page, in a chat too long to draw whole; `null` for the newest one. */
  lastBlock: number | null
  /** Whether the view stays at the end while an answer arrives. */
  isFollowing: boolean
  /** The first row that showed when the tab was left, for a view that does not stay at the end; `null` for the end of an earlier part. */
  top: number | null
}

/** The answer that arrives in a side chat. */
export type LiveAnswer = {
  text: string
  /** Whether the model has written nothing since its request went out. */
  isThinking: boolean
}

/** What the last request ran on, in Claude Code's own spelling. */
export type RunsOn = { model: string; effort: string | null }

/** What Changes compares. */
export type Scope = 'branch' | 'unstaged' | 'staged' | 'commit' | 'last-turn'

/** How Changes draws the diff. `auto` follows the width. */
export type DiffStyle = 'auto' | 'unified' | 'split'

/**
 * How Changes is divided at a width. It is kept beside `diffTop`, which counts rows at this width, and a layout that was
 * reached is left later than it was reached.
 */
export type ChangesLayout = {
  /** The cells inside the panel; 0 before the first drawing. */
  columns: number
  /** Whether the tree can stand beside the diff; else it opens over it. */
  isWide: boolean
  isSplit: boolean
}

/** What a record of the files leaves out, by path: files of more than 4 MiB, and repositories inside this one. */
export type LeftOut = Record<string, { kind: 'file' | 'repository'; size: number; mtimeMs: number }>

/** The files of a repository at one moment. */
export type FilesRecord = {
  /** The hash of a Git tree that holds them. */
  tree: string
  leftOut: LeftOut
}

/** The newest turn of the main chat, for Last turn. */
export type Turn = {
  /** Of the turn itself, or of the last one that went on with it because a background task had ended. */
  id: string
  /** The top folder of the repository it runs in. */
  top: string
} & (
  | {
      kind: 'recorded'
      /** A temporary folder with the objects and the index of its records. The next turn deletes it. */
      folder: string
      /** The repository's own objects, which the trees use too. */
      objects: string
      start: FilesRecord
      /** `null` while the turn runs. */
      end: FilesRecord | null
    }
  | { kind: 'unrecorded'; reason: string }
)

/** What the person chose in Changes. The diff itself is read from Git again and never kept. */
export type ChangesView = {
  scope: Scope
  /** The base the person picked, such as `origin/main`; `null` for the repository's default. */
  base: string | null
  /** The full hash of the commit the person picked; `null` for the newest. */
  commit: string | null
  style: DiffStyle
  /** Whether the tree stands beside the diff, where there is room for both. */
  isTreeShown: boolean
  /** Whether the tree lies over the diff, where there is no room for both. */
  isTreeOver: boolean
  /** Which menu is open. */
  menu: 'scope' | 'base' | 'commit' | null
  /** The first entry of the open menu that shows. */
  menuTop: number
  /** What filters the tree: the text in the filter field. */
  filter: string
  /**
   * What the filter field was last given by the mod. The drawing gives it this and not `filter`: a drawing that is later than
   * the keys would put an older text back into the field. It catches up with `filter` whenever the field is not on the screen.
   */
  filterField: string
  /** Whether `Changed files` is open; it starts so. */
  isChangedOpen: boolean
  /** Whether `All files` is open; it starts closed. */
  isAllOpen: boolean
  /** Folders of `Changed files` the person closed. */
  closedFolders: string[]
  /** Folders of `All files` the person opened. */
  openFolders: string[]
  /** Files whose diff is collapsed. */
  collapsedFiles: string[]
  /** Large files the person asked to see. */
  shownLargeFiles: string[]
  /** The file marked in the tree. */
  markedFile: string | null
  /** The first row of the diff that shows, in the rows of `reading` at `layout`. */
  diffTop: number
  layout: ChangesLayout
  /** Which reading of Git in memory shows. It changes in the same write as `diffTop`, so the rows never move by themselves. */
  reading: number
  /** The first row of the tree that shows. */
  treeTop: number
  /** Counts up when something else in memory changed that the drawing shows, which draws the panel again. */
  revision: number
}

declare module 'claude-code' {
  interface PluginState {
    sidepanel: {
      panel: Panel
      whole: Whole
      /** The side chats by tab id. */
      chats: Record<string, Chat>
      /** The answers that arrive now, by tab id. */
      live: Record<string, LiveAnswer>
      /**
       * The ids of everything side chats started, also in closed ones: side agents, their subagents and the commands they left
       * running. The main chat must not hear of any.
       */
      sideTasks: string[]
      /** Who started each of them: the agent's id by the id of what it started. A side agent has nobody here. */
      starters: Record<string, string>
      /** `null` before the first request. */
      runsOn: RunsOn | null
      changes: ChangesView
      /** `null` before the first turn. */
      turn: Turn | null
    }
  }
}
