import { describe, expect, test } from 'claude-code/testing'

import { isNonWritingMcpTool } from '../hooks/utils/isNonWritingMcpTool'

describe('isNonWritingMcpTool', () => {
  test('finds a tool that reads by a word of its own name that starts with a reading verb', () => {
    // Arrange
    const toolNames = [
      'mcp__github__get_file_contents',
      'mcp__serena__read_memory',
      'mcp__serena__list_memories',
      'mcp__serena__search_for_pattern',
      'mcp__serena__find_symbol',
      'mcp__x__view_page',
      'mcp__x__show_item',
      'mcp__x__describe_table',
      'mcp__x__query_rows',
    ]

    // Act
    const results = toolNames.map(toolName => isNonWritingMcpTool(toolName))

    // Assert
    expect(results).toEqual([true, true, true, true, true, true, true, true, true])
  })

  test('finds a reading verb that is not the first word, and one written in camel case', () => {
    // Arrange
    const toolNames = [
      'mcp__obsidian__obsidian_get_file_contents',
      'mcp__obsidian__obsidian_list_files_in_vault',
      'mcp__files__getFile',
      'mcp__files__readFile',
      'mcp__files__list-files',
    ]

    // Act
    const results = toolNames.map(toolName => isNonWritingMcpTool(toolName))

    // Assert
    expect(results).toEqual([true, true, true, true, true])
  })

  test('finds a tool that deletes', () => {
    // Arrange
    const toolNames = ['mcp__obsidian__obsidian_delete_file', 'mcp__files__remove_file', 'mcp__files__deleteFile']

    // Act
    const results = toolNames.map(toolName => isNonWritingMcpTool(toolName))

    // Assert
    expect(results).toEqual([true, true, true])
  })

  test('does not find a tool that writes', () => {
    // Arrange
    const toolNames = [
      'mcp__serena__create_text_file',
      'mcp__serena__replace_content',
      'mcp__serena__replace_in_files',
      'mcp__github__create_or_update_file',
      'mcp__github__push_files',
      'mcp__obsidian__obsidian_put_content',
      'mcp__obsidian__obsidian_append_content',
      'mcp__obsidian__obsidian_patch_content',
      'mcp__files__write',
      'mcp__files__saveFile',
    ]

    // Act
    const results = toolNames.map(toolName => isNonWritingMcpTool(toolName))

    // Assert
    expect(results).toEqual([false, false, false, false, false, false, false, false, false, false])
  })

  test('does not find a tool that writes even when a word of its name reads', () => {
    // Arrange
    const toolNames = [
      'mcp__x__search_and_replace',
      'mcp__x__find_and_replace',
      'mcp__x__get_or_create_file',
      'mcp__x__write_readme',
      'mcp__x__searchReplace',
      'mcp__x__list_and_update',
      'mcp__x__delete_and_create',
    ]

    // Act
    const results = toolNames.map(toolName => isNonWritingMcpTool(toolName))

    // Assert
    expect(results).toEqual([false, false, false, false, false, false, false])
  })

  test('does not read the name of the server as a word of the tool', () => {
    // Arrange
    const toolNames = ['mcp__search__write_file', 'mcp__get_things__save', 'mcp__list__create_file']

    // Act
    const results = toolNames.map(toolName => isNonWritingMcpTool(toolName))

    // Assert
    expect(results).toEqual([false, false, false])
  })

  test('reads the tools that inspect, parse, check or fetch as non-writing', () => {
    // Arrange
    const toolNames = [
      'mcp__rea__inspect_artifact',
      'mcp__firecrawl__firecrawl_parse',
      'mcp__x__check_file',
      'mcp__x__fetch_page',
      'mcp__x__validate_schema',
    ]

    // Act
    const results = toolNames.map(toolName => isNonWritingMcpTool(toolName))

    // Assert
    expect(results).toEqual([true, true, true, true, true])
  })

  test('reads a tool that writes something that is not a file as non-writing, unless its name also names a file', () => {
    // Arrange
    const toolNames = [
      'mcp__github__add_comment_to_pending_review',
      'mcp__github__create_pull_request_review',
      'mcp__github__create_issue',
      'mcp__github__create_branch',
      'mcp__github__create_or_update_file',
      'mcp__github__push_files',
      'mcp__x__create_issue_attachment_file',
    ]

    // Act
    const results = toolNames.map(toolName => isNonWritingMcpTool(toolName))

    // Assert
    expect(results).toEqual([true, true, true, true, false, false, false])
  })
})
