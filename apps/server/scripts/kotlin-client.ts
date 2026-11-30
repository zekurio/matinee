import {
  METHODS,
  SchemaWalker,
  camel,
  endpoint,
  pascal,
} from "./openapi-walker"
import type {
  Declaration,
  Document,
  Endpoint,
  Scope,
  Typed,
} from "./openapi-walker"

// Kotlin flattens the walker's nested type names and writes kotlinx.serialization.json
// conversions so Explicit<T>, discriminated unions, and nullability match the contract
// identically across Android, JVM, iOS, and tvOS.
type Argument = Endpoint["arguments"][number]
type Model = Extract<Declaration, { kind: "class" }>

const keywords = new Set([
  "as",
  "break",
  "class",
  "continue",
  "do",
  "else",
  "false",
  "for",
  "fun",
  "if",
  "in",
  "interface",
  "is",
  "null",
  "object",
  "package",
  "return",
  "super",
  "this",
  "throw",
  "true",
  "try",
  "typealias",
  "typeof",
  "val",
  "var",
  "when",
  "while",
])

function identifier(name: string): string {
  if (!/^[A-Za-z]/.test(name)) return `value${pascal(name)}`
  return keywords.has(name) ? `${name}Value` : name
}

function member(name: string): string {
  if (
    [
      "fromJson",
      "toJson",
      "equals",
      "hashCode",
      "toString",
      "copy",
      "default",
    ].includes(name)
  ) {
    return `${name}Value`
  }
  return identifier(name)
}

function quote(value: string): string {
  return JSON.stringify(value).replaceAll("$", "\\$")
}

function flatName(name: string): string {
  return name.replaceAll(".", "")
}

function nullable(typed: Typed, value = true): Typed {
  return { ...typed, nullable: value }
}

function typeName(typed: Typed): string {
  const type = typed.type
  let name: string
  switch (type.kind) {
    case "class":
      name = flatName(type.name)
      break
    case "list":
      name = `List<${typeName(type.item)}>`
      break
    case "map":
      name = `Map<String, ${typeName(type.value)}>`
      break
    case "explicit":
      name = `Explicit<${typeName(nullable(type.value, false))}>`
      break
    case "JsonElement":
      return "JsonElement?"
    case "JsonObject":
      name = "JsonObject"
      break
    case "Int":
      name = "Int"
      break
    case "Long":
      name = "Long"
      break
    case "Double":
      name = "Double"
      break
    case "Boolean":
      name = "Boolean"
      break
    case "String":
      name = "String"
      break
  }
  return typed.nullable ? `${name}?` : name
}

function decoder(typed: Typed): string {
  if (typed.type.kind === "class" && !typed.nullable) {
    return `${flatName(typed.type.name)}::fromJson`
  }
  return `{ value -> ${decode(typed, "value")} }`
}

function decode(typed: Typed, value: string): string {
  const type = typed.type
  switch (type.kind) {
    case "class":
      if (typed.nullable) {
        return `readNullable(${value}, ${decoder(nullable(typed, false))})`
      }
      return `${flatName(type.name)}.fromJson(${value})`
    case "list": {
      if (typed.nullable) {
        return `readNullable(${value}) { v -> readList(v, ${decoder(type.item)}) }`
      }
      return `readList(${value}, ${decoder(type.item)})`
    }
    case "map": {
      if (typed.nullable) {
        return `readNullable(${value}) { v -> readMap(v, ${decoder(type.value)}) }`
      }
      return `readMap(${value}, ${decoder(type.value)})`
    }
    case "explicit":
      throw new Error(
        "An Explicit field must be decoded from its parent object",
      )
    case "JsonElement":
      return `readJsonElement(${value})`
    case "JsonObject":
      return typed.nullable
        ? `readNullableJsonObject(${value})`
        : `readJsonObject(${value})`
    case "String":
      return typed.nullable
        ? `readNullableString(${value})`
        : `readString(${value})`
    case "Int":
      return typed.nullable ? `readNullableInt(${value})` : `readInt(${value})`
    case "Long":
      return typed.nullable
        ? `readNullableLong(${value})`
        : `readLong(${value})`
    case "Double":
      return typed.nullable
        ? `readNullableDouble(${value})`
        : `readDouble(${value})`
    case "Boolean":
      return typed.nullable
        ? `readNullableBoolean(${value})`
        : `readBoolean(${value})`
  }
}

function encode(typed: Typed, value: string): string {
  const type = typed.type
  switch (type.kind) {
    case "class":
      return typed.nullable
        ? `${value}?.toJson() ?: JsonNull`
        : `${value}.toJson()`
    case "list": {
      const item = encode(type.item, "item")
      return typed.nullable
        ? `${value}?.let { list -> JsonArray(list.map { item -> ${item} }) } ?: JsonNull`
        : `JsonArray(${value}.map { item -> ${item} })`
    }
    case "map": {
      const item = encode(type.value, "item")
      return typed.nullable
        ? `${value}?.let { map -> JsonObject(map.mapValues { (_, item) -> ${item} }) } ?: JsonNull`
        : `JsonObject(${value}.mapValues { (_, item) -> ${item} })`
    }
    case "explicit":
      return encode(type.value, `${value}.value`)
    case "JsonElement":
      return `${value} ?: JsonNull`
    case "JsonObject":
      return typed.nullable ? `${value} ?: JsonNull` : value
    case "String":
    case "Int":
    case "Long":
    case "Double":
    case "Boolean":
      return typed.nullable
        ? `${value}?.let(::JsonPrimitive) ?: JsonNull`
        : `JsonPrimitive(${value})`
  }
}

class KotlinLines {
  readonly #lines: string[] = []
  #depth = 0

  line(value = ""): void {
    this.#lines.push(
      value === "" ? "" : `${"    ".repeat(this.#depth)}${value}`,
    )
  }

  indent(body: () => void): void {
    this.#depth++
    body()
    this.#depth--
  }

  toString(): string {
    return `${this.#lines.join("\n")}\n`
  }
}

function checkNames(where: string, names: string[]): void {
  const seen = new Set<string>()
  for (const name of names) {
    if (seen.has(name))
      throw new Error(`${where}: duplicate Kotlin name ${name}`)
    seen.add(name)
  }
}

function renderValues(
  lines: KotlinLines,
  name: string,
  values: Declaration & { kind: "values" },
): void {
  lines.line(`object ${name} {`)
  lines.indent(() => {
    if (values.values.every((value) => String(value) === value)) {
      const constants = values.values.map((value) => {
        const wire = String(value)
        const key = identifier(camel(wire))
        return { key: key === "all" ? "allValue" : key, wire }
      })
      checkNames(
        name,
        constants.map(({ key }) => key),
      )
      for (const { key, wire } of constants) {
        lines.line(`const val ${key}: String = ${quote(wire)}`)
      }
      lines.line()
      lines.line(
        `val all: List<String> = listOf(${constants.map(({ key }) => key).join(", ")})`,
      )
      return
    }
    if (!values.values.every((value) => Number.isFinite(value))) {
      throw new Error(
        `${name}: Kotlin constants must be all strings or all numbers`,
      )
    }
    const whole = values.values.every((value) => Number.isInteger(value))
    const ktType = whole ? "Int" : "Double"
    lines.line(
      `val all: List<${ktType}> = listOf(${values.values.map(String).join(", ")})`,
    )
  })
  lines.line("}")
}

function renderUnion(
  lines: KotlinLines,
  name: string,
  declaration: Extract<Declaration, { kind: "union" }>,
): void {
  lines.line(`sealed class ${name} {`)
  lines.indent(() => {
    lines.line("abstract fun toJson(): JsonObject")
    lines.line()
    lines.line("companion object {")
    lines.indent(() => {
      lines.line(`fun fromJson(json: JsonElement?): ${name} {`)
      lines.indent(() => {
        lines.line("val fields = readJsonObject(json)")
        lines.line(
          `return when (val tag = readNullableString(fields[${quote(declaration.discriminator)}])) {`,
        )
        lines.indent(() => {
          for (const variant of declaration.variants) {
            lines.line(
              `${quote(variant.variantOf?.tag ?? "")} -> ${name}${variant.name}.fromJson(fields)`,
            )
          }
          lines.line(
            `else -> throw IllegalArgumentException("Unknown ${name} tag: $tag")`,
          )
        })
        lines.line("}")
      })
      lines.line("}")
    })
    lines.line("}")
  })
  lines.line("}")
}

function readProperty(property: Model["properties"][number]): string {
  const name = member(camel(property.json))
  const key = quote(property.json)
  const type = property.typed.type
  if (type.kind === "explicit") {
    const read = decoder(nullable(type.value, false))
    return `${name} = readExplicit(fields, ${key}, ${read})`
  }
  const typed = property.optional ? nullable(property.typed) : property.typed
  return `${name} = ${decode(typed, `fields[${key}]`)}`
}

function renderModel(
  lines: KotlinLines,
  name: string,
  model: Model,
  discriminator: string | undefined,
): void {
  const parent = model.variantOf
  const properties = model.properties
  checkNames(
    name,
    properties.map((property) => member(camel(property.json))),
  )

  const header = parent
    ? properties.length > 0
      ? `data class ${name}(`
      : `class ${name} : ${flatName(parent.union)}() {`
    : properties.length > 0
      ? `data class ${name}(`
      : `class ${name} {`

  if (properties.length === 0) {
    lines.line(header)
    lines.indent(() => {
      lines.line(
        `${parent ? "override " : ""}fun toJson(): JsonObject = buildJsonObject {`,
      )
      lines.indent(() => {
        if (parent && discriminator !== undefined) {
          lines.line(
            `put(${quote(discriminator)}, JsonPrimitive(${quote(parent.tag)}))`,
          )
        }
      })
      lines.line("}")
      lines.line()
      lines.line(`override fun equals(other: Any?): Boolean = other is ${name}`)
      lines.line(`override fun hashCode(): Int = ${quote(name)}.hashCode()`)
      lines.line(`override fun toString(): String = "${name}()"`)
      lines.line()
      lines.line("companion object {")
      lines.indent(() => {
        lines.line(`fun fromJson(json: JsonElement?): ${name} {`)
        lines.indent(() => {
          lines.line("readJsonObject(json)")
          lines.line(`return ${name}()`)
        })
        lines.line("}")
      })
      lines.line("}")
    })
    lines.line("}")
    return
  }

  lines.line(header)
  lines.indent(() => {
    for (const property of properties) {
      const propName = member(camel(property.json))
      const typed = property.optional
        ? nullable(property.typed)
        : property.typed
      const propType = typeName(typed)
      const def = property.optional ? " = null" : ""
      lines.line(`val ${propName}: ${propType}${def},`)
    }
  })
  lines.line(parent ? `) : ${flatName(parent.union)}() {` : ") {")
  lines.indent(() => {
    lines.line(
      `${parent ? "override " : ""}fun toJson(): JsonObject = buildJsonObject {`,
    )
    lines.indent(() => {
      if (parent && discriminator !== undefined) {
        lines.line(
          `put(${quote(discriminator)}, JsonPrimitive(${quote(parent.tag)}))`,
        )
      }
      for (const { json, typed, optional } of properties) {
        const propName = member(camel(json))
        const key = quote(json)
        if (!optional) {
          lines.line(`put(${key}, ${encode(typed, propName)})`)
        } else if (typed.type.kind === "explicit") {
          lines.line(
            `if (${propName} != null) put(${key}, ${encode(nullable(typed, false), propName)})`,
          )
        } else {
          lines.line(
            `if (${propName} != null) put(${key}, ${encode(nullable(typed, false), propName)})`,
          )
        }
      }
    })
    lines.line("}")
    lines.line()
    lines.line("companion object {")
    lines.indent(() => {
      lines.line(`fun fromJson(json: JsonElement?): ${name} {`)
      lines.indent(() => {
        lines.line("val fields = readJsonObject(json)")
        lines.line(`return ${name}(`)
        lines.indent(() => {
          for (const property of properties) {
            lines.line(`${readProperty(property)},`)
          }
        })
        lines.line(")")
      })
      lines.line("}")
    })
    lines.line("}")
  })
  lines.line("}")
}

function renderDeclarations(
  lines: KotlinLines,
  declarations: readonly Declaration[],
  names: Set<string>,
  prefix = "",
  discriminator?: string,
): void {
  for (const declaration of declarations) {
    const name = prefix + declaration.name
    if (names.has(name)) throw new Error(`Duplicate Kotlin model name ${name}`)
    names.add(name)
    lines.line()
    switch (declaration.kind) {
      case "values":
        renderValues(lines, name, declaration)
        break
      case "union":
        renderUnion(lines, name, declaration)
        renderDeclarations(
          lines,
          declaration.variants,
          names,
          name,
          declaration.discriminator,
        )
        break
      case "class":
        renderModel(lines, name, declaration, discriminator)
        renderDeclarations(lines, declaration.nested, names, name)
    }
  }
}

function parameter(argument: Argument): string {
  const typed = argument.optional ? nullable(argument.typed) : argument.typed
  const def = argument.optional ? " = null" : ""
  return `${member(argument.name)}: ${typeName(typed)}${def}`
}

function wireText(argument: Argument): string {
  const name = member(argument.name)
  switch (argument.typed.type.kind) {
    case "String":
      return name
    case "Int":
    case "Long":
    case "Double":
    case "Boolean":
      return argument.optional || argument.typed.nullable
        ? `${name}?.toString()`
        : `${name}.toString()`
    default:
      throw new Error(
        `${argument.wire}: cannot send ${typeName(argument.typed)} as text`,
      )
  }
}

function requestPath(operation: Endpoint, pathArguments: Argument[]): string[] {
  return operation.path
    .split("/")
    .filter(Boolean)
    .map((segment) => {
      const placeholder = /^\{(.+)\}$/.exec(segment)?.[1]
      if (placeholder === undefined) return quote(segment)
      const argument = pathArguments.find(({ wire }) => wire === placeholder)
      if (!argument || argument.optional || argument.typed.nullable) {
        throw new Error(
          `${operation.path}: invalid path parameter ${placeholder}`,
        )
      }
      return wireText(argument)
    })
}

function renderBody(lines: KotlinLines, operation: Endpoint): boolean {
  if (operation.body) {
    lines.line(
      `val body = JsonBody(${encode(operation.body.typed, member(operation.body.name))})`,
    )
    return true
  }
  if (operation.input) {
    const fields = operation.arguments.filter((each) => each.place === "body")
    lines.line(`val input = ${flatName(operation.input)}(`)
    lines.indent(() => {
      for (const field of fields) {
        const prop = member(field.name)
        lines.line(`${prop} = ${prop},`)
      }
    })
    lines.line(")")
    lines.line("val body = JsonBody(input.toJson())")
    return true
  }
  const files = operation.arguments.filter(
    (argument) => argument.place === "file",
  )
  if (files.length === 0) return false
  const fields = operation.arguments.filter(
    (argument) => argument.place === "form",
  )
  lines.line("val body = MultipartBody(")
  lines.indent(() => {
    if (fields.length > 0) {
      lines.line("fields = buildMap {")
      lines.indent(() => {
        for (const field of fields) {
          const valExpr = wireText(field)
          if (field.optional || field.typed.nullable) {
            lines.line(`${valExpr}?.let { put(${quote(field.wire)}, it) }`)
          } else {
            lines.line(`put(${quote(field.wire)}, ${valExpr})`)
          }
        }
      })
      lines.line("},")
    }
    lines.line("files = buildMap {")
    lines.indent(() => {
      for (const file of files) {
        const name = member(file.name)
        if (file.optional || file.typed.nullable) {
          lines.line(`${name}?.let { put(${quote(file.wire)}, it) }`)
        } else {
          lines.line(`put(${quote(file.wire)}, ${name})`)
        }
      }
    })
    lines.line("},")
  })
  lines.line(")")
  return true
}

function renderEndpoint(lines: KotlinLines, operation: Endpoint): void {
  const pathArguments = operation.arguments.filter(
    (argument) => argument.place === "path",
  )
  const positional = operation.body
    ? [...pathArguments, operation.body]
    : pathArguments
  const named = operation.arguments.filter(
    (argument) => argument.place !== "path",
  )
  const ordered = [
    ...positional,
    ...named.filter((arg) => !arg.optional),
    ...named.filter((arg) => arg.optional),
  ]
  checkNames(
    operation.path,
    ordered.map(({ name }) => member(name)),
  )

  if (operation.doc.length > 0) {
    lines.line("/**")
    for (const doc of operation.doc) {
      for (const line of doc.split("\n")) {
        lines.line(line ? ` * ${line}` : " *")
      }
    }
    lines.line(" */")
  }
  const output = operation.output
  if (operation.events && output === "void") {
    throw new Error(`${operation.path}: events without data`)
  }
  const modifier = operation.events ? "" : "suspend "
  const returnType = operation.events
    ? `Flow<${output === "void" ? "Unit" : typeName(output)}>`
    : output === "void"
      ? "Unit"
      : typeName(output)

  if (ordered.length === 0) {
    lines.line(`${modifier}fun ${member(operation.name)}(): ${returnType} {`)
  } else {
    lines.line(`${modifier}fun ${member(operation.name)}(`)
    lines.indent(() => {
      for (const arg of ordered) {
        lines.line(`${parameter(arg)},`)
      }
    })
    lines.line(`): ${returnType} {`)
  }
  lines.indent(() => {
    const hasBody = renderBody(lines, operation)
    const method = operation.events
      ? "events"
      : output === "void"
        ? "send"
        : "call"
    const verb = quote(operation.method.toUpperCase())
    const path = requestPath(operation, pathArguments)
    const query = named.filter((argument) => argument.place === "query")

    if (query.length > 0) {
      lines.line("val query = buildMap<String, String> {")
      lines.indent(() => {
        for (const arg of query) {
          const expr = wireText(arg)
          if (arg.optional || arg.typed.nullable) {
            lines.line(`${expr}?.let { put(${quote(arg.wire)}, it) }`)
          } else {
            lines.line(`put(${quote(arg.wire)}, ${expr})`)
          }
        }
      })
      lines.line("}")
    }

    const args = [`method = ${verb}`, `path = listOf(${path.join(", ")})`]
    if (output !== "void") args.push(`decode = ${decoder(output)}`)
    if (query.length > 0) args.push("query = query")
    if (hasBody) args.push("body = body")

    const returnPrefix = output === "void" && !operation.events ? "" : "return "
    lines.line(`${returnPrefix}transport.${method}(`)
    lines.indent(() => {
      for (const arg of args) lines.line(`${arg},`)
    })
    lines.line(")")
  })
  lines.line("}")
}

type Group = {
  name: string
  operations: Endpoint[]
  children: Map<string, Group>
}

function addEndpoint(root: Group, operation: Endpoint): void {
  let group = root
  for (const segment of operation.group) {
    let next = group.children.get(segment)
    if (!next) {
      const prefix = group === root ? "" : group.name
      next = {
        name: prefix + pascal(segment),
        operations: [],
        children: new Map(),
      }
      group.children.set(segment, next)
    }
    group = next
  }
  group.operations.push(operation)
}

function renderGroup(
  lines: KotlinLines,
  group: Group,
  names: Set<string>,
  root = false,
): void {
  const name = `${group.name}Api`
  if (names.has(name))
    throw new Error(`Duplicate Kotlin API class name ${name}`)
  names.add(name)
  const children = [...group.children].map(([key, child]) => ({
    field: member(camel(key)),
    type: `${child.name}Api`,
  }))
  checkNames(name, [
    ...children.map(({ field }) => field),
    ...group.operations.map(({ name: opName }) => member(opName)),
  ])

  const modifier = root ? "open " : ""
  const ctorModifier = root ? "" : " internal constructor"
  lines.line(
    `${modifier}class ${name}${ctorModifier}(private val transport: ApiTransport) {`,
  )
  lines.indent(() => {
    for (const { type, field } of children) {
      lines.line(`val ${field}: ${type} = ${type}(transport)`)
    }
    for (const operation of group.operations) {
      lines.line()
      renderEndpoint(lines, operation)
    }
  })
  lines.line("}")
  for (const child of group.children.values()) {
    lines.line()
    renderGroup(lines, child, names)
  }
}

const packageHeader = [
  "// Generated by `pnpm api:kotlin` from the server's OpenAPI document.",
  "// Change packages/contracts and generate it again.",
  '@file:Suppress("unused", "RedundantVisibilityModifier", "MaxLineLength")',
  "",
  "package io.github.zekurio.matinee.api",
  "",
]

export function kotlinClient(document: Document): Map<string, string> {
  const components = new Map(Object.entries(document.components?.schemas ?? {}))
  const client = new SchemaWalker(components)
  for (const name of components.keys()) client.component(name)

  const root: Group = { name: "Contract", operations: [], children: new Map() }
  const scope: Scope = { declarations: [], prefix: "" }
  for (const [path, operations] of Object.entries(document.paths ?? {})) {
    for (const method of METHODS) {
      const operation = operations[method]
      if (operation) {
        addEndpoint(root, endpoint(client, scope, method, path, operation))
      }
    }
  }

  const modelNames = new Set([
    "ApiTransport",
    "Explicit",
    "FilePart",
    "JsonBody",
    "MultipartBody",
  ])
  const models = new KotlinLines()
  renderDeclarations(
    models,
    [...client.declarations, ...scope.declarations],
    modelNames,
  )

  const api = new KotlinLines()
  api.line()
  api.line("/** The contract's procedures, grouped as its router is. */")
  renderGroup(api, root, modelNames, true)

  const modelsSource = [
    ...packageHeader,
    "import kotlinx.serialization.json.JsonArray",
    "import kotlinx.serialization.json.JsonElement",
    "import kotlinx.serialization.json.JsonNull",
    "import kotlinx.serialization.json.JsonObject",
    "import kotlinx.serialization.json.JsonPrimitive",
    "import kotlinx.serialization.json.buildJsonObject",
    models.toString(),
  ].join("\n")

  const apiSource = [
    ...packageHeader,
    "import kotlinx.coroutines.flow.Flow",
    "import kotlinx.serialization.json.JsonArray",
    "import kotlinx.serialization.json.JsonElement",
    "import kotlinx.serialization.json.JsonNull",
    "import kotlinx.serialization.json.JsonObject",
    "import kotlinx.serialization.json.JsonPrimitive",
    api.toString(),
  ].join("\n")

  return new Map([
    ["ContractModels.kt", modelsSource],
    ["ContractApi.kt", apiSource],
  ])
}
