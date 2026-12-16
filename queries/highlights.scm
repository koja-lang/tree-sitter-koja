; ============================================================================
; Syntax highlighting for Koja
; ----------------------------------------------------------------------------
; Capture names follow the standard tree-sitter conventions. Order
; matters: later captures override earlier ones, so generic captures
; (e.g. `@variable`) come first and specific ones (e.g. `@type`) come
; last.
; ============================================================================

; ---------------------------------------------------------------------------
; Comments and literals
; ---------------------------------------------------------------------------

(comment) @comment

(integer) @number
(float) @number
(boolean) @boolean

(string) @string
(multiline_string) @string
(escape) @string.escape
(interpolation
  "#{" @punctuation.special
  "}" @punctuation.special)
(format_spec) @string.special

; ---------------------------------------------------------------------------
; Keywords
; ---------------------------------------------------------------------------

[
  "alias"
  "as"
  "builtin"
  "const"
  "enum"
  "extend"
  "fn"
  "impl"
  "priv"
  "protocol"
  "struct"
  "test"
  "type"
] @keyword

[
  "assert"
  "cond"
  "else"
  "fail"
  "for"
  "if"
  "in"
  "loop"
  "match"
  "receive"
  "rescue"
  "return"
  "spawn"
  "try"
  "when"
  "while"
  "after"
] @keyword

(break_statement) @keyword

[
  "self"
] @variable.builtin

(self_expression) @variable.builtin
(self_type) @type.builtin
(self_parameter) @variable.builtin

; ---------------------------------------------------------------------------
; Operators and punctuation
; ---------------------------------------------------------------------------

[
  "+"
  "-"
  "*"
  "/"
  "%"
  "=="
  "!="
  "<"
  ">"
  "<="
  ">="
  "="
  "+="
  "-="
  "*="
  "/="
  "%="
  "->"
  "<>"
  "|"
  "&"
  "?"
] @operator

"not" @keyword

; `and` and `or` are aliased to the virtual `operator` node when used
; as boolean operators. Highlight them as keywords by matching the
; node text.
((operator) @keyword
  (#match? @keyword "^(and|or)$"))

[
  "("
  ")"
  "["
  "]"
  "{"
  "}"
  "<<"
  ">>"
] @punctuation.bracket

[
  ","
  "."
  ":"
  "@"
] @punctuation.delimiter

; The ternary `:` pairs with `?`, so it is an operator, not a delimiter.
(ternary_expression ":" @operator)

"end" @keyword

; ---------------------------------------------------------------------------
; Types
; ---------------------------------------------------------------------------

(type_identifier) @type

; All-uppercase identifiers of two or more characters are conventional
; constants (such as `MAX_SIZE` or `PI`). Placed before the structural
; type, declaration, variant, and pattern rules below so those always win.
((type_identifier) @constant
  (#match? @constant "^[A-Z][A-Z0-9_]+$"))

(named_type (type_identifier) @type)
(generic_type name: (named_type) @type)
(type_parameter name: (type_identifier) @type.parameter)
(type_alias_declaration name: (type_identifier) @type.definition)

(struct_declaration owner: (type_identifier) @type)
(struct_declaration name: (type_identifier) @type.definition)
(enum_declaration owner: (type_identifier) @type)
(enum_declaration name: (type_identifier) @type.definition)
(builtin_declaration owner: (type_identifier) @type)
(builtin_declaration name: (type_identifier) @type.definition)
(protocol_declaration owner: (type_identifier) @type)
(protocol_declaration name: (type_identifier) @type.definition)
(enum_variant name: (type_identifier) @constructor)

; Function-pointer type keyword
(function_type "fn" @keyword)

; The `!` error channel separator in signatures
(error_type "!" @operator)

; ---------------------------------------------------------------------------
; Functions
; ---------------------------------------------------------------------------

(function_declaration name: (identifier) @function)
(priv_function name: (identifier) @function)
(extern_function_declaration name: (identifier) @function)
(protocol_method name: (identifier) @function)

(call callee: (identifier) @function.call)
(method_call receiver: (type_identifier) @type)
(method_call method: (identifier) @function.method)

(function_reference) @function

; `alias Test.require as req` binds a package function. The last path
; segment is the function and the local name takes its case.
(alias_path (type_identifier) @type . ".")
(alias_path (identifier) @function .)
(alias_declaration local_name: (identifier) @function)

; ---------------------------------------------------------------------------
; Variables, parameters, fields
; ---------------------------------------------------------------------------

(parameter name: (identifier) @variable.parameter)
(closure_param name: (identifier) @variable.parameter)
(type_parameter name: (type_identifier) @type.parameter)

(field_access field: (identifier) @property)
(field_init name: (identifier) @property)
(field_pattern name: (identifier) @property)
(struct_field name: (identifier) @property)

(binding_pattern (identifier) @variable)
(typed_binding_pattern name: (identifier) @variable)

(wildcard) @variable.builtin

; ---------------------------------------------------------------------------
; Constants
; ---------------------------------------------------------------------------

(const_declaration owner: (type_identifier) @type)
(const_declaration name: (identifier) @constant)
(const_declaration name: (type_identifier) @constant)

; ---------------------------------------------------------------------------
; Constructors and enum patterns
; ---------------------------------------------------------------------------

(constructor_pattern name: (type_identifier) @constructor)
(struct_pattern type: (type_identifier) @type)
(struct_construction type: (named_type) @type)
(enum_construction type: (type_identifier) @type)
(enum_construction variant: (type_identifier) @constructor)
(enum_pattern type: (type_identifier) @type)
(enum_pattern variant: (type_identifier) @constructor)

; ---------------------------------------------------------------------------
; Annotations
; ---------------------------------------------------------------------------

(annotation
  "@" @attribute
  name: (identifier) @attribute)
