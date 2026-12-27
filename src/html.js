import { parse } from 'parse5'
import { adapter } from 'parse5-htmlparser2-tree-adapter'

export function parseHtml(html) {
  return parse(html, { treeAdapter: adapter })
}
