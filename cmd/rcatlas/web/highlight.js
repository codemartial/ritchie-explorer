// Splits Ritchie source into coloured tokens with the TextMate grammar of the
// website, so that this page and the website colour source by the same rules.
window.Atlas = window.Atlas || {};
(() => {
  "use strict";

  const literal = String.raw;
  const GRAMMAR = {
    patterns: [
      { include: "#comments" },
      { include: "#strings" },
      { name: "constant.numeric.ri", match: literal`(?<!\w)(?:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[-+]\d{2}:\d{2})|d(?:\d{4}|[-+]\d{6})-\d{2}-\d{2}|t\d{2}:\d{2}:\d{2}(?:\.\d+)?|\d[\d_]*(?:ns|us|ms|s|m|h|d)(?:\d[\d_]*(?:ns|us|ms|s|m|h|d))*|0x[0-9a-fA-F][0-9a-fA-F_]*|0o[0-7][0-7_]*|0b[01][01_]*|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][-+]?\d[\d_]*)?)(?!\w)` },
      { name: "entity.name.class.ri", match: literal`\$[A-Z][A-Za-z0-9]*` },
      { name: "support.class.ri", match: literal`@[A-Z][A-Za-z0-9]*` },
      { name: "entity.name.type.projection.ri", match: literal`(?<![\w)\]])%[A-Z][A-Za-z0-9]*` },
      { name: "entity.name.function.query.ri", match: literal`(?<![\w)\]])%[a-z][A-Za-z0-9_]*` },
      { name: "entity.name.exception.ri", match: literal`\b[A-Z][A-Za-z0-9]*!(?!=)` },
      { name: "keyword.control.ri", match: literal`\b(?:and|any|break|case|continue|contract|create|else|for|handle|if|in|is|match|not|or|return|then|unique|where|self)\b` },
      { name: "constant.language.ri", match: literal`\b(?:true|false|none)\b` },
      { name: "constant.other.ri", match: literal`\b[A-Z][A-Z0-9_]*[A-Z0-9]\b` },
      { name: "entity.name.type.ri", match: literal`\b[A-Z][A-Za-z0-9]*\b` },
      { name: "entity.name.function.ri", match: literal`\b[a-z][A-Za-z0-9_]*(?=\s*\()` },
      { name: "keyword.operator.ri", match: literal`=>|->|::|==|!=|<=|>=|\+=|-=|\*=|/=|[-+*/%<>=?|#]` },
    ],
    comments: [
      { name: "comment.line.double-slash.ri", begin: "//", end: "$" },
      { name: "comment.block.ri", begin: literal`/\*`, end: literal`\*/`, patterns: [{ include: "#comments" }] },
    ],
    strings: [
      { name: "string.quoted.double.ri", begin: 'f?"', end: '"', patterns: [
        { name: "constant.character.escape.ri", match: literal`\\(?:[ntr0"\\{}]|u\{[0-9a-fA-F]+\})` },
        { name: "meta.interpolation.ri", begin: literal`\{`, end: literal`\}` },
      ] },
      { name: "string.quoted.other.ri", begin: "f?`", end: "`", patterns: [{ name: "meta.interpolation.ri", begin: literal`\{`, end: literal`\}` }] },
    ],
  };
  // The longest entry that is a prefix of a scope gives the class of a token.
  const CLASSES = [
    ["comment", "t-co"], ["string", "t-st"], ["constant.character.escape", "t-st"], ["constant", "t-nu"], ["entity.name.class", "t-en"],
    ["support.class", "t-sv"], ["entity.name.type", "t-ty"], ["entity.name.exception", "t-er"], ["entity.name.function", "t-fn"], ["keyword.control", "t-kw"],
  ];
  const classOf = (scope) => {
    let best = "", length = -1;
    for (const [prefix, name] of CLASSES) if ((scope === prefix || scope.startsWith(`${prefix}.`)) && prefix.length > length) { best = name; length = prefix.length; }
    return best;
  };

  const shared = {};
  const compile = (patterns) => patterns.map((p) => {
    if (p.include) {
      const key = p.include.slice(1);
      if (!shared[key]) {
        shared[key] = [];
        shared[key].push(...compile(GRAMMAR[key]));
      }
      return { group: shared[key] };
    }
    const pattern = (s) => s && new RegExp(s, "g");
    return { name: classOf(p.name), match: pattern(p.match), begin: pattern(p.begin), end: pattern(p.end), patterns: compile(p.patterns || []) };
  });
  const flat = (rule) => rule.flat || (rule.flat = rule.patterns.flatMap((p) => p.group || [p]));
  const root = { name: "", patterns: compile(GRAMMAR.patterns) };

  // Splits one line from the rules that earlier lines began and did not end.
  const split = (line, stack) => {
    const tokens = [];
    const emit = (text, own) => {
      if (!text) return;
      let name = own || "";
      for (let i = stack.length - 1; i >= 0 && !name; i--) name = stack[i].name;
      tokens.push([text, name]);
    };
    let at = 0;
    while (at <= line.length) {
      const context = stack[stack.length - 1] || root;
      let best = null, rule = null;
      if (context.end) {
        context.end.lastIndex = at;
        best = context.end.exec(line);
      }
      for (const r of flat(context)) {
        const pattern = r.match || r.begin;
        pattern.lastIndex = at;
        const m = pattern.exec(line);
        if (m && (!best || m.index < best.index)) { best = m; rule = r; }
      }
      if (!best) break;
      emit(line.slice(at, best.index));
      if (!rule) {
        emit(best[0]);
        stack.pop();
      } else if (rule.match) emit(best[0], rule.name);
      else {
        stack.push(rule);
        emit(best[0]);
      }
      at = best.index + best[0].length;
      if (!best[0]) {
        if (at >= line.length) break;
        emit(line[at++]);
      }
    }
    if (at < line.length) emit(line.slice(at));
    return tokens;
  };

  // Returns one array of [text, class] tokens for each line of source.
  Atlas.highlight = (text) => {
    const stack = [];
    return text.split("\n").map((line) => split(line, stack));
  };
})();
