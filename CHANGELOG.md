# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.7.1] - 2026-12-31

### Added

- A `match` or `receive` arm that matches by type and discards the value parses, as in `_: Null -> "null"`. The `name` field of `typed_binding_pattern` holds the `wildcard`.

## [0.7.0] - 2026-12-27

### Added

- A wildcard closure parameter can take a type (`(acc: Int, _: Int) -> acc`).
- `def` highlights as a keyword.
- A trailing comma parses in enum variant types (`Rect(Int, Int,)`), enum tuple construction, closure parameter lists, list patterns, enum tuple patterns, constructor patterns, and binary literals and patterns.
- A parenthesized closure parameter list can break across lines.
- The type list of an enum variant can start on the line after the `(`.
- Integer literals accept the uppercase prefixes `0X` and `0B`.

### Changed

- **Breaking change.** Function declarations use the `def` keyword of Koja 0.22. The declaration nodes keep their names and fields.
- **Breaking change.** `closure` is `fn params -> body end`. The head is one bare parameter, a parenthesized list, or nothing, and it uses the `parameters` field.
- **Breaking change.** `function_type` is `(A, B -> R ! E)`. The parameter types are direct children, and the `return_type` and `error_type` fields hold `return_type` and `error_type` nodes.
- **Breaking change.** `rescue_expression` closes with `end`, and its `handler` field holds a `block`.
- `function_declaration` takes an optional `priv`, so `priv def` is a `function_declaration` node.
- An identifier can hold `?` at any position after its first character, the same as in the Koja lexer.

### Fixed

- An annotated discard (`_: Int = expr`) parses.

### Removed

- **Breaking change.** The `fn name(...)` declaration form, the `fn (A) -> R` function type, the block closure with no arrow (`fn (x) x + 1 end`), the return type on a block closure, and `rescue` with no `end`, all removed from the language in Koja 0.22.
- **Breaking change.** The `fn_type_parameter` node.
- **Breaking change.** The `priv_function` node. Query `function_declaration` for every function with a body.
- **Breaking change.** The `%=` operator, the `\0` string escape, the `!` identifier suffix, and a lone comma in a brace list (`Point{,}`). None of them is Koja syntax.

## [0.6.2] - 2026-12-16

### Fixed

- The ternary `?` and `:` highlight as `@operator`.

## [0.6.1] - 2026-12-01

### Fixed

- ALL_CAPS enum variants (`HTTP1_0`, `HTTP1_1`, `HTTP2`) highlight as `@constructor` in declarations, expressions, and patterns.
- ALL_CAPS types (`struct URI`, `HTTP.Version`), declaration owners (`enum IO.Error`), static method receivers (`IO.puts`), and enum pattern qualifiers (`HTTP.Version.HTTP1_0`) highlight as types.
- Single-letter type parameters (`T`, `E`) highlight as `@type.parameter` and `@type`. Bare and declared ALL_CAPS constants (`MAX_SIZE`, `const Duration.ZERO`) stay `@constant`.

## [0.6.0] - 2026-09-21

### Added

- `test_declaration` for the `test "description" ... end` block, at the top level and inside `struct`, `enum`, `builtin`, `impl`, and `extend` bodies.
- `assert_statement` for `assert cond` and `assert cond, "message"`, with `condition` and `message` fields.
- `const_declaration` and `protocol_declaration` inside a `struct`, `enum`, or `builtin` body, and qualified names at the top level (`const Duration.ZERO = ...`, `protocol Date.Format`). The owner segments use the `owner` field like nested types do.
- `alias` of a package function or constant. The local name after `as` can be an `identifier`, and the highlight query captures the function segment and its local name as `@function`.
- `test` and `assert` highlight as keywords.

### Fixed

- Trait bounds accept a nested or generic protocol (`fn encode<T: JSON.Encoding>`). A bound is now a type node instead of a bare `type_identifier`.
- `impl Equality for List<T: Equality>` parses. A type argument list accepts a bounded `type_parameter`.

### Removed

- The `unless_expression` node and `unless` keyword, removed from the language in Koja 0.19. Write `if not cond` instead.

## [0.5.0] - 2026-08-25

### Added

- Named function references (`&name/arity`) in expressions.
- Default parameter values on function and protocol method parameters.

## [0.4.0] - 2026-08-09

### Added

- Conformance headers on `struct` and `enum` declarations (`struct App: Process<C, M, R>, Debug`), including wrapped protocol lists.
- `builtin` declaration kind for compiler-owned types (`builtin String ... end`), with keyword highlighting.

### Changed

- Removed the `Pair` example from the corpus after its removal from the language.

## [0.3.0] - 2026-08-03

### Added

- Anonymous tuples, covering tuple expressions, `(A, B)` tuple types, `match` patterns, and `(x, y) = pair` destructuring assignment.
- Nested type declarations inside a `struct` or `enum` body.
- Error channel support, covering `try`, `fail`, and `rescue` expressions plus `! E` error types in function and protocol-method signatures (`-> T ! E`, or a bare `! E` for a unit success).
- A line starting with `rescue` now continues the previous expression, matching the formatter's wrapped rescue-tail style.

## [0.2.0] - 2026-07-10

### Added

- `priv` is now accepted on `struct`, `enum`, `const`, `type`, and `protocol` declarations.
- A line starting with `and` or `or` now continues the previous expression, matching the formatter's leading-operator style for wrapped boolean chains.
- `struct` and `enum` declarations accept dotted nested-type names (`struct Process.CrashInfo`).

### Fixed

- Enum patterns with multi-segment type paths (`Process.StopReason.Normal`) now parse.
- Comments now appear in the syntax tree instead of being absorbed by newline handling, so comment highlighting works.
- A match or cond arm following a multi-statement arm body now parses as a new arm instead of a short closure extending the previous body.

## [0.1.1] - 2026-06-27

### Changed

- Disabled the unused language bindings (`c`, `go`, `node`, `python`, `rust`, `swift`).

### Fixed

- Removed an invalid `main` field in `package.json` that pointed at a nonexistent `bindings/node`.

## [0.1.0] - 2026-06-10

Initial public release, tracking Koja 0.12.0 syntax.

[0.7.1]: https://github.com/koja-lang/tree-sitter-koja/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/koja-lang/tree-sitter-koja/compare/v0.6.2...v0.7.0
[0.6.2]: https://github.com/koja-lang/tree-sitter-koja/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/koja-lang/tree-sitter-koja/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/koja-lang/tree-sitter-koja/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/koja-lang/tree-sitter-koja/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/koja-lang/tree-sitter-koja/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/koja-lang/tree-sitter-koja/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/koja-lang/tree-sitter-koja/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/koja-lang/tree-sitter-koja/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/koja-lang/tree-sitter-koja/releases/tag/v0.1.0
