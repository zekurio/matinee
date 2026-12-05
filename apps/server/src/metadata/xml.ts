import { text } from "./types"

export type XmlNode = {
  tag: string
  attrs: Map<string, string>
  text: string
  children: XmlNode[]
}

const NAMED_ENTITIES = new Map<string, string>([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", " "],
])

function decodeEntities(raw: string): string {
  if (!raw.includes("&")) return raw
  return raw.replace(
    /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g,
    (match, body: string) => {
      if (body.startsWith("#x") || body.startsWith("#X")) {
        const code = Number.parseInt(body.slice(2), 16)
        return Number.isInteger(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match
      }
      if (body.startsWith("#")) {
        const code = Number.parseInt(body.slice(1), 10)
        return Number.isInteger(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match
      }
      return NAMED_ENTITIES.get(body.toLowerCase()) ?? match
    },
  )
}

function parseAttributes(raw: string): Map<string, string> {
  const attrs = new Map<string, string>()
  const pattern = /([a-zA-Z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  for (const match of raw.matchAll(pattern)) {
    const name = match[1]?.toLowerCase()
    const value = match[2] ?? match[3] ?? ""
    if (name) attrs.set(name, decodeEntities(value))
  }
  return attrs
}

/**
 * Small, fault-tolerant, zero-dependency XML tree parser for Kodi/Jellyfin
 * `.nfo` files. Handles UTF-8 BOM, XML declarations, comments, CDATA blocks,
 * attributes, self-closing tags, and multiple root blocks.
 */
export function parseXmlRoots(input: string): XmlNode[] {
  const src = input.startsWith("\uFEFF") ? input.slice(1) : input
  const roots: XmlNode[] = []
  const stack: XmlNode[] = []
  let pos = 0

  const appendText = (chunk: string) => {
    const top = stack.at(-1)
    if (top) top.text += chunk
  }

  while (pos < src.length) {
    const lt = src.indexOf("<", pos)
    if (lt === -1) {
      appendText(decodeEntities(src.slice(pos)))
      break
    }
    if (lt > pos) {
      appendText(decodeEntities(src.slice(pos, lt)))
    }
    // Comment: <!-- ... -->
    if (src.startsWith("<!--", lt)) {
      const end = src.indexOf("-->", lt + 4)
      pos = end === -1 ? src.length : end + 3
      continue
    }
    // CDATA: <![CDATA[ ... ]]>
    if (src.startsWith("<![CDATA[", lt)) {
      const end = src.indexOf("]]>", lt + 9)
      if (end === -1) {
        appendText(src.slice(lt + 9))
        break
      }
      appendText(src.slice(lt + 9, end))
      pos = end + 3
      continue
    }
    // Processing instruction: <? ... ?>
    if (src.startsWith("<?", lt)) {
      const end = src.indexOf("?>", lt + 2)
      pos = end === -1 ? src.length : end + 2
      continue
    }
    // Doctype / declaration: <! ... >
    if (src.startsWith("<!", lt)) {
      const end = src.indexOf(">", lt + 2)
      pos = end === -1 ? src.length : end + 1
      continue
    }
    // Closing tag: </tag>
    if (src.startsWith("</", lt)) {
      const end = src.indexOf(">", lt + 2)
      if (end === -1) break
      const closing = src
        .slice(lt + 2, end)
        .trim()
        .toLowerCase()
      // Unwind to the matching open tag if present so unclosed inner tags don't break outer ones.
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i]?.tag === closing) {
          stack.length = i
          break
        }
      }
      pos = end + 1
      continue
    }
    // Opening or self-closing tag: <tag ...>
    // Respect quoted attribute values that may contain `>`.
    let end = lt + 1
    let quote: string | null = null
    while (end < src.length) {
      const ch = src[end]
      if (quote) {
        if (ch === quote) quote = null
      } else if (ch === '"' || ch === "'") {
        quote = ch
      } else if (ch === ">") {
        break
      }
      end++
    }
    if (end >= src.length) break
    const inner = src.slice(lt + 1, end).trim()
    pos = end + 1
    if (!inner) continue
    const selfClosing = inner.endsWith("/")
    const body = selfClosing ? inner.slice(0, -1).trim() : inner
    const nameMatch = /^([a-zA-Z_][\w:.-]*)/.exec(body)
    if (!nameMatch?.[1]) continue
    const tag = nameMatch[1].toLowerCase()
    const attrSrc = body.slice(nameMatch[1].length)
    const node: XmlNode = {
      tag,
      attrs: attrSrc.includes("=") ? parseAttributes(attrSrc) : new Map(),
      text: "",
      children: [],
    }
    const parent = stack.at(-1)
    if (parent) parent.children.push(node)
    else roots.push(node)
    if (!selfClosing) stack.push(node)
  }

  return roots
}

export function xmlChild(node: XmlNode, tag: string): XmlNode | undefined {
  return node.children.find((entry) => entry.tag === tag)
}

export function xmlChildren(node: XmlNode, tag: string): XmlNode[] {
  return node.children.filter((entry) => entry.tag === tag)
}

export function xmlChildText(node: XmlNode, tag: string): string | null {
  const entry = xmlChild(node, tag)
  return entry ? text(entry.text) : null
}
