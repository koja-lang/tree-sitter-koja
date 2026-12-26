/**
 * tree-sitter-koja
 * -----------------
 * Tree-sitter grammar for the Koja programming language.
 * Authored from `../koja/grammar.ebnf` and the reference
 * implementation in `../koja/crates/koja-parser/`.
 *
 * Conventions:
 *   - Snake_case node names match the EBNF rule names where possible
 *     (e.g. `function_declaration`, `match_expression`, `struct_construction`)
 *     so editor query files stay stable as the grammar evolves.
 *   - Keywords (`fn`, `struct`, ...) are anonymous string tokens.
 *   - `identifier` is lowercase-leading, `type_identifier` is PascalCase.
 *   - Statement separation uses an external `_newline` token; the scanner
 *     emits it only where the grammar accepts it (between block items).
 *   - String bodies use external scanner tokens for content, leaving
 *     `#{...}` and escape sequences as ordinary grammar tokens.
 */

const PREC = {
  rescue: 0,
  ternary: 1,
  arrow: 2,
  or: 3,
  and: 4,
  not: 5,
  cmp: 6,
  add: 7,
  mul: 8,
  unary: 9,
  postfix: 10,
  type_args: 11,
};

// Keywords that are reserved per `koja/grammar.ebnf` § 18.
const RESERVED = [
  "after",
  "alias",
  "as",
  "assert",
  "break",
  "builtin",
  "cond",
  "const",
  "def",
  "else",
  "end",
  "enum",
  "extend",
  "fail",
  "false",
  "fn",
  "for",
  "if",
  "impl",
  "in",
  "loop",
  "match",
  "not",
  "priv",
  "protocol",
  "receive",
  "rescue",
  "return",
  "self",
  "spawn",
  "struct",
  "test",
  "true",
  "try",
  "type",
  "unless",
  "when",
  "while",
];

// Identifier regex (lowercase-leading per EBNF). The `?` and `!` suffixes
// match the language's "predicate" and "bang" function-naming conventions.
const IDENT = /[a-z_][a-zA-Z0-9_]*[?!]?/;

// PascalCase type identifier (struct/enum/protocol/package names).
// The `_` is permitted to support ALL_CAPS module-level constants like
// `MAX_SIZE`, which the reference lexer treats as `TypeIdent` because
// they start with an uppercase letter.
const TYPE_IDENT = /[A-Z][a-zA-Z0-9_]*/;

// Format spec inside `#{ expr : SPEC }` interpolations.
const FORMAT_SPEC = /[a-zA-Z0-9.<>^+\-0]+/;

module.exports = grammar({
  name: "koja",

  word: ($) => $.identifier,

  // Whitespace and comments are skipped everywhere; newlines are NOT in
  // extras because they are significant statement terminators handled by
  // the external scanner.
  extras: ($) => [/[ \t\r]+/, $.comment, $._line_continuation],

  externals: ($) => [
    $._newline,
    $._line_continuation,
    $._string_content,
    $._mstring_content,
    $._string_close,
    $._mstring_close,
  ],

  conflicts: ($) => [
    // ─── Block boundaries ──────────────────────────────────────────
    // At each `_newline` inside a block, the parser must decide
    // whether to continue with another statement or reduce the
    // block so the surrounding `end` / `else` / next match arm can
    // take over. The self-conflict lets GLR explore both paths;
    // lookahead settles it.
    [$.block],

    // ─── Function & closure ambiguities ────────────────────────────
    // `def name(...)` is structurally ambiguous. `(...)` could be the
    // parameter list of a function declaration or the start of the
    // body's first expression (`(x) -> y` short closure, `()` unit).
    // The dynamic precedence on `parameters` makes the function-
    // signature interpretation win once GLR has explored both.
    [$.parameters, $._closure_params_short],
    [$.parameters, $.unit_literal],
    [$._closure_params_short, $.unit_literal],
    [$._closure_params_short, $.unit_type],
    [$.unit_type, $.unit_literal],
    [$.parameter, $.closure_param],
    [$.closure_param, $._primary_expr],
    // `(_,` or `(x,` could open a short-closure parameter list, a
    // tuple destructuring target, or a tuple literal. Lookahead past
    // the closing paren (`->` vs `=` vs neither) settles it.
    [$.closure_param, $._tuple_binding_element],
    [$.closure_param, $._tuple_binding_element, $._primary_expr],
    [$._tuple_binding_element, $._primary_expr],
    // Bodyless `@extern` / `@intrinsic` declarations overlap with
    // their full-body counterparts until an `end` clarifies. The
    // dynamic precedences (`+10` on full forms, `-10` on extern)
    // pick the right one.
    [$.function_declaration, $.extern_function_declaration],
    [$.priv_function, $.extern_function_declaration],
    // Protocol methods come in bodyless signature and full
    // (default-impl) flavours. Same pattern as above.
    [$.protocol_method],

    // ─── Type vs expression ambiguities ────────────────────────────
    // A bare `Foo` could be a named type or the head of an
    // expression (constructor / enum path / method call on type).
    // After a `type_identifier`, a following `.` extends the path
    // for either the named-type, enum-construction, or postfix-
    // method-call interpretation; lookahead beyond the path picks.
    [$.named_type, $._primary_expr],
    [$.named_type, $._primary_expr, $._enum_construction_path],
    // In patterns, a `.` after a path segment either extends the
    // path or introduces the variant (`Process.StopReason.Normal`).
    // The self-conflict lets GLR explore both split points.
    [$._enum_construction_path],
  ],

  supertypes: ($) => [
    $._top_level_decl,
    $._statement,
    $._expression,
    $._primary_expr,
    $._primary_type,
    $._pattern,
    $._literal,
  ],

  rules: {
    // ====================================================================
    // 1. Program
    // ====================================================================

    // `.koja` modules contain only declarations; `.kojs` scripts also allow
    // top-level statements and expressions (the file body is a function body).
    // Tree-sitter has no parse mode, so the grammar accepts both shapes.
    source_file: ($) =>
      seq(
        optional($._newline),
        repeat(seq($._top_level_item, optional($._newline))),
      ),

    _top_level_item: ($) => choice($._top_level_decl, $._statement),

    _top_level_decl: ($) =>
      choice(
        $.struct_declaration,
        $.enum_declaration,
        $.builtin_declaration,
        $.protocol_declaration,
        $.impl_block,
        $.extend_block,
        $.function_declaration,
        $.priv_function,
        $.test_declaration,
        $.const_declaration,
        $.type_alias_declaration,
        $.alias_declaration,
        $.annotated_declaration,
      ),

    // Multiple annotations stack on the same declaration, separated by
    // newlines (e.g. `@doc "..."\n@intrinsic\nfn empty?(self) -> Bool`).
    annotated_declaration: ($) =>
      seq(
        $._annotation,
        repeat(seq(optional($._newline), $._annotation)),
        optional($._newline),
        choice(
          $.struct_declaration,
          $.enum_declaration,
          $.builtin_declaration,
          $.protocol_declaration,
          $.function_declaration,
          $.priv_function,
          $.extern_function_declaration,
          $.const_declaration,
          $.type_alias_declaration,
        ),
      ),

    // ====================================================================
    // 2. Annotations
    // ====================================================================

    _annotation: ($) => $.annotation,

    annotation: ($) =>
      seq(
        "@",
        field("name", $.identifier),
        optional(field("value", $._annotation_value)),
      ),

    _annotation_value: ($) => choice($.string, $.multiline_string, "false"),

    // ====================================================================
    // 3. Struct
    // ====================================================================

    // The name accepts a dotted path (`struct Process.CrashInfo`) for
    // types nested under an owning type. Owner segments get their own
    // field so `name:` queries keep capturing the declared leaf.
    struct_declaration: ($) =>
      seq(
        optional("priv"),
        "struct",
        repeat(seq(field("owner", $.type_identifier), ".")),
        field("name", $.type_identifier),
        optional(field("type_parameters", $.type_parameters)),
        optional(seq(":", field("conformances", $.conformance_list))),
        optional($._newline),
        repeat(seq($._struct_member, optional($._newline))),
        "end",
      ),

    // Header conformance list: `struct App: Process<C, M, R>, Debug`.
    // The listed protocols are satisfied by the type body's functions.
    conformance_list: ($) =>
      seq(
        optional($._newline),
        $._type_expression,
        repeat(seq(",", optional($._newline), $._type_expression)),
      ),

    // Nested type, protocol, and constant declarations are sugar for
    // the dotted-path top-level form.
    _struct_member: ($) =>
      choice(
        $.struct_field,
        $.function_declaration,
        $.priv_function,
        $.test_declaration,
        $.const_declaration,
        $.struct_declaration,
        $.enum_declaration,
        $.protocol_declaration,
        $.annotated_declaration,
      ),

    struct_field: ($) =>
      seq(
        field("name", $.identifier),
        ":",
        field("type", $._type_expression),
        optional(seq("=", field("default", $._expression))),
      ),

    // ====================================================================
    // 4. Enum
    // ====================================================================

    // Same dotted-path naming as `struct_declaration` (`enum File.Mode`).
    enum_declaration: ($) =>
      seq(
        optional("priv"),
        "enum",
        repeat(seq(field("owner", $.type_identifier), ".")),
        field("name", $.type_identifier),
        optional(field("type_parameters", $.type_parameters)),
        optional(seq(":", field("conformances", $.conformance_list))),
        optional($._newline),
        repeat(seq($._enum_member, optional($._newline))),
        "end",
      ),

    _enum_member: ($) =>
      choice(
        $.enum_variant,
        $.function_declaration,
        $.priv_function,
        $.test_declaration,
        $.const_declaration,
        $.struct_declaration,
        $.enum_declaration,
        $.protocol_declaration,
        $.annotated_declaration,
      ),

    enum_variant: ($) =>
      seq(
        field("name", $.type_identifier),
        optional(
          choice(
            seq(
              "(",
              commaSep(optional($._newline), $._type_expression),
              optional($._newline),
              ")",
            ),
            seq(
              "{",
              optional($._newline),
              commaSep(optional($._newline), $.struct_field),
              optional(","),
              optional($._newline),
              "}",
            ),
          ),
        ),
      ),

    // ====================================================================
    // 5. Builtin
    // ====================================================================

    // Compiler-owned types (`builtin String ... end`). Always public;
    // the body admits functions, tests, and constants.
    builtin_declaration: ($) =>
      seq(
        "builtin",
        repeat(seq(field("owner", $.type_identifier), ".")),
        field("name", $.type_identifier),
        optional(field("type_parameters", $.type_parameters)),
        optional($._newline),
        repeat(seq($._builtin_member, optional($._newline))),
        "end",
      ),

    _builtin_member: ($) =>
      choice(
        $.function_declaration,
        $.priv_function,
        $.test_declaration,
        $.const_declaration,
        $.annotated_declaration,
      ),

    // ====================================================================
    // 6. Protocol
    // ====================================================================

    // Same dotted-path naming as `struct_declaration` (`protocol
    // Date.Format`). A protocol can also sit inside the owner's body.
    protocol_declaration: ($) =>
      seq(
        optional("priv"),
        "protocol",
        repeat(seq(field("owner", $.type_identifier), ".")),
        field("name", $.type_identifier),
        optional(field("type_parameters", $.type_parameters)),
        optional($._newline),
        repeat(
          seq(
            choice($.protocol_method, $.annotated_protocol_method),
            optional($._newline),
          ),
        ),
        "end",
      ),

    annotated_protocol_method: ($) =>
      seq(
        $._annotation,
        repeat(seq(optional($._newline), $._annotation)),
        optional($._newline),
        $.protocol_method,
      ),

    // Protocol methods come in two flavours: bodyless signatures
    // (`def name(...) -> Type`) and default implementations with a
    // trailing `end`. We split them into explicit alternatives so the
    // bodyless form can't accidentally swallow the *next* method's
    // body or the surrounding protocol's `end`. GLR (via the
    // conflicts list) explores both; dynamic precedence prefers the
    // with-body form when an `end` is reachable.
    protocol_method: ($) =>
      choice(
        prec.dynamic(10, seq(...fnHeader($), ...blockBody($), "end")),
        prec.dynamic(-10, seq(...fnHeader($))),
      ),

    // ====================================================================
    // 7. Impl and Extend
    // ====================================================================

    // `impl Trait for Target` — protocol conformance only. Bare
    // `impl Target` is not supported; users write `extend Target`
    // for inherent methods (see `extend_block` below).
    impl_block: ($) =>
      seq(
        "impl",
        field("trait", $._type_expression),
        "for",
        field("target", $._type_expression),
        optional($._newline),
        repeat(seq($._impl_member, optional($._newline))),
        "end",
      ),

    extend_block: ($) =>
      seq(
        "extend",
        field("target", $._type_expression),
        optional($._newline),
        repeat(seq($._impl_member, optional($._newline))),
        "end",
      ),

    _impl_member: ($) =>
      choice(
        $.function_declaration,
        $.priv_function,
        $.test_declaration,
        $.type_alias_declaration,
        $.annotated_declaration,
      ),

    // `test "description" ... end`. The body has no parameters and
    // fails through `assert` or `fail`. Allowed at the top level and
    // inside any type body, where the enclosing type is the suite.
    test_declaration: ($) =>
      seq("test", field("description", $.string), ...blockBody($), "end"),

    // ====================================================================
    // 8. Function
    // ====================================================================

    // Public function with a body. `prec.dynamic(10)` makes this
    // interpretation win over the bodyless
    // `extern_function_declaration` whenever an `end` keyword is
    // reachable.
    function_declaration: ($) =>
      prec.dynamic(10, seq(...fnHeader($), ...blockBody($), "end")),

    priv_function: ($) =>
      prec.dynamic(10, seq("priv", ...fnHeader($), ...blockBody($), "end")),

    // Bodyless declaration used under `@extern` / `@intrinsic`. The
    // negative dynamic precedence makes the full-body forms above win
    // whenever an `end` keyword follows. The optional `priv` covers
    // stdlib FFI declarations like `priv def evp_sha1 -> CPtr<UInt8>`.
    extern_function_declaration: ($) =>
      prec.dynamic(-10, seq(optional("priv"), ...fnHeader($))),

    return_type: ($) => seq("->", $._type_expression),

    // `! E` error channel in a signature. Bare `! E` means a unit success.
    error_type: ($) => seq("!", $._type_expression),

    // Dynamic precedence: when a parenthesised header on a function
    // declaration could either bind as parameters or as the start of a
    // body expression (parenthesised_expression / short_closure /
    // unit_literal), GLR explores all branches and we prefer this one.
    parameters: ($) =>
      prec.dynamic(
        20,
        seq(
          "(",
          optional($._newline),
          optional(
            seq(
              commaSep1(optional($._newline), $._param_or_self),
              optional(","),
            ),
          ),
          optional($._newline),
          ")",
        ),
      ),

    _param_or_self: ($) => choice($.parameter, $.self_parameter),

    parameter: ($) =>
      seq(
        field("name", $.identifier),
        ":",
        field("type", $._type_expression),
        optional(seq("=", field("default", $._expression))),
      ),

    self_parameter: ($) => prec(2, "self"),

    // ====================================================================
    // 9. Type expressions
    // ====================================================================

    _type_expression: ($) => choice($.union_type, $._primary_type),

    // Higher precedence than `_type_expression` so we always extend
    // a union greedily when `|` follows a primary type.
    union_type: ($) =>
      prec.right(1, seq($._primary_type, repeat1(seq("|", $._primary_type)))),

    _primary_type: ($) =>
      choice(
        $.function_type,
        $.generic_type,
        $.named_type,
        $.self_type,
        $.tuple_type,
        $.unit_type,
      ),

    // `(A, B -> R ! E)`. The parameter types are direct children. The
    // comma list has the same shape as the one in `tuple_type`, so the
    // parser needs no conflict to tell the two apart before `->`. Keep
    // the two lists the same. A type with no success type,
    // `(A -> ! E)`, has a bare `->` and only the `error_type` field.
    function_type: ($) =>
      seq(
        "(",
        optional($._newline),
        optional(commaSep1(optional($._newline), $._type_expression)),
        optional($._newline),
        choice(
          seq(
            field("return_type", $.return_type),
            optional(field("error_type", $.error_type)),
          ),
          seq("->", field("error_type", $.error_type)),
        ),
        optional($._newline),
        ")",
      ),

    generic_type: ($) =>
      prec(
        PREC.type_args,
        seq(
          field("name", $.named_type),
          field("type_arguments", $.type_arguments),
        ),
      ),

    type_arguments: ($) =>
      seq(
        "<",
        optional($._newline),
        commaSep1(
          optional($._newline),
          choice(
            $._type_expression,
            alias($._bounded_type_argument, $.type_parameter),
          ),
        ),
        optional($._newline),
        ">",
      ),

    // `impl Equality for List<T: Equality>` introduces `T` with a
    // bound in the target's argument list. Only an impl target admits
    // this, but the grammar accepts it in any argument list and
    // leaves the check to the compiler.
    _bounded_type_argument: ($) =>
      seq(field("name", $.type_identifier), ":", field("bounds", $._bounds)),

    named_type: ($) =>
      prec.left(seq($.type_identifier, repeat(seq(".", $.type_identifier)))),

    self_type: ($) => "Self",

    // Anonymous tuple type, arity 2+. `()` is unit and `(T)` is not
    // a type, so at least one comma is required.
    tuple_type: ($) =>
      seq(
        "(",
        optional($._newline),
        $._type_expression,
        repeat1(seq(",", optional($._newline), $._type_expression)),
        optional($._newline),
        ")",
      ),

    unit_type: ($) => seq("(", ")"),

    // Generic parameters on declarations (uses & for trait bounds).
    type_parameters: ($) =>
      seq("<", commaSep1(optional($._newline), $.type_parameter), ">"),

    type_parameter: ($) =>
      seq(
        field("name", $.type_identifier),
        optional(seq(":", field("bounds", $._bounds))),
      ),

    // A bound is a protocol, which can be nested (`T: Date.Format`)
    // or generic (`T: Process<M>`).
    _bounds: ($) => sepBy1("&", $._primary_type),

    // ====================================================================
    // 10. Top-level / impl-level declarations: const, alias, type
    // ====================================================================

    // The name takes an owner path (`const Duration.ZERO = ...`) for a
    // constant nested under a type, the same as `struct_declaration`.
    const_declaration: ($) =>
      seq(
        optional("priv"),
        "const",
        repeat(seq(field("owner", $.type_identifier), ".")),
        field("name", choice($.identifier, $.type_identifier)),
        optional(seq(":", field("type", $._type_expression))),
        "=",
        field("value", $._expression),
      ),

    type_alias_declaration: ($) =>
      seq(
        optional("priv"),
        "type",
        field("name", $.type_identifier),
        "=",
        field("type", $._type_expression),
      ),

    // The path names a type, a package-level function, or a constant,
    // so the local name follows the case of what it binds.
    alias_declaration: ($) =>
      seq(
        "alias",
        field("path", $.alias_path),
        optional(
          seq(
            "as",
            field("local_name", choice($.identifier, $.type_identifier)),
          ),
        ),
      ),

    alias_path: ($) =>
      seq(
        choice($.identifier, $.type_identifier),
        repeat(seq(".", choice($.identifier, $.type_identifier))),
      ),

    // ====================================================================
    // 11. Block / statements
    // ====================================================================

    // A block is one or more statements separated by newlines, with
    // an optional trailing newline. The trailing newline is what
    // gives the parser a reduce path when an `end` (or similar
    // closer) follows; without it tree-sitter ends up emitting `end`
    // as an identifier and the block runs off the rails. Statement
    // separators are declared as a conflict (`[$.block]`) so GLR can
    // simultaneously explore "extend the block" and "stop here" —
    // this keeps multi-statement bodies working inside `match` arms.
    block: ($) =>
      seq(
        $._statement,
        repeat(seq($._newline, $._statement)),
        optional($._newline),
      ),

    _statement: ($) =>
      choice(
        $.return_statement,
        $.break_statement,
        $.assert_statement,
        $.compound_assignment,
        $.assignment,
        $.expression_statement,
      ),

    expression_statement: ($) => $._expression,

    return_statement: ($) =>
      prec.right(seq("return", optional(field("value", $._expression)))),

    break_statement: ($) => "break",

    // `assert cond` or `assert cond, "message"` inside a test body.
    assert_statement: ($) =>
      prec.right(
        seq(
          "assert",
          field("condition", $._expression),
          optional(seq(",", field("message", $._expression))),
        ),
      ),

    // Newlines after `=`/`+=`/etc are line continuations (mirroring
    // the lexer's `continues_line` rule), so we accept an optional
    // `_newline` between the operator and the right-hand expression.
    assignment: ($) =>
      choice(
        // Typed binding `name: Type = expr`. A wildcard target
        // (`_: Type = expr`) discards the value.
        seq(
          field("target", choice($.identifier, $.wildcard)),
          ":",
          field("type", $._type_expression),
          "=",
          optional($._newline),
          field("value", $._expression),
        ),
        // Plain assignment: `lvalue = expr`. A wildcard target
        // (`_ = expr`) discards the value.
        prec(
          1,
          seq(
            field("target", choice($._lvalue, $.wildcard)),
            "=",
            optional($._newline),
            field("value", $._expression),
          ),
        ),
        // Tuple destructuring: `(a, b) = expr`. Elements are
        // irrefutable per the reference parser: bindings, wildcards,
        // and nested tuples only.
        seq(
          field("target", $.tuple_binding),
          "=",
          optional($._newline),
          field("value", $._expression),
        ),
      ),

    compound_assignment: ($) =>
      seq(
        field("target", $._lvalue),
        field("operator", choice("+=", "-=", "*=", "/=", "%=")),
        optional($._newline),
        field("value", $._expression),
      ),

    _lvalue: ($) => choice($.identifier, $.field_access, "self"),

    tuple_binding: ($) =>
      seq(
        "(",
        optional($._newline),
        $._tuple_binding_element,
        repeat1(seq(",", optional($._newline), $._tuple_binding_element)),
        optional($._newline),
        ")",
      ),

    _tuple_binding_element: ($) =>
      choice($.identifier, $.wildcard, $.tuple_binding),

    // ====================================================================
    // 12. Expressions (precedence climbing matches koja-parser)
    // ====================================================================

    _expression: ($) =>
      choice(
        $.rescue_expression,
        $.short_closure,
        $.ternary_expression,
        $.binary_expression,
        $.unary_expression,
        $.try_expression,
        $._postfix_expr,
      ),

    // `expr rescue e -> handler end`. Binds loosest and chains left. The
    // handler is a block that closes with `end`. The scanner suppresses
    // the newline before a line-leading `rescue`.
    rescue_expression: ($) =>
      prec.left(
        PREC.rescue,
        seq(
          field("subject", $._expression),
          "rescue",
          field("binder", choice($.identifier, $.wildcard)),
          "->",
          ...blockBody($, "handler"),
          "end",
        ),
      ),

    // `try expr` is a prefix operator at unary precedence, like `-`.
    try_expression: ($) =>
      prec(PREC.unary, seq("try", field("expression", $._expression))),

    // Short closure: `params -> body`. Body is a full expression.
    short_closure: ($) =>
      prec.right(
        PREC.arrow,
        seq(
          field("parameters", $._closure_params_short),
          "->",
          field("body", $._expression),
        ),
      ),

    _closure_params_short: ($) =>
      choice(
        $.closure_param,
        seq("(", commaSep(optional($._newline), $.closure_param), ")"),
      ),

    closure_param: ($) =>
      seq(
        choice(field("name", $.identifier), $.wildcard),
        optional(seq(":", field("type", $._type_expression))),
      ),

    // The scanner suppresses newlines after `?` and `:` (mirroring the
    // lexer's `continues_line` rule) *and* before `?` / `:` / `.`
    // (lookahead suppression), so both ternary styles -- operators at
    // end-of-line and at start-of-line -- parse without grammar-level
    // newline handling.
    ternary_expression: ($) =>
      prec.right(
        PREC.ternary,
        seq(
          field("condition", $._expression),
          "?",
          optional($._newline),
          field("consequence", $._expression),
          ":",
          optional($._newline),
          field("alternative", $._expression),
        ),
      ),

    binary_expression: ($) =>
      choice(
        ...[
          ["or", PREC.or],
          ["and", PREC.and],
        ].map(([op, p]) =>
          prec.left(
            p,
            seq(
              field("left", $._expression),
              field("operator", alias(op, $.operator)),
              optional($._newline),
              field("right", $._expression),
            ),
          ),
        ),
        ...[
          ["==", PREC.cmp],
          ["!=", PREC.cmp],
          ["<", PREC.cmp],
          [">", PREC.cmp],
          ["<=", PREC.cmp],
          [">=", PREC.cmp],
        ].map(([op, p]) =>
          prec.left(
            p,
            seq(
              field("left", $._expression),
              field("operator", op),
              optional($._newline),
              field("right", $._expression),
            ),
          ),
        ),
        ...[
          ["+", PREC.add],
          ["-", PREC.add],
          ["<>", PREC.add],
        ].map(([op, p]) =>
          prec.left(
            p,
            seq(
              field("left", $._expression),
              field("operator", op),
              optional($._newline),
              field("right", $._expression),
            ),
          ),
        ),
        ...[
          ["*", PREC.mul],
          ["/", PREC.mul],
          ["%", PREC.mul],
        ].map(([op, p]) =>
          prec.left(
            p,
            seq(
              field("left", $._expression),
              field("operator", op),
              optional($._newline),
              field("right", $._expression),
            ),
          ),
        ),
      ),

    unary_expression: ($) =>
      choice(
        prec(
          PREC.unary,
          seq(field("operator", "-"), field("operand", $._expression)),
        ),
        prec(
          PREC.not,
          seq(field("operator", "not"), field("operand", $._expression)),
        ),
      ),

    _postfix_expr: ($) =>
      choice($.call, $.method_call, $.field_access, $._primary_expr),

    call: ($) =>
      prec(
        PREC.postfix,
        seq(
          field("callee", $._postfix_expr),
          field("arguments", $.argument_list),
        ),
      ),

    // method_call binds tighter than field_access so `x.foo(...)`
    // chooses the call interpretation rather than a field access
    // followed by a parenthesized expression.
    method_call: ($) =>
      prec(
        PREC.postfix + 1,
        seq(
          field("receiver", $._postfix_expr),
          ".",
          field("method", $.identifier),
          field("arguments", $.argument_list),
        ),
      ),

    field_access: ($) =>
      prec(
        PREC.postfix,
        seq(
          field("receiver", $._postfix_expr),
          ".",
          field("field", $.identifier),
        ),
      ),

    argument_list: ($) =>
      seq(
        "(",
        optional($._newline),
        optional(
          seq(commaSep1(optional($._newline), $.argument), optional(",")),
        ),
        optional($._newline),
        ")",
      ),

    argument: ($) =>
      choice(
        seq(
          field("name", $.identifier),
          ":",
          optional($._newline),
          field("value", $._expression),
        ),
        field("value", $._expression),
      ),

    _primary_expr: ($) =>
      choice(
        $._literal,
        $.list,
        $.map,
        $.binary_literal,
        $.identifier,
        $.type_identifier,
        $.self_expression,
        $.function_reference,
        $.struct_construction,
        $.enum_construction,
        $.tuple,
        $.parenthesized_expression,
        $.unit_literal,
        $.closure,
        $.if_expression,
        $.match_expression,
        $.cond_expression,
        $.for_expression,
        $.loop_expression,
        $.while_expression,
        $.receive_expression,
        $.spawn_expression,
        $.fail_expression,
      ),

    self_expression: ($) => "self",

    function_reference: ($) =>
      seq(
        "&",
        field("path", $.function_ref_path),
        "/",
        field("arity", $.integer),
      ),

    function_ref_path: ($) =>
      sepBy1(".", choice($.identifier, $.type_identifier)),

    parenthesized_expression: ($) =>
      seq("(", optional($._newline), $._expression, optional($._newline), ")"),

    // Anonymous tuple literal, arity 2+. `(x)` stays a
    // parenthesized_expression; the comma is what makes a tuple.
    tuple: ($) =>
      seq(
        "(",
        optional($._newline),
        $._expression,
        repeat1(seq(",", optional($._newline), $._expression)),
        optional($._newline),
        ")",
      ),

    unit_literal: ($) => seq("(", ")"),

    // ====================================================================
    // 13. Constructions
    // ====================================================================

    struct_construction: ($) =>
      seq(
        field("type", $.named_type),
        "{",
        optional($._newline),
        commaSep(optional($._newline), $.field_init),
        optional(","),
        optional($._newline),
        "}",
      ),

    field_init: ($) =>
      seq(
        field("name", $.identifier),
        ":",
        optional($._newline),
        field("value", $._expression),
      ),

    // The trailing `(...)` / `{...}` is preferred when present — that's
    // how `Some(x)` and `Point.Origin{}` distinguish themselves from a
    // bare path followed by a separate call expression.
    enum_construction: ($) =>
      prec.right(
        seq(
          field("type", $._enum_construction_path),
          ".",
          field("variant", $.type_identifier),
          optional(
            choice(
              seq(
                "(",
                optional($._newline),
                commaSep(optional($._newline), $._expression),
                optional($._newline),
                ")",
              ),
              seq(
                "{",
                optional($._newline),
                commaSep(optional($._newline), $.field_init),
                optional(","),
                optional($._newline),
                "}",
              ),
            ),
          ),
        ),
      ),

    // No outer precedence: we only want this interpretation when the
    // input is actually `Type(.Type)+ . Variant` for an
    // enum_construction; in `List.new()` we want the same prefix to
    // reduce as a `_primary_expr` instead. No static associativity
    // either: at each `.` the path can extend or stop so the next
    // segment becomes the variant (`Process.StopReason.Normal`). The
    // conflicts list lets GLR explore both split points.
    _enum_construction_path: ($) =>
      seq($.type_identifier, repeat(seq(".", $.type_identifier))),

    // ====================================================================
    // 14. Closures
    // ====================================================================

    // Block closure `fn params -> body end`. The head is the same as
    // the head of a short closure, and `fn -> body end` has no head.
    closure: ($) =>
      seq(
        "fn",
        optional(field("parameters", $._closure_params_short)),
        "->",
        ...blockBody($),
        "end",
      ),

    // ====================================================================
    // 15. Control flow
    // ====================================================================

    if_expression: ($) =>
      seq(
        "if",
        field("condition", $._expression),
        ...blockBody($, "then"),
        optional(seq("else", ...blockBody($, "else"))),
        "end",
      ),

    match_expression: ($) =>
      seq(
        "match",
        field("subject", $._expression),
        optional($._newline),
        repeat(seq($.match_arm, optional($._newline))),
        "end",
      ),

    // The dynamic precedence settles a real ambiguity: after an arm
    // body, a line like `_ -> x` or `flag -> x` could also parse as a
    // short-closure statement extending the previous body. Prefer the
    // new-arm interpretation.
    match_arm: ($) =>
      prec.dynamic(
        1,
        seq(
          field("pattern", $.or_pattern),
          optional(seq("when", field("guard", $._expression))),
          "->",
          field("body", $._match_body),
        ),
      ),

    // The trailing newline between an arm body's last statement and
    // the next arm (or the closing `end`) is consumed by the parent
    // `match_expression` / `cond_expression` loop, so this body
    // doesn't include one of its own.
    _match_body: ($) => seq(optional($._newline), $.block),

    // `|` between patterns is a binary-operator-style separator: the
    // lexer's continues_line suppression lets the pattern wrap onto
    // the next line, so we accept an optional newline after `|`.
    or_pattern: ($) =>
      seq($._pattern, repeat(seq("|", optional($._newline), $._pattern))),

    cond_expression: ($) =>
      seq(
        "cond",
        optional($._newline),
        repeat(seq($.cond_arm, optional($._newline))),
        optional(seq($.cond_else, optional($._newline))),
        "end",
      ),

    // Same new-arm preference as `match_arm` for bare-identifier
    // conditions (`flag -> x`).
    cond_arm: ($) =>
      prec.dynamic(
        1,
        seq(
          field("condition", $._expression),
          "->",
          field("body", $._match_body),
        ),
      ),

    cond_else: ($) => seq("else", "->", field("body", $._match_body)),

    for_expression: ($) =>
      seq(
        "for",
        field("pattern", $._pattern),
        "in",
        field("iterable", $._expression),
        ...blockBody($),
        "end",
      ),

    loop_expression: ($) => seq("loop", ...blockBody($), "end"),

    while_expression: ($) =>
      seq("while", field("condition", $._expression), ...blockBody($), "end"),

    receive_expression: ($) =>
      seq(
        "receive",
        optional($._newline),
        repeat(seq($.match_arm, optional($._newline))),
        optional(
          seq(
            "after",
            field("timeout", $._expression),
            ...blockBody($, "after_body"),
          ),
        ),
        "end",
      ),

    spawn_expression: ($) =>
      prec.right(seq("spawn", field("expression", $._expression))),

    // `fail expr` parses as a primary, like the EBNF's `fail_expr`.
    fail_expression: ($) =>
      prec.right(seq("fail", field("expression", $._expression))),

    // ====================================================================
    // 16. Patterns
    // ====================================================================

    _pattern: ($) =>
      choice(
        $.wildcard,
        $._literal,
        $.negative_literal_pattern,
        $.typed_binding_pattern,
        $.binding_pattern,
        $.enum_pattern,
        $.struct_pattern,
        $.constructor_pattern,
        $.list_pattern,
        $.tuple_pattern,
        $.binary_pattern,
        $.unit_literal,
      ),

    wildcard: ($) => "_",

    negative_literal_pattern: ($) => seq("-", choice($.integer, $.float)),

    binding_pattern: ($) => $.identifier,

    // Use `_primary_type` (non-union) here so the `|` after the type
    // unambiguously belongs to `or_pattern`, not a type union.
    typed_binding_pattern: ($) =>
      seq(field("name", $.identifier), ":", field("type", $._primary_type)),

    enum_pattern: ($) =>
      seq(
        field("type", $._enum_construction_path),
        ".",
        field("variant", $.type_identifier),
        optional(
          choice(
            seq(
              "(",
              optional($._newline),
              commaSep(optional($._newline), $._pattern),
              optional($._newline),
              ")",
            ),
            seq(
              "{",
              optional($._newline),
              commaSep(optional($._newline), $.field_pattern),
              optional(","),
              optional($._newline),
              "}",
            ),
          ),
        ),
      ),

    struct_pattern: ($) =>
      seq(
        field("type", $.type_identifier),
        "{",
        optional($._newline),
        commaSep(optional($._newline), $.field_pattern),
        optional(","),
        optional($._newline),
        "}",
      ),

    // `Foo(a, b)`, `Foo()`, or just `Foo` (bare unit-variant
    // shorthand). The arguments are optional so the same rule covers
    // all three shapes.
    constructor_pattern: ($) =>
      seq(
        field("name", $.type_identifier),
        optional(
          seq(
            "(",
            optional($._newline),
            commaSep(optional($._newline), $._pattern),
            optional($._newline),
            ")",
          ),
        ),
      ),

    list_pattern: ($) =>
      seq(
        "[",
        optional($._newline),
        optional(commaSep1(optional($._newline), $._pattern)),
        optional($._newline),
        "]",
      ),

    tuple_pattern: ($) =>
      seq(
        "(",
        optional($._newline),
        $._pattern,
        repeat1(seq(",", optional($._newline), $._pattern)),
        optional($._newline),
        ")",
      ),

    field_pattern: ($) =>
      seq(field("name", $.identifier), ":", field("pattern", $._pattern)),

    // ====================================================================
    // 17. Binary / bitstring literals
    // ====================================================================

    binary_literal: ($) =>
      seq(
        "<<",
        optional($._newline),
        optional(commaSep1(optional($._newline), $.binary_segment)),
        optional($._newline),
        ">>",
      ),

    binary_pattern: ($) =>
      seq(
        "<<",
        optional($._newline),
        optional(commaSep1(optional($._newline), $.binary_segment)),
        optional($._newline),
        ">>",
      ),

    // The wildcard value form only makes sense in patterns (`<<_::8>>`),
    // but the segment rule is shared with literals; accepting the
    // superset keeps the grammar simple.
    binary_segment: ($) =>
      seq(
        field("value", choice($.wildcard, $._expression)),
        optional(
          choice(
            seq(":", field("type", $._type_expression)),
            seq(
              "::",
              field("size", $._expression),
              optional($.binary_modifier_byte),
              repeat($.binary_modifier),
            ),
          ),
        ),
      ),

    binary_modifier_byte: ($) => "byte",

    binary_modifier: ($) => choice("signed", "unsigned", "big", "little"),

    // ====================================================================
    // 18. Literals
    // ====================================================================

    _literal: ($) =>
      choice($.integer, $.float, $.boolean, $.string, $.multiline_string),

    integer: ($) =>
      choice(/[0-9][0-9_]*/, /0x[0-9a-fA-F][0-9a-fA-F_]*/, /0b[01][01_]*/),

    float: ($) => /[0-9][0-9_]*\.[0-9][0-9_]*/,

    boolean: ($) => choice("true", "false"),

    list: ($) =>
      seq(
        "[",
        optional($._newline),
        optional(
          seq(commaSep1(optional($._newline), $._expression), optional(",")),
        ),
        optional($._newline),
        "]",
      ),

    map: ($) =>
      choice(
        seq("[", optional($._newline), ":", optional($._newline), "]"),
        seq(
          "[",
          optional($._newline),
          commaSep1(optional($._newline), $.map_entry),
          optional(","),
          optional($._newline),
          "]",
        ),
      ),

    map_entry: ($) =>
      seq(
        field("key", $._expression),
        ":",
        optional($._newline),
        field("value", $._expression),
      ),

    // ====================================================================
    // 19. Strings
    // ====================================================================

    string: ($) =>
      seq(
        '"',
        repeat(choice($._string_content, $.escape, $.interpolation)),
        $._string_close,
      ),

    multiline_string: ($) =>
      seq(
        '"""',
        repeat(choice($._mstring_content, $.escape, $.interpolation)),
        $._mstring_close,
      ),

    escape: ($) => /\\["\\nrt#0]/,

    interpolation: ($) =>
      seq(
        "#{",
        $._expression,
        optional(seq(":", field("format", alias(FORMAT_SPEC, $.format_spec)))),
        "}",
      ),

    // ====================================================================
    // 20. Lexical
    // ====================================================================

    identifier: ($) => token(IDENT),

    type_identifier: ($) => token(TYPE_IDENT),

    // A `#` followed by `{` starts string interpolation, not a comment.
    // We disambiguate at the lexer level by only accepting comments that
    // are either a bare `#` (longest-match rules out interpolation
    // because `#{` is a longer literal) or `#` followed by a non-`{`
    // continuation.
    comment: ($) => token(choice("#", seq("#", /[^{\n][^\n]*/))),
  },
});

// ─────────────────────────────────────────────────────────────────────
// Grammar helpers
// ─────────────────────────────────────────────────────────────────────

// `def name[<T>][(p)] [-> R] [! E]` is the prefix shared by every
// function-like declaration form (function_declaration,
// priv_function, extern_function_declaration, protocol_method).
// Returns an array of grammar fragments meant to be spread into the
// calling `seq(...)` call so the resulting state machine is flat
// (nested `seq` nodes can confuse tree-sitter's GLR exploration).
//
// The optional newline between `(...)` and `->` / `!` mirrors the
// reference parser's newline skip before the return signature and
// lets long signatures wrap. No newline between `-> T` and `! E`.
function fnHeader($) {
  return [
    "def",
    field("name", $.identifier),
    optional(field("type_parameters", $.type_parameters)),
    optional(field("parameters", $.parameters)),
    optional($._newline),
    optional(field("return_type", $.return_type)),
    optional(field("error_type", $.error_type)),
  ];
}

// `[\n] [field=block] [\n]` — the tail used before any closer
// (`end`, `else`, ...) on block-bearing constructs. `block`
// deliberately does not consume its own trailing newline (see the
// comment on the `block` rule), so this helper is the canonical way
// to bridge between a block's last statement and the closing
// keyword in the surrounding rule. Returns an array (see `fnHeader`).
function blockBody($, fieldName = "body") {
  return [
    optional($._newline),
    optional(field(fieldName, $.block)),
    optional($._newline),
  ];
}

function commaSep(sep, rule) {
  return optional(commaSep1(sep, rule));
}

function commaSep1(sep, rule) {
  return seq(rule, repeat(seq(",", sep, rule)));
}

function sepBy1(sep, rule) {
  return seq(rule, repeat(seq(sep, rule)));
}
