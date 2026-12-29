// src/engine.js
var normalizationForms = /* @__PURE__ */ new Set(["NFC", "NFD", "NFKC", "NFKD"]);
function compileTokens(entries) {
  if (!Array.isArray(entries)) throw new TypeError("Expected a token table");
  const root = { children: /* @__PURE__ */ new Map() };
  for (const pair of entries) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string" || pair[0] === "" || typeof pair[1] !== "string") {
      throw new TypeError("Expected a [non-empty source, replacement] string pair");
    }
    const [source, replacement] = pair;
    let node = root;
    for (const character of source) {
      if (!node.children.has(character)) node.children.set(character, { children: /* @__PURE__ */ new Map() });
      node = node.children.get(character);
    }
    if (node.replacement !== void 0) throw new TypeError(`Duplicate token: ${source}`);
    node.replacement = replacement;
  }
  return (text) => {
    const characters = Array.from(text);
    const output = [];
    for (let start = 0; start < characters.length; ) {
      let node = root;
      let end = start;
      let replacement;
      for (let index = start; index < characters.length; index++) {
        node = node.children.get(characters[index]);
        if (!node) break;
        if (node.replacement !== void 0) {
          end = index + 1;
          replacement = node.replacement;
        }
      }
      output.push(replacement ?? characters[start]);
      start = replacement === void 0 ? start + 1 : end;
    }
    return output.join("");
  };
}
function compilePipeline(steps) {
  if (!Array.isArray(steps)) throw new TypeError("Expected a conversion pipeline");
  const operations = steps.map((step) => {
    switch (step?.type) {
      case "tokens":
        return compileTokens(step.entries);
      case "replace": {
        const { pattern, flags = "gu", replacement } = step;
        if (typeof pattern !== "string" || typeof flags !== "string" || typeof replacement !== "string" || flags.includes("y")) {
          throw new TypeError("Expected a non-sticky regex pattern and string replacement");
        }
        const regex = new RegExp(pattern, flags);
        return (text) => text.replace(regex, replacement);
      }
      case "normalize": {
        const { form } = step;
        if (!normalizationForms.has(form)) throw new TypeError("Invalid normalization form");
        return (text) => text.normalize(form);
      }
      default:
        throw new TypeError(`Unknown conversion step: ${step?.type}`);
    }
  });
  return (text) => operations.reduce((value, operation) => operation(value), text);
}

// src/index.js
var fonts = /* @__PURE__ */ new Map();
var names = /* @__PURE__ */ new Map();
function identifier(name) {
  if (typeof name !== "string" || !name.trim()) throw new TypeError("Expected a font name");
  return name.trim().toLowerCase();
}
function registerFont(mapping) {
  const { id, name, script, language, aliases: aliases3 = [], toUnicode, fromUnicode } = mapping ?? {};
  for (const value of [id, name, script, language]) identifier(value);
  if (!Array.isArray(aliases3)) throw new TypeError("Expected an array of font aliases");
  const key = identifier(id);
  const identifiers = /* @__PURE__ */ new Set([key, ...aliases3.map(identifier)]);
  for (const alias of identifiers) {
    if (alias === "unicode" || names.has(alias)) throw new RangeError(`Font name already registered: ${alias}`);
  }
  const metadata = { id: key, name, script, language, aliases: [...aliases3] };
  const font = {
    metadata,
    toUnicode: compilePipeline(toUnicode),
    fromUnicode: compilePipeline(fromUnicode)
  };
  fonts.set(key, font);
  for (const alias of identifiers) names.set(alias, font);
}
function listFonts() {
  return Array.from(fonts.values(), ({ metadata }) => ({
    ...metadata,
    aliases: [...metadata.aliases]
  }));
}
function resolveFont(name) {
  const key = identifier(name);
  if (key === "unicode") return null;
  const font = names.get(key);
  if (!font) throw new RangeError(`Unknown font: ${name}`);
  return font;
}
function convert(text, { from, to } = {}) {
  if (typeof text !== "string") throw new TypeError("Expected a string");
  const source = resolveFont(from);
  const target = resolveFont(to);
  if (source === target) return text;
  const unicode = source ? source.toUnicode(text) : text;
  return target ? target.fromUnicode(unicode) : unicode;
}

// mappings/krutidev.js
var canonicalGroups = [
  ["v\u201A vks vkS vk v b\xB1 bZ b m \xC5 ,s , _", "\u0911 \u0913 \u0914 \u0906 \u0905 \u0908\u0902 \u0908 \u0907 \u0909 \u090A \u0910 \u090F \u090B"],
  [
    `d D [k [ x X ?k ? \xB3 p P N t T > \xF7 \xA5 V B M < .k . r R Fk F n /k / u U i I Q \xB6 c C Hk H e E ; \xB8 j y Y G o O 'k ' "k " l L g`,
    "\u0915 \u0915\u094D \u0916 \u0916\u094D \u0917 \u0917\u094D \u0918 \u0918\u094D \u0919 \u091A \u091A\u094D \u091B \u091C \u091C\u094D \u091D \u091D\u094D \u091E \u091F \u0920 \u0921 \u0922 \u0923 \u0923\u094D \u0924 \u0924\u094D \u0925 \u0925\u094D \u0926 \u0927 \u0927\u094D \u0928 \u0928\u094D \u092A \u092A\u094D \u092B \u092B\u094D \u092C \u092C\u094D \u092D \u092D\u094D \u092E \u092E\u094D \u092F \u092F\u094D \u0930 \u0932 \u0932\u094D \u0933 \u0935 \u0935\u094D \u0936 \u0936\u094D \u0937 \u0937\u094D \u0938 \u0938\u094D \u0939"
  ],
  [
    "\xB6+ d+ [+k [+ x+ T+ t+ M+ <+ Q+ ;+ j+ u+",
    "\u092B\u093C\u094D \u0915\u093C \u0916\u093C \u0916\u093C\u094D \u0917\u093C \u091C\u093C\u094D \u091C\u093C \u0921\u093C \u0922\u093C \u092B\u093C \u092F\u093C \u0931 \u0929"
  ],
  [
    "\xD9k \xD9 \xE4 \u2013 \u2014 \xE9 \u2122 \xE0 \xE1 \xE2 \xE3 \xBAz \xBA \xED {k { = \xAB N\xEE V\xEE B\xEE M\xEE <\xEE | K } J V\xAA M\xAA <\xAA\xAA N\xAA \xD8 \xDD nzZ \xE6 \xE7 xz # : \xF4 \xEA \xEB \xEC \xEF ) z \xEE",
    "\u0924\u094D\u0924 \u0924\u094D\u0924\u094D \u0915\u094D\u0924 \u0926\u0943 \u0915\u0943 \u0928\u094D\u0928 \u0928\u094D\u0928\u094D \u0939\u094D\u0928 \u0939\u094D\u092F \u0939\u0943 \u0939\u094D\u092E \u0939\u094D\u0930 \u0939\u094D \u0926\u094D\u0926 \u0915\u094D\u0937 \u0915\u094D\u0937\u094D \u0924\u094D\u0930 \u0924\u094D\u0930\u094D \u091B\u094D\u092F \u091F\u094D\u092F \u0920\u094D\u092F \u0921\u094D\u092F \u0922\u094D\u092F \u0926\u094D\u092F \u091C\u094D\u091E \u0926\u094D\u0935 \u0936\u094D\u0930 \u091F\u094D\u0930 \u0921\u094D\u0930 \u0922\u094D\u0930 \u091B\u094D\u0930 \u0915\u094D\u0930 \u092B\u094D\u0930 \u0930\u094D\u0926\u094D\u0930 \u0926\u094D\u0930 \u092A\u094D\u0930 \u0917\u094D\u0930 \u0930\u0941 \u0930\u0942 \u0915\u094D\u0915 \u091F\u094D\u091F \u091F\u094D\u0920 \u0921\u094D\u0921 \u0921\u094D\u0922 \u0926\u094D\u0927 \u094D\u0930 \u094D\u092F"
  ],
  ["\u201A ks kS k h q w ` s S a \xA1 % W \u2022 ~ +", "\u0949 \u094B \u094C \u093E \u0940 \u0941 \u0942 \u0943 \u0947 \u0948 \u0902 \u0901 \u0903 \u0945 \u093D \u094D \u093C"],
  ["\xE5 \u0192 \u201E \u2026 \u2020 \u2021 \u02C6 \u2030 \u0160 \u2039 \u0152 AA A - & ] @ \xBC \xBD \xBF \xC0 \xBE (", "\u0966 \u0967 \u0968 \u0969 \u096A \u096B \u096C \u096D \u096E \u096F \u0970 \u0965 \u0964 . - , / ( ) { } = ;"],
  [`\\ ^ * \xDE \xDF \u2018 \u201C`, `? \u2018 \u2019 \u201C \u201D " '`]
];
var legacyAliases = [
  ["\xC3 Dk \xA3 Xk \xC4 Pk Tk \xE8k \xCB \xE8 Uk Ik Ck \xD2 Ek Yk Ok Lk", "\u0908 \u0915 \u0916 \u0917 \u0918 \u091A \u091C \u0927 \u0927\u094D \u0927\u094D \u0928 \u092A \u092C \u092D \u092E \u0932 \u0935 \u0938"],
  ["=kk f=k \xC1 \xC8 \xCC \xCD \xCE \xCF \xD1 \xD3 \xD4 \xD6 \xDCk \xDC ~j \xAA \u0178k \u0178", "\u0924\u094D\u0930\u093E \u0924\u094D\u0930\u093F \u092A\u094D\u0930 \u0940\u0902 \u0926\u094D\u0926 \u091F\u094D\u091F \u091F\u094D\u0920 \u0921\u094D\u0921 \u0915\u0943 \u094D\u092F \u0921\u094D\u0922 \u091D\u094D \u0936 \u0936\u094D \u094D\u0930 \u094D\u0930 \u0924\u094D\u0924 \u0924\u094D\u0924\u094D"],
  ["\xA2 \xA8 \xA9", "\u0947 \u094B \u094C"],
  ["\xB7 \u2219 \xF1 \u2019 \u201D aa sas", `\u093D \u093D \u0970 " ' \u0902 \u0947\u0902`]
];
function pairs(groups) {
  return groups.flatMap(([source, target]) => {
    const keys = source.split(" ");
    const values = target.split(" ");
    if (keys.length !== values.length) throw new Error("Mismatched Kruti Dev mapping row");
    return keys.map((key, index) => [key, values[index]]);
  });
}
var canonical = [...pairs(canonicalGroups), [" \u0903", ":"]];
var consonant = "[\u0915-\u0939\u0958-\u095F\u0931\u0934\u0929]\u093C?";
var joiner = "[\u200C\u200D]";
var cluster = `${consonant}(?:\u094D${joiner}?${consonant})*`;
var vowelSigns = "\u093E\u093F\u0940\u0941\u0942\u0943\u0944\u0945\u0947\u0948\u0949\u094B\u094C";
var independentVowels = "\u0906\u0907\u0908\u0909\u090A\u090B\u0960\u090D\u090F\u0910\u0911\u0913\u0914";
var finals = "\u0901\u0902\u0903";
var marks = `[${vowelSigns}${finals}]*`;
var syllable = `${cluster}(?:\u094D${joiner}?|${marks})`;
var leading = "(?<![\u094D\u200C\u200D])";
var normalize = { type: "normalize", form: "NFC" };
var replace = (pattern, replacement) => ({ type: "replace", pattern, replacement });
var tokens = (entries) => ({ type: "tokens", entries });
var excessVowels = Array.from(
  vowelSigns,
  (sign, index) => replace(`(?<=[\u0905${independentVowels}${vowelSigns}][${finals}]?)${sign}`, independentVowels[index])
);
function createDevanagari010Pipelines({
  decodeGlyphs = [],
  encodeGlyphs = [],
  spellingRules = [],
  beforeEncoding = []
} = {}) {
  const decoding = new Map([
    ...canonical,
    ...pairs(legacyAliases),
    ["QZ+", "\u092B\u093CZ"],
    ["ZZ", "Z"],
    ["\xCA", "\u0940Z"],
    ["\xB1", "Z\u0902"],
    ...decodeGlyphs
  ]);
  const encoding = new Map([
    ...canonical.map(([legacy, unicode]) => [unicode, legacy]),
    ["\u093F", "f"],
    ...encodeGlyphs
  ]);
  const toUnicode = [
    tokens([...decoding]),
    replace(`\xC6(${cluster})`, "\u0930\u094D$1\u093F"),
    replace(`\xC9(${cluster})`, "\u0930\u094D$1\u093F\u0902"),
    replace(`\xC7(${cluster})`, "$1\u093F\u0902"),
    replace(`f(${cluster})`, "$1\u093F"),
    replace(`${leading}(${syllable})Z`, "\u0930\u094D$1"),
    replace("f", "\u093F"),
    // Attach leading vowel and final marks to a base in the same word.
    replace(`(?<![\\p{L}\\p{M}\\p{N}])([${vowelSigns}${finals}]+)(${cluster}|[\u0905${independentVowels}])`, "$2$1"),
    replace(`(${consonant})([${finals}]+)([${vowelSigns}]+)`, "$1$3$2"),
    replace(`([${finals}])\\1+`, "$1"),
    // A base takes one vowel sign. Keep any additional vowels as letters.
    ...excessVowels,
    normalize,
    ...spellingRules
  ];
  const fromUnicode = [
    normalize,
    replace(`${leading}\u0930\u094D(${syllable})`, "$1Z"),
    replace(`${leading}(${cluster})\u093F`, "f$1"),
    ...beforeEncoding,
    tokens([...encoding])
  ];
  return { toUnicode, fromUnicode };
}
var krutidev_default = {
  id: "krutidev",
  name: "Kruti Dev 010",
  script: "Deva",
  language: "hi",
  aliases: ["kruti dev", "kruti dev 010", "krutidev010", "kruti-dev", "kruti-dev-010"],
  ...createDevanagari010Pipelines()
};

// mappings/anmollipi/glyphs.js
var glyphs = [
  ["\u0A73", "a"],
  ["\u0A05", "A"],
  ["\u0A72", "e"],
  ["\u0A06", "Aw"],
  ["\u0A07", "ie", "ei"],
  ["\u0A08", "eI"],
  ["\u0A09", "au"],
  ["\u0A0A", "aU"],
  ["\u0A0F", "ey"],
  ["\u0A10", "AY"],
  ["\u0A13", "E", "ao"],
  ["\u0A14", "AO"],
  ["\u0A06\u0A02", "AW"],
  ["\u0A08\u0A02", "eIN", "e\u02C6\xD8I", "eN\xD8I"],
  ["\u0A08\u0A70", "eIM", "e\xB5\xD8I", "eM\xD8I"],
  ["\u0A38", "s"],
  ["\u0A39", "h"],
  ["\u0A15", "k"],
  ["\u0A16", "K"],
  ["\u0A17", "g"],
  ["\u0A18", "G"],
  ["\u0A19", "|"],
  ["\u0A1A", "c"],
  ["\u0A1B", "C"],
  ["\u0A1C", "j"],
  ["\u0A1D", "J"],
  ["\u0A1E", "\\"],
  ["\u0A1F", "t"],
  ["\u0A20", "T"],
  ["\u0A21", "f"],
  ["\u0A22", "F"],
  ["\u0A23", "x"],
  ["\u0A24", "q"],
  ["\u0A25", "Q"],
  ["\u0A26", "d"],
  ["\u0A27", "D"],
  ["\u0A28", "n"],
  ["\u0A2A", "p"],
  ["\u0A2B", "P"],
  ["\u0A2C", "b"],
  ["\u0A2D", "B"],
  ["\u0A2E", "m"],
  ["\u0A2F", "X"],
  ["\u0A30", "r"],
  ["\u0A32", "l"],
  ["\u0A35", "v"],
  ["\u0A5C", "V"],
  ["\u0A38\u0A3C", "S", "s\xE6"],
  ["\u0A16\u0A3C", "^", "K\xE6"],
  ["\u0A17\u0A3C", "Z", "g\xE6"],
  ["\u0A1C\u0A3C", "z", "j\xE6"],
  ["\u0A2B\u0A3C", "&", "P\xE6"],
  ["\u0A32\u0A3C", "L", "l\xE6"],
  ["\u0A4D\u0A30", "R", "\xAE"],
  ["\u0A4D\u0A39", "H"],
  ["\u0A4D\u0A35", "\xCD"],
  ["\u0A4D\u0A2F", "\xCE", "\xEE"],
  ["\u0A4D\u0A1A", "\xE7"],
  ["\u0A4D\u0A24", "\u0153"],
  ["\u0A4D\u0A28", "\u02DC"],
  ["\u0A4D\u0A1F", "\u2020"],
  ["\u0A4D\u0A39\u0A42", "\xA7"],
  ["\u0A75", "\xB4", "\xCF"],
  ["\u0A3E", "w"],
  ["\u0A40", "I"],
  ["\u0A41", "u", "\xFC"],
  ["\u0A42", "U", "\xA8"],
  ["\u0A47", "y"],
  ["\u0A48", "Y"],
  ["\u0A4B", "o"],
  ["\u0A4C", "O"],
  ["\u0A3C", "\xE6"],
  ["\u0A3E\u0A02", "W"],
  ["\u0A02", "N", "\u02C6"],
  ["\u0A70", "M", "\xB5", "\u03BC"],
  ["\u0A40\u0A02", "\u02C6\xD8I", "N\xD8I"],
  ["\u0A40\u0A70", "\xB5\xD8I", "M\xD8I"],
  ["\u0A28\u0A42\u0A70", "nUM", "\u0192"],
  ["\u0A71", "`", "~", "\xA4"],
  ["\u0A51", "@"],
  ["\u0A03", "\xDA"],
  ["\u0A66", "\xFA"],
  ["\u0A67", "\xF1"],
  ["\u0A68", "\xF2"],
  ["\u0A69", "\xF3"],
  ["\u0A6A", "\xF4"],
  ["\u0A6B", "\xF5"],
  ["\u0A6C", "\xF6"],
  ["\u0A6D", "\xF7"],
  ["\u0A6E", "\xF8"],
  ["\u0A6F", "\xF9"],
  ["\u0964", "["],
  ["\u0965", "]", "\xD2"],
  ["\u0A74", "<>", "\xA1", "\xC5\xC6", "\xC5\xE5"],
  ["\u262C", "\xC7"],
  ["\xD7", "\xBF"]
];

// mappings/anmollipi/index.js
var consonant2 = "[\u0A15-\u0A39\u0A59-\u0A5E]\u0A3C?";
var cluster2 = `${consonant2}(?:\u0A4D[\\u200c\\u200d]?${consonant2}|\u0A75)*`;
var clusterStart = "(?<![\u0A4D\\u200c\\u200d])";
var wordStart = "(?<![\\p{L}\\p{M}])";
var wordEnd = "(?![\\p{L}\\p{M}])";
var vowelsAndNasals = "[\u0A3E\u0A3F\u0A40\u0A41\u0A42\u0A47\u0A48\u0A4B\u0A4C\u0A02\u0A70]";
var tokens2 = (entries) => ({ type: "tokens", entries });
var replace2 = (pattern, replacement) => ({ type: "replace", pattern, replacement });
var normalize2 = { type: "normalize", form: "NFC" };
var preferred = new Map(glyphs.map(([unicode, legacy]) => [unicode, legacy]));
var lowerVowels = [...preferred].filter(([unicode]) => /^(?:੍[ਰਹਵਯਚਤਨਟ]|[ੵੑ])$/u.test(unicode)).flatMap(([unicode, legacy]) => [[unicode + "\u0A41", legacy + "\xFC"], [unicode + "\u0A42", legacy + "\xA8"]]).filter(([unicode]) => !preferred.has(unicode));
var anmollipi_default = {
  id: "anmollipi",
  name: "AnmolLipi",
  script: "Guru",
  language: "pa",
  aliases: ["anmol lipi", "anmol-lipi", "anmollipi regular"],
  toUnicode: [
    tokens2(glyphs.flatMap(([unicode, ...legacy]) => legacy.map((key) => [key, unicode]))),
    // The legacy marks can appear before the subjoined letter or after the base.
    replace2(`(${vowelsAndNasals}+)((?:\u0A4D[\u0A39\u0A30\u0A35\u0A2F\u0A1A\u0A24\u0A28\u0A1F]|\u0A75)+)`, "$2$1"),
    replace2(`i(${cluster2})`, "$1\u0A3F"),
    replace2("i", "\u0A3F"),
    // A trailing addak marks the last consonant of the word.
    replace2(`(?<=[\\p{Script=Gurmukhi}])${clusterStart}(${cluster2})\u0A71${wordEnd}`, "\u0A71$1"),
    replace2("\u0A3F\u0A3C", "\u0A3C\u0A3F"),
    normalize2
  ],
  fromUnicode: [
    normalize2,
    // Keep the requested legacy spelling of the standalone word ਵਿੱਚ.
    replace2(`${wordStart}\u0A35\u0A3F\u0A71\u0A1A${wordEnd}`, "\u0A35\u0A3F\u0A1A\u0A71"),
    replace2(`${clusterStart}(${cluster2})\u0A3F`, "i$1"),
    tokens2([...preferred, ...lowerVowels, ["\u0A3F", "i"]])
  ]
};

// mappings/asees/glyphs.js
var glyphs2 = [
  ["\u0A73", "T"],
  ["\u0A05", "n"],
  ["\u0A72", "J"],
  ["\u0A06", "nk"],
  ["\u0A07", "fJ", "Jf"],
  ["\u0A08", "Jh"],
  ["\u0A09", "T["],
  ["\u0A0A", "T{"],
  ["\u0A0F", "J/"],
  ["\u0A10", "n?"],
  ["\u0A13", "U", "T'"],
  ["\u0A14", 'n"'],
  ["\u0A06\u0A02", "nK", "nkA"],
  ["\u0A38", ";"],
  ["\u0A39", "j"],
  ["\u0A15", "e"],
  ["\u0A16", "y"],
  ["\u0A17", "r"],
  ["\u0A18", "x"],
  ["\u0A19", "C"],
  ["\u0A1A", "u"],
  ["\u0A1B", "S"],
  ["\u0A1C", "i", "\xCE"],
  ["\u0A1D", "M"],
  ["\u0A1E", "R"],
  ["\u0A1F", "N"],
  ["\u0A20", "m"],
  ["\u0A21", "v"],
  ["\u0A22", "Y"],
  ["\u0A23", "D"],
  ["\u0A24", "s"],
  ["\u0A25", "E"],
  ["\u0A26", "d"],
  ["\u0A27", "X"],
  ["\u0A28", "B"],
  ["\u0A2A", "g"],
  ["\u0A2B", "c"],
  ["\u0A2C", "p"],
  ["\u0A2D", "G"],
  ["\u0A2E", "w"],
  ["\u0A2F", ":"],
  ["\u0A30", "o"],
  ["\u0A32", "b"],
  ["\u0A35", "t"],
  ["\u0A5C", "V"],
  ["\u0A38\u0A3C", "P", ";a"],
  ["\u0A16\u0A3C", "\\", "ya"],
  ["\u0A17\u0A3C", "}", "ra"],
  ["\u0A1C\u0A3C", "I", "ia"],
  ["\u0A2B\u0A3C", "|", "ca"],
  ["\u0A32\u0A3C", "+", "ba"],
  ["\u0A4D\u0A30", "q", "\xAE"],
  ["\u0A4D\u0A39", "Q", "="],
  ["\u0A4D\u0A35", "_"],
  ["\u0A4D\u0A2F", "\xCF"],
  ["\u0A4D\u0A1A", "\xE7"],
  ["\u0A4D\u0A24", "\u0153"],
  ["\u0A4D\u0A28", "\u02DC"],
  ["\u0A4D\u0A1F", "\u2020"],
  ["\u0A4D\u0A39\u0A42", "\xA7"],
  ["\u0A30\u0A41", "W", "o["],
  ["\u0A28\u0A42\u0A70", "B{z", "\u0192"],
  ["\u0A3E", "k"],
  ["\u0A40", "h"],
  ["\u0A41", "[", "\xFC"],
  ["\u0A42", "{", "\xA8"],
  ["\u0A47", "/"],
  ["\u0A48", "?"],
  ["\u0A4B", "'"],
  ["\u0A4C", '"'],
  ["\u0A3C", "a"],
  ["\u0A3E\u0A02", "K", "kA"],
  ["\u0A02", "A", "\u02C6"],
  ["\u0A70", "z", "\xB5", "\u03BC"],
  ["\u0A71", "Z", "~", "\xA4"],
  ["\u0A4D", "-", "\u2010"],
  ["\u0A03", "\xDA"],
  ["\u0A66", "\xFA"],
  ["\u0A67", "\xF1"],
  ["\u0A68", "\xF2"],
  ["\u0A69", "\xF3"],
  ["\u0A6A", "\xF4"],
  ["\u0A6B", "\xF5"],
  ["\u0A6C", "\xF6"],
  ["\u0A6D", "\xF7"],
  ["\u0A6E", "\xF8"],
  ["\u0A6F", "\xF9"],
  ["\u0964", "."],
  ["\u0965", "]", "\xD2"],
  ["\u0A74", ">", "\xA1", "\xC5", "\xC6", "\xE5", "\u2039"],
  ["\u262C", "\xC7"],
  ["\u25C6", "\u2022"],
  ["!", "`"],
  ["?", "<"],
  [".", "H"],
  [";", "l"],
  [":", "L"],
  ["*", "!"],
  ["%", "#"],
  ["/", "$"],
  ["\xD7", "%", "\xD7"],
  ["=", "&"],
  ["+", "O"],
  ["-", "F"],
  ["\u2013", "^", "\u2013"],
  ["#", "\xAB"],
  ["$", "\xBB"],
  ["\u2019", "*", "\u2019"],
  ["\u201D", "@", "\u201D"]
];

// mappings/asees/index.js
var consonant3 = "[\u0A15-\u0A39\u0A59-\u0A5E]\u0A3C?";
var cluster3 = `${consonant3}(?:\u0A4D[\\u200c\\u200d]?${consonant3})*`;
var clusterStart2 = "(?<![\u0A4D\\u200c\\u200d])";
var vowels = "[\u0A3E\u0A3F\u0A40\u0A41\u0A42\u0A47\u0A48\u0A4B\u0A4C]";
var tokens3 = (entries) => ({ type: "tokens", entries });
var replace3 = (pattern, replacement) => ({ type: "replace", pattern, replacement });
var normalize3 = { type: "normalize", form: "NFC" };
var preferred2 = new Map(glyphs2.map(([unicode, legacy]) => [unicode, legacy]));
var lowerVowels2 = [...preferred2].filter(([unicode]) => /^੍[ਰਹਵਯਚਤਨਟ]$/u.test(unicode)).flatMap(([unicode, legacy]) => [[unicode + "\u0A41", legacy + "\xFC"], [unicode + "\u0A42", legacy + "\xA8"]]).filter(([unicode]) => !preferred2.has(unicode));
var asees_default = {
  id: "asees",
  name: "Asees",
  script: "Guru",
  language: "pa",
  aliases: ["asees regular"],
  toUnicode: [
    tokens3(glyphs2.flatMap(([unicode, ...legacy]) => legacy.map((key) => [key, unicode]))),
    // Some documents place a vowel sign ahead of the pairin letter.
    replace3(`(${vowels}+)((?:\u0A4D[\u0A39\u0A30\u0A35\u0A2F\u0A1A\u0A24\u0A28\u0A1F])+)`, "$2$1"),
    replace3(`f(${cluster3})`, "$1\u0A3F"),
    replace3("f", "\u0A3F"),
    replace3(`([\u0A02\u0A70])(${vowels}+)`, "$2$1"),
    normalize3
  ],
  fromUnicode: [
    normalize3,
    replace3(`${clusterStart2}(${cluster3})\u0A3F`, "f$1"),
    tokens3([...preferred2, ...lowerVowels2, ["\u0A3F", "f"]])
  ]
};

// mappings/bamini/glyphs.js
var consonants = [
  ["\u0B95", "f", "F", "$"],
  ["\u0B99", "q"],
  ["\u0B9A", "r", "R", "R+"],
  ["\u0B9E", "Q"],
  ["\u0B9F", "l", "L", "^"],
  ["\u0BA3", "z", "Z", "Z}"],
  ["\u0BA4", "j", "J", "J}"],
  ["\u0BA8", "e", "E", "E}"],
  ["\u0BAA", "g", "G", "G+"],
  ["\u0BAE", "k", "K", "%"],
  ["\u0BAF", "a", "A", "A+"],
  ["\u0BB0", "u", "U", "&"],
  ["\u0BB2", "y", "Y", "Y}"],
  ["\u0BB5", "t", "T", "T+"],
  ["\u0BB4", "o", "O", "*"],
  ["\u0BB3", "s", "S", "Sh"],
  ["\u0BB1", "w", "W", "W}"],
  ["\u0BA9", "d", "D", "D}"],
  ["\u0B9C", "["],
  ["\u0BB7", "\\"],
  ["\u0BB8", "]"],
  ["\u0BB9", "`"],
  ["\u0B95\u0BCD\u0BB7", "f;\\"]
];
var glyphs3 = [
  ["\u0B85", "m"],
  ["\u0B86", "M"],
  ["\u0B87", ","],
  ["\u0B88", "<"],
  ["\u0B89", "c"],
  ["\u0B8A", "C"],
  ["\u0B8E", "v"],
  ["\u0B8F", "V"],
  ["\u0B90", "I"],
  ["\u0B92", "x"],
  ["\u0B93", "X"],
  ["\u0B83", "/"],
  ["\u0BB8\u0BCD\u0BB0\u0BC0", "="],
  ["\u0BB0\u0BCD", "H", "u;", "h;"],
  ["\u0B9F\u0BBF", "b"],
  ["\u0B9F\u0BC0", "B"],
  ["\u0BBE", "h", "}"],
  ["\u0BBF", "p"],
  ["\u0BC0", "P"],
  ["\u0BC1", "{"],
  ["\u0BC2", "_"],
  ["\u0BC6", "n"],
  ["\u0BC7", "N"],
  ["\u0BC8", "i"],
  ["\u0BCD", ";"],
  [",", ">"],
  [";", "@"],
  ["\u201C", "'"],
  ["\u201D", '"'],
  ["\u2018", "~"],
  ["\u2019", "|"]
];

// mappings/bamini/index.js
var replace4 = (pattern, replacement) => ({ type: "replace", pattern, replacement });
var tokens4 = (entries) => ({ type: "tokens", entries });
var normalize4 = { type: "normalize", form: "NFC" };
var syllables = consonants.flatMap(([letter, key, shortU, longU]) => {
  const shortUKeys = shortU ? [shortU, `${key}{`] : [`${key}{`];
  const longUKeys = /* @__PURE__ */ new Set([longU ?? `${key}_`, `${key}_`]);
  if (shortU) {
    for (const tail of ["h", "}", "+"]) longUKeys.add(shortU + tail);
  }
  return [
    [letter, key],
    [`${letter}\u0BC1`, ...shortUKeys],
    [`${letter}\u0BC2`, ...longUKeys],
    [`${letter}\u0BC6`, `n${key}`],
    [`${letter}\u0BC7`, `N${key}`],
    [`${letter}\u0BC8`, `i${key}`],
    [`${letter}\u0BCA`, `n${key}h`],
    [`${letter}\u0BCB`, `N${key}h`],
    [`${letter}\u0BCC`, `n${key}s`]
  ];
});
var table = [...glyphs3, ...syllables, ["\u0B94", "xs"]];
var bases = consonants.map(([, key]) => key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
var bamini_default = {
  id: "bamini",
  name: "Bamini",
  script: "Taml",
  language: "ta",
  aliases: ["bamini regular"],
  toUnicode: [
    // A trailing s with its own dependent sign is a separate ள, as in nfs; (கெள்).
    replace4(`(?<=n(?:${bases})|x)s(?=[hpP;{_}+])`, "\u0BB3"),
    tokens4([...table.flatMap(([unicode, ...legacy]) => legacy.map((key) => [key, unicode])), ["#", "\u0B9A\u0BC2"]])
  ],
  fromUnicode: [
    normalize4,
    tokens4(table.map(([unicode, preferred4]) => [unicode, preferred4]))
  ]
};

// mappings/bijoy/glyphs.js
var glyphs4 = [
  // Independent vowels and consonants
  ["\u0986", "Av"],
  ["\u0985", "A"],
  ["\u0987", "B"],
  ["\u0988", "C"],
  ["\u0989", "D"],
  ["\u098A", "E"],
  ["\u098B", "F"],
  ["\u098F", "G"],
  ["\u0990", "H"],
  ["\u0993", "I"],
  ["\u0994", "J"],
  ["\u0995", "K"],
  ["\u0996", "L"],
  ["\u0997", "M"],
  ["\u0998", "N"],
  ["\u0999", "O"],
  ["\u099A", "P"],
  ["\u099B", "Q"],
  ["\u099C", "R"],
  ["\u099D", "S"],
  ["\u099E", "T"],
  ["\u099F", "U"],
  ["\u09A0", "V"],
  ["\u09A1", "W"],
  ["\u09A2", "X"],
  ["\u09A3", "Y"],
  ["\u09A4", "Z"],
  ["\u09A5", "_"],
  ["\u09A6", "`"],
  ["\u09A7", "a"],
  ["\u09A8", "b"],
  ["\u09AA", "c"],
  ["\u09AB", "d"],
  ["\u09AC", "e"],
  ["\u09AD", "f"],
  ["\u09AE", "g"],
  ["\u09AF", "h"],
  ["\u09B0", "i"],
  ["\u09B2", "j"],
  ["\u09B6", "k"],
  ["\u09B7", "l"],
  ["\u09B8", "m"],
  ["\u09B9", "n"],
  ["\u09DC", "o"],
  ["\u09DD", "p"],
  ["\u09DF", "q"],
  ["\u09CE", "r"],
  // Digits, dependent signs and punctuation
  ["\u09E6", "0"],
  ["\u09E7", "1"],
  ["\u09E8", "2"],
  ["\u09E9", "3"],
  ["\u09EA", "4"],
  ["\u09EB", "5"],
  ["\u09EC", "6"],
  ["\u09ED", "7"],
  ["\u09EE", "8"],
  ["\u09EF", "9"],
  ["\u0965", "\\\\"],
  ["\u0982", "s"],
  ["\u0983", "t"],
  ["\u0981", "u"],
  ["\u09BE", "v"],
  ["\u09BF", "w"],
  ["\u09C0", "x"],
  ["\u09C1", "y", "z", "\u201C", "\u2013", "\xE6"],
  ["\u09C2", "~", "\u0192", "\u201A"],
  ["\u09C3", "\u201E", "\u2026", "\u201E\u201E"],
  ["\u09C7", "\u2020", "\u2021"],
  ["\u09C8", "\u02C6", "\u2030"],
  ["\u09D7", "\u0160"],
  ["\u0964", "|"],
  ["\u09CD\u200C", "&"],
  ["\u2014", "\xD1"],
  ["\u2013", "\xD0"],
  ["\u201C", "\xD2"],
  ["\u201D", "\xD3"],
  ["\u2018", "\xD4"],
  ["\u2019", "\xD5"],
  // Conjuncts, half forms, and combined glyphs
  ["\u09B0\u09C1", "i\u201C", "i\xE6"],
  ["\u09B0\u09C2", "i\u0192"],
  ["\u0997\u09CD\u09B2", "M\xAD", "M\xF8"],
  ["\u099A\u09CD\u099B\u09CD\u09AC", "\u201DQ\xA1", "\u201DQ\xA6"],
  ["\u09AA\u09CD\u09B2", "c\xAD", "c\xF8"],
  ["\u09AC\u09CD\u09B2", "e\xAD", "e\xF8"],
  ["\u09B6\u09CD\u09B2", "k\xAD", "k\xF8"],
  ["\u09AE\u09CD\u09B2", "\xA4\xAD", "\xA4\xF8"],
  ["\u09B8\u09CD\u09B2", "\xAF\xAD", "\xAF\xF8"],
  ["\u09AD\u09CD\u09B0\u09C1", "\xE5\u201C"],
  ["\u09B8\u09CD\u09A4", "\xAF\u2014", "\xAF\xCD"],
  ["\u09A8\u09CD\u09A4", "\u0161\u2014", "\u0161\xCD"],
  ["\u09B8\u09CD\u09A4\u09CD\u09AC", "\xAF\u2014\xA1", "\xAF\xCD\xA1"],
  ["\u09A8\u09CD\u09A4\u09CD\u09AC", "\u0161\u2014\xA1", "\u0161\xCD\xA1"],
  ["\u09A4\u09CD\u09A4\u09CD\u09AC", "\xCB\xA1"],
  ["\u0999\u09CD", "\u2022"],
  ["\u09CD\u09AC", "\xA1", "\u0178", "\xA6", "^"],
  ["\u09CD\u09A4\u09C1", "\u2018"],
  ["\u09CD\u09A5", "\u2019"],
  ["\u09CD\u0995", "\u2039"],
  ["\u09CD\u0995\u09CD\u09B0", "\u0152"],
  ["\u099A\u09CD", "\u201D"],
  ["\u09CD\u09A4", "\u2014"],
  ["\u09A6\u09CD", "\u02DC", "\u2122"],
  ["\u09A8\u09CD", "\u0161", "\u203A"],
  ["\u09CD\u09A8", "\u0153"],
  ["\u09CD\u09A3", "\xE8"],
  ["\u09CD\u09AD", "\xA2"],
  ["\u09CD\u09AD\u09CD\u09B0", "\xA3"],
  ["\u09AE\u09CD", "\xA4"],
  ["\u09CD\u09AE", "\xA5", "\xA7"],
  ["\u09CD\u09AF", "\xA8"],
  ["\u09CD\u09B0", "\xAA", "\xAB", "\xD6"],
  ["\u09CD\u09B2", "\xAC", "\xAD"],
  ["\u09B7\u09CD", "\xAE"],
  ["\u09B8\u09CD", "\xAF"],
  ["\u0995\u09CD\u0995", "\xB0"],
  ["\u0995\u09CD\u099F", "\xB1"],
  ["\u0995\u09CD\u09A4", "\xB3"],
  ["\u0995\u09CD\u09AE", "\xB4"],
  ["\u0995\u09CD\u09B0", "\xB5"],
  ["\u0995\u09CD\u09B7", "\xB6", "\xFF"],
  ["\u0995\u09CD\u09B8", "\xB7"],
  ["\u0997\u09C1", "\xB8"],
  ["\u099C\u09CD\u099E", "\xC1", "\xB9"],
  ["\u0997\u09CD\u09A6", "\xBA"],
  ["\u0997\u09CD\u09A7", "\xBB"],
  ["\u0999\u09CD\u0995", "\xBC"],
  ["\u0999\u09CD\u0997", "\xBD"],
  ["\u099C\u09CD\u099C", "\xBE"],
  ["\u09CD\u09A4\u09CD\u09B0", "\xBF"],
  ["\u099C\u09CD\u099D", "\xC0"],
  ["\u099E\u09CD\u099A", "\xC2"],
  ["\u099E\u09CD\u099B", "\xC3"],
  ["\u099E\u09CD\u099C", "\xC4"],
  ["\u099E\u09CD\u099D", "\xC5"],
  ["\u099F\u09CD\u099F", "\xC6"],
  ["\u09A1\u09CD\u09A1", "\xC7"],
  ["\u09A3\u09CD\u099F", "\xC8"],
  ["\u09A3\u09CD\u09A0", "\xC9"],
  ["\u09A3\u09CD\u09A1", "\xCA"],
  ["\u09A4\u09CD\u09A4", "\xCB"],
  ["\u09A4\u09CD\u09A5", "\xCC"],
  ["\u09A4\u09CD\u09AE", "\xCD"],
  ["\u09A4\u09CD\u09B0", "\xCE"],
  ["\u09A6\u09CD\u09A6", "\xCF"],
  ["\u09A6\u09CD\u09A7", "\xD7"],
  ["\u09A6\u09CD\u09AC", "\xD8"],
  ["\u09A6\u09CD\u09AE", "\xD9"],
  ["\u09A8\u09CD\u09A0", "\xDA"],
  ["\u09A8\u09CD\u09A1", "\xDB"],
  ["\u09A8\u09CD\u09A7", "\xDC"],
  ["\u09A8\u09CD\u09B8", "\xDD"],
  ["\u09AA\u09CD\u099F", "\xDE"],
  ["\u09AA\u09CD\u09A4", "\xDF"],
  ["\u09AA\u09CD\u09AA", "\xE0"],
  ["\u09AA\u09CD\u09B8", "\xE1"],
  ["\u09AC\u09CD\u099C", "\xE2"],
  ["\u09AC\u09CD\u09A6", "\xE3"],
  ["\u09AC\u09CD\u09A7", "\xE4"],
  ["\u09AD\u09CD\u09B0", "\xE5"],
  ["\u09AE\u09CD\u09AB", "\xE7"],
  ["\u09B2\u09CD\u0995", "\xE9"],
  ["\u09B2\u09CD\u0997", "\xEA"],
  ["\u09B2\u09CD\u099F", "\xEB"],
  ["\u09B2\u09CD\u09A1", "\xEC"],
  ["\u09B2\u09CD\u09AA", "\xED"],
  ["\u09B2\u09CD\u09AB", "\xEE"],
  ["\u09B6\u09C1", "\xEF"],
  ["\u09B6\u09CD\u099A", "\xF0"],
  ["\u09B6\u09CD\u099B", "\xF1"],
  ["\u09B7\u09CD\u09A3", "\xF2"],
  ["\u09B7\u09CD\u099F", "\xF3"],
  ["\u09B7\u09CD\u09A0", "\xF4"],
  ["\u09B7\u09CD\u09AB", "\xF5"],
  ["\u09B8\u09CD\u0996", "\xF6"],
  ["\u09B8\u09CD\u099F", "\xF7"],
  ["\u09B8\u09CD\u09A8", "\xF8"],
  ["\u09B8\u09CD\u09AB", "\xF9"],
  ["\u09CD\u09AA", "\xFA"],
  ["\u09B9\u09C1", "\xFB"],
  ["\u09B9\u09C3", "\xFC"],
  ["\u09B9\u09CD\u09A8", "\xFD"],
  ["\u09B9\u09CD\u09AE", "\xFE"],
  ["\u0995\u09CD\u09B7\u09CD\u09AE", "\xB2"],
  ["\u09B9\u09CD\u09A3", "n\xE8"],
  ["\u09B0\u200D\u09CD\u09AF", "i\xA8"],
  ["\u09AA\u09CD\u09B0", "c\xD6", "c\xAA"],
  ["\u09AF\u09C1", "hz", "hy"],
  ["\u0995\u09C1", "Kz", "Ky"],
  ["\u09A4\u09C1", "Zz", "Zy"],
  ["\u099A\u09CD\u099A", "\u201DP"],
  ["\u099A\u09CD\u099B", "\u201DQ"],
  ["\u099A\u09CD\u099E", "\u201DT"],
  ["\u0999\u09CD\u0996", "\u2022L"],
  ["\u0999\u09CD\u0998", "\u2022N"],
  ["\u09A3\u09CD\u09AC", "Y^"],
  ["\u09A6\u09CD\u0997", "\u02DCM"],
  ["\u09A6\u09CD\u0998", "\u02DCN"],
  ["\u09A8\u09CD\u099F", "\u203AU", "\u0161U"],
  ["\u09A8\u09CD\u09A5", "\u0161\u2019", "\u0161_"],
  ["\u09A8\u09CD\u09A6", "\u203A`", "\u0161`"],
  ["\u09A8\u09CD\u09A6\u09CD\u09AC", "\u203A\xD8", "\u0161\xD8"],
  ["\u09A8\u09CD\u09A8", "b\u0153", "\u0161b"],
  ["\u09A8\u09CD\u09AE", "b\xA5", "\u0161g"],
  ["\u09AE\u09CD\u09AA", "\xA4\xFA", "\xA4c"],
  ["\u09AE\u09CD\u09AE", "\xA4\xA7", "\xA4g"],
  ["\u09AE\u09CD\u09AD", "\xA4\xA2", "\xA4f"],
  ["\u09AE\u09CD\u09AC", "\xA4^", "\xA4e"],
  ["\u09B8\u09CD\u09A5", "\xAF\u2019", "\xAF_"],
  ["\u09B8\u09CD\u09AC", "\xAF^", "\xAFe"],
  ["\u09B8\u09CD\u0995", "\xAF\u2039", "\xAFK"],
  ["\u09B8\u09CD\u09AA", "\xAF\xFA", "\xAFc"],
  ["\u09B8\u09CD\u09AE", "\xAF\xA7", "\xAFg"],
  ["\u09A6\u09CD\u09AD", "\u2122\xA2", "\u02DCf", "\u2122f"],
  ["\u09A7\u09CD\u09AC", "a\u0178"],
  ["\u09B9\u09CD\u09AC", "n\u0178"],
  ["\u09AE\u09CD\u09AA\u09CD\u09B0", "\xA4c\xD6", "\xA4c\xAA"]
];

// mappings/bijoy/index.js
var consonant4 = "[\u0995-\u09A8\u09AA-\u09B0\u09B2\u09B6-\u09B9\u09DC\u09DD\u09DF\u09CE](?:\\u200d(?=\u09CD\u09AF))?";
var cluster4 = `${consonant4}(?:\u09CD${consonant4})*`;
var base = `(?:${cluster4}|[\u0985\u098F]\u09CD\u09AF)`;
var postVowels = "[\u09BE\u09C0\u09C1\u09C2\u09C3\u09D7]";
var replace5 = (pattern, replacement) => ({ type: "replace", pattern, replacement });
var tokens5 = (entries) => ({ type: "tokens", entries });
var preferredGlyphs = glyphs4.filter(([unicode]) => !unicode.endsWith("\u09CD") && unicode !== "\u09CD\u200C").map(([unicode, preferred4]) => [unicode, preferred4]);
var bijoy_default = {
  id: "bijoy",
  name: "Bijoy Classic (SutonnyMJ)",
  script: "Beng",
  language: "bn",
  aliases: ["bijoy-classic", "bijoy classic", "sutonnymj", "sutonny mj"],
  toUnicode: [
    tokens5(glyphs4.flatMap(([unicode, ...legacy]) => legacy.map((code) => [code, unicode]))),
    replace5("\u09CD{2,}", "\u09CD"),
    // Adjacent half forms can both contribute the same hasanta.
    // Keep the reph distinct from an ordinary র্ until the vowel has moved.
    replace5(`(?<!\u09CD)(${cluster4})(${postVowels}?\u0981?)\xA9`, "\xA9$1$2"),
    replace5(`\u09C7(\u0981?)(\xA9?${base})(\u0981?)\u09BE`, "$2\u09CB$1$3"),
    replace5(`\u09C7(\u0981?)(\xA9?${base})(\u0981?)\u09D7`, "$2\u09CC$1$3"),
    replace5(`([\u09BF\u09C7\u09C8])(\u0981?)(\xA9?${base})`, "$3$1$2"),
    replace5(`\u0981(${postVowels})`, "$1\u0981"),
    replace5("\xA9", "\u09B0\u09CD"),
    replace5("(?<=[\u09E6-\u09EF])\u0983", ":")
  ],
  fromUnicode: [
    tokens5([
      ["\u09A1\u09BC", "\u09DC"],
      ["\u09A2\u09BC", "\u09DD"],
      ["\u09AF\u09BC", "\u09DF"],
      ["\u09C7\u09BE", "\u09CB"],
      ["\u09C7\u09D7", "\u09CC"],
      ["\u09B0\u09CD\u200D\u09AF", "\u09B0\u200D\u09CD\u09AF"],
      ["\u09B0\u200C\u09CD\u09AF", "\u09B0\u200D\u09CD\u09AF"],
      ["\u09A4\u09CD\u200D", "\u09CE"]
    ]),
    // The visual form places reph after the full cluster, before any trailing kar.
    replace5(`(?<!\u09CD)\u09B0\u09CD(${cluster4})`, "$1\xA9"),
    replace5(`(?<!\u09CD)(${base}\xA9?)([\u09BF\u09C7\u09C8])`, "$2$1"),
    replace5(`(?<!\u09CD)(${base}\xA9?)\u09CB`, "\u09C7$1\u09BE"),
    replace5(`(?<!\u09CD)(${base}\xA9?)\u09CC`, "\u09C7$1\u09D7"),
    // SutonnyMJ has different left-side glyphs at the start and inside a word.
    replace5(`(?<=[\\p{Script=Bengali}\xA9])\u09C7(?=${consonant4})`, "\u2021"),
    replace5(`(?<=[\\p{Script=Bengali}\xA9])\u09C8(?=${consonant4})`, "\u2030"),
    replace5("\u09CD\u200C", "&"),
    tokens5([...preferredGlyphs, ["\u09CD", "&"]])
  ]
};

// mappings/chanakya/visual-order.js
var consonant5 = "[\u0915-\u0939\u0958-\u095F\u0931\u0934\u0929]\u093C?";
var joiner2 = "[\\u200C\\u200D]";
var cluster5 = `${consonant5}(?:\u094D${joiner2}?${consonant5})*`;
var marks2 = "[\u093E\u093F\u0940\u0941\u0942\u0943\u0944\u0962\u0963\u0945\u0946\u0947\u0948\u0949\u094A\u094B\u094C\u0902\u0901\u0903]*";
var syllable2 = `${cluster5}(?:\u094D${joiner2}?|${marks2})`;
var boundary = "(?<![\u094D\\u200C\\u200D])";
var normalize5 = { type: "normalize", form: "NFC" };
var replace6 = (pattern, replacement) => ({ type: "replace", pattern, replacement });
function pairs2(rows) {
  return rows.flatMap(([keys, text]) => {
    const codes = keys.split(" ");
    const letters = text.split(" ");
    if (codes.length !== letters.length) throw new Error("Mismatched Chanakya glyph row");
    return codes.map((code, index) => [code, letters[index]]);
  });
}
function visualOrder({ canonical: canonical4, aliases: aliases3 = [], shortI, reph }) {
  return {
    toUnicode: [
      { type: "tokens", entries: [...canonical4, ...aliases3] },
      replace6(`${shortI}(${cluster5})`, "$1\u093F"),
      replace6(`${boundary}(${syllable2})${reph}`, "\u0930\u094D$1"),
      replace6(shortI, "\u093F"),
      normalize5
    ],
    fromUnicode: [
      normalize5,
      replace6(`${boundary}\u0930\u094D(${syllable2})`, `$1${reph}`),
      replace6(`${boundary}(${cluster5})\u093F`, `${shortI}$1`),
      { type: "tokens", entries: [
        ...canonical4.map(([legacy, unicode]) => [unicode, legacy]),
        ["\u093F", shortI]
      ] }
    ]
  };
}

// mappings/chanakya/glyphs.js
var halfForms = pairs2([
  [
    "\u20AC \x81 \u201A \u0192 \u2018 \u201C \u2019 \u201D \xDB \u2020 \u2021 \u02C6 \u2030 \u0160 \u2039 \xF3 \u0152 \x8D \u017D \x8F \x90 \xC4 \xCB \xC3 \xE0 c S \xB1 \xCA \u017E \u0178 \xFF \u02DC \u2122 r",
    "\u0915\u094D \u0916\u094D \u0917\u094D \u0918\u094D \u091A\u094D \u091A\u094D\u091A\u094D \u091C\u094D \u091C\u094D\u091C\u094D \u091D\u094D \u091E\u094D \u0923\u094D \u0924\u094D \u0925\u094D \u0927\u094D \u0928\u094D \u0928\u094D\u0928\u094D \u092A\u094D \u092B\u094D \u092C\u094D \u092D\u094D \u092E\u094D \u092F\u094D \u0932\u094D \u0935\u094D \u0936\u094D \u0937\u094D \u0938\u094D \u0939\u094D \u091C\u093C\u094D \u0924\u094D\u0924\u094D \u0936\u094D\u0930\u094D \u0915\u094D\u0937\u094D \u0924\u094D\u0930\u094D \u091C\u094D\u091E\u094D \u0939\u094D\u092E\u094D"
  ]
]);
var canonical2 = [
  ...pairs2([
    ["\xA5 \xA5\xE6 \xA7 \xA7\xFC \xA9 \xAA \xAB \xAC \xAD \xB0 \xB0\xF0 \xA5\xF4 \xA5\xF5 \xA5\xE6\xF2", "\u0905 \u0906 \u0907 \u0908 \u0909 \u090A \u090B \u0960 \u090C \u090F \u0910 \u0913 \u0914 \u0911"],
    [
      "\xB7\xA4 \xB9 \xBB \u0192\xE6 \xBE \xBF \xC0 \xC1 \xDB\xE6 \u2020\xE6 \xC5 \xC6 \xC7 \xC9 \u2021\xE6 \xCC \xCD \xCE \xCF \xD9 \xC2 \xC8\xA4 \xD5 \xD6 \xD7 \xD8 \xDAU \xDC \xDD \xDF \xE0\xE6 \xE1 \xE2 \xE3",
      "\u0915 \u0916 \u0917 \u0918 \u0919 \u091A \u091B \u091C \u091D \u091E \u091F \u0920 \u0921 \u0922 \u0923 \u0924 \u0925 \u0926 \u0927 \u0928 \u092A \u092B \u092C \u092D \u092E \u092F \u0930 \u0932 \u0933 \u0935 \u0936 \u0937 \u0938 \u0939"
    ],
    [
      "\u017E\xE6 \u0178\xE6 \xFF\xE6 \u02DC\xE6 \u2122\xE6 \xF3\xE6 r\xE6 \xFD C h R B D E F I J K L M N O P Q T V W X Y ^ _ ` a b d e f g i j k l m n p q s t u # % @ \u201E \xA6 \xA8 \xAF \xB5 \xBA \xF6",
      "\u0924\u094D\u0924 \u0936\u094D\u0930 \u0915\u094D\u0937 \u0924\u094D\u0930 \u091C\u094D\u091E \u0928\u094D\u0928 \u0939\u094D\u092E \u094D\u0930 \u0937\u094D\u091F \u0926\u094D\u0927 \u0915\u094D\u0930 \u0915\u094D\u091A \u0937\u094D\u0920 \u0936\u094D\u0935 \u0938\u094D\u0928 \u0922\u094D\u0922 \u091B\u094D\u0935 \u094D\u092F \u0930\u0941 \u0930\u0942 \u0939\u0943 \u0939\u094D\u0930 \u0915\u094D\u0915 \u0915\u094D\u0924 \u091E\u094D\u091C \u0919\u094D\u0915 \u0919\u094D\u0916 \u0919\u094D\u0917 \u0919\u094D\u0918 \u091F\u094D\u091F \u091F\u094D\u0920 \u0915\u094D\u0935 \u0921\u094D\u0921 \u0921\u094D\u0922 \u0938\u094D\u0930 \u0926\u094D\u0917 \u0926\u094D\u0918 \u0926\u094D\u0926 \u0926\u094D\u092C \u0926\u094D\u092D \u0926\u094D\u092E \u0926\u094D\u092F \u0926\u094D\u0935 \u0920\u094D\u0920 \u0936\u094D\u091A \u0939\u094D\u0928 \u0939\u094D\u092F \u0939\u094D\u0932 \u0939\u094D\u0935 \u092A\u094D\u0924 \u0924\u094D\u0928 \u091E\u094D\u091A \u0932\u094D\u0932 \u0937\u094D\u091F\u094D\u0935 \u0919\u094D\u0915\u094D\u0937 \u0916\u094D\u0928 \u0926\u094D\u092C\u094D\u0930 \u0916\u094D\u0930 \u0939\u094D\u0923"
    ],
    ["\xC2\xFD \xBB\xFD", "\u092A\u094D\u0930 \u0917\u094D\u0930"],
    ["\xE6 \xE8 \xE9 \xEA \xEB \xEC \xED \xF0 \xF1 \xF4 \xF5 \xF2 \xB4 \xA1 \xB8 \xF7 \xF9", "\u093E \u0940 \u0941 \u0942 \u0943 \u0944 \u0962 \u0947 \u0948 \u094B \u094C \u0945 \u0902 \u0901 \u093C \u094D \u093D"],
    [
      "\xD0 H \xD1 \xD2 \xD3 0 1 2 3 4 5 6 7 8 9 \xAE v w x y z { | } ~",
      "\u0964 \u0965 : \u2018 \u2019 \u0966 \u0967 \u0968 \u0969 \u096A \u096B \u096C \u096D \u096E \u096F 0 1 2 3 4 5 6 7 8 9"
    ]
  ]),
  ...halfForms
];
var knownCodes = new Set(canonical2.map(([code]) => code));
var aliases = [
  ...halfForms.map(([code, unicode]) => [code + "\xE6", unicode.slice(0, -1)]).filter(([code]) => !knownCodes.has(code)),
  ...pairs2([
    ["\xB7 \xDA \xC8 o G A \xFE \xBC \xB6 \u2026 \xB3 \xE4 \xE5 \xD4 \xA2", "\u0915 \u0930 \u092B \u0936 \u0924\u094D\u0930 \u094D\u0930 \u094D\u0930 \u0926 \u0932 \u091C\u094D \u0936\u094D \u0941 \u0942 \u0947 \u0902"],
    ["\xDAu \xC5U \xE3U \xB7\xF0\xA4 \xB7\xD4\xA4 \xE6\xF0 \xE6\xF1 \xA5\xE6\xF0 \xA5\xE6\xF1", "\u0930 \u091F \u0939 \u0915\u0947 \u0915\u0947 \u094B \u094C \u0913 \u0914"]
  ]),
  ["\uE003", "\xE7"],
  ["Z", "\xFC\u0902"],
  ["\xA4", ""],
  ["U", ""]
];

// mappings/chanakya/index.js
var chanakya_default = {
  id: "chanakya",
  name: "Chanakya",
  script: "Deva",
  language: "hi",
  aliases: ["standard chanakya"],
  ...visualOrder({ canonical: canonical2, aliases, shortI: "\xE7", reph: "\xFC" })
};

// mappings/devlys/index.js
var devlys_default = {
  id: "devlys",
  name: "DevLys 010",
  script: "Deva",
  language: "hi",
  aliases: ["devlys 010", "devlys010", "dev-lys", "dev-lys-010"],
  ...createDevanagari010Pipelines({
    decodeGlyphs: [
      ["\u2019k", "\u0936"],
      ["\u2019", "\u0936\u094D"],
      ["\u201C", "\u092D"],
      ["\u2018", "\u2018"],
      ["\u201D", "\u201D"],
      ["\u0152", "\u0966"],
      ["\xB4", "\u091E"],
      ["\xF8", "{"],
      ["\u2022", "\u2022"]
    ],
    encodeGlyphs: [
      ["\u092A\u094D\u0930", "iz"],
      ["\u0915\u0943", "d`"],
      ["\u0970", "\xF1"],
      ["\u093D", "\xB7"],
      ['"', '"'],
      ["'", "'"]
    ],
    spellingRules: [
      // Restore chandrabindu in the two whole-word spellings used in the supplied text.
      { type: "replace", pattern: "(?<![\\p{L}\\p{M}])(\u092F\u0939|\u0938\u0902\u0938\u094D\u0915\u0943\u0924\u093F\u092F)\u093E\u0902(?![\\p{L}\\p{M}])", replacement: "$1\u093E\u0901" }
    ],
    beforeEncoding: [
      // A word-final halant should display below a full letter instead of as a half form.
      { type: "replace", pattern: "([\u0915-\u0939]\u093C?)\u094D(?=$|Z|[^\\p{L}\\p{M}\\u200C\\u200D])", replacement: "$1~" }
    ]
  })
};

// mappings/kantipur/glyphs.js
var glyphs5 = [
  ["\u0905", "c"],
  ["\u0906", "cf", "cF"],
  ["\u0907", "O"],
  ["\u0908", "O{"],
  ["\u0909", "p"],
  ["\u090A", "pm"],
  ["\u090B", "C"],
  ["\u090F", "P"],
  ["\u0910", "P]"],
  ["\u0913", "cf]", "c]f", "cF]", "c]F"],
  ["\u0914", "cf}", "c}f", "cF}", "c}F"],
  ["\u0911", "cf\u2018", "c\u2018f"],
  ["\u0915", "s", "jm"],
  ["\u0916", "v"],
  ["\u0917", "u"],
  ["\u0918", "3"],
  ["\u0919", "\xAA"],
  ["\u091A", "r"],
  ["\u091B", "5"],
  ["\u091C", "h"],
  ["\u091D", "em", "\xB4"],
  ["\u091E", "`"],
  ["\u091F", "6"],
  ["\u0920", "7"],
  ["\u0921", "8"],
  ["\u0922", "9"],
  ["\u0923", "0f"],
  ["\u0924", "t"],
  ["\u0925", "y"],
  ["\u0926", "b"],
  ["\u0927", "w"],
  ["\u0928", "g"],
  ["\u092A", "k"],
  ["\u092B", "km", "\u02DA"],
  ["\u092C", "a"],
  ["\u092D", "e"],
  ["\u092E", "d"],
  ["\u092F", "o"],
  ["\u0930", "/", "\xB5", "\xAE", "\xA9", "\xC2", "\u2122"],
  ["\u0932", "n", "N\u02DC"],
  ["\u0935", "j"],
  ["\u0936", "z"],
  ["\u0937", "if", "\xC8"],
  ["\u0938", ";"],
  ["\u0939", "x"],
  ["\u0915\u094D", "S"],
  ["\u0916\u094D", "V"],
  ["\u0917\u094D", "U"],
  ["\u0918\u094D", "\xA3"],
  ["\u091A\u094D", "R"],
  ["\u091C\u094D", "H"],
  ["\u091D\u094D", "\u2030", "\xA4"],
  ["\u091E\u094D", "~"],
  ["\u0923\u094D", "0"],
  ["\u0924\u094D", "T"],
  ["\u0925\u094D", "Y"],
  ["\u0927\u094D", "W"],
  ["\u0928\u094D", "G"],
  ["\u092A\u094D", "K"],
  ["\u092B\u094D", "\xBA", "\xCE", "\xCF", "\u02C6", "\uF000"],
  ["\u092C\u094D", "A"],
  ["\u092D\u094D", "E"],
  ["\u092E\u094D", "D"],
  ["\u092F\u094D", "\xF8"],
  ["\u0932\u094D", "N"],
  ["\u0935\u094D", "J"],
  ["\u0936\u094D", "Z"],
  ["\u0937\u094D", "i"],
  ["\u0938\u094D", ":"],
  ["\u0939\u094D", "\u2248", "\u22F2"],
  ["\u0915\u094D\u0937", "If", "\xD4"],
  ["\u0915\u094D\u0937\u094D", "I"],
  ["\u091C\u094D\u091E", "1"],
  ["\u091C\u094D\u091E\u094D", "\xA1"],
  ["\u0936\u094D\u0930", ">"],
  ["\u0936\u094D\u0930\u094D", "\u02D8"],
  ["\u0924\u094D\u0930", "q"],
  ["\u0924\u094D\u0930\u094D", "\u0153"],
  ["\u0924\u094D\u0924", "Q"],
  ["\u0924\u094D\u0924\u094D", "\u0152", "TT"],
  ["\u0915\u094D\u0930", "qm", "S|m"],
  ["\u0915\u094D\u0924", "Qm"],
  ["\u0926\u094D\u0926", "2"],
  ["\u0926\u094D\u0927", "4"],
  ["\u0926\u094D\u092F", "B"],
  ["\u0926\u094D\u0935", "\xE5"],
  ["\u0926\u094D\u092E", "\xDF"],
  ["\u0926\u094D\u0930", "\u0131"],
  ["\u0926\u094D\u0918", "\xA2"],
  ["\u0919\u094D\u0915", "\xCD"],
  ["\u0919\u094D\u0916", "\u25CA"],
  ["\u0919\u094D\u0917", "\xCB", "\xA8"],
  ["\u0919\u094D\u0918", "\u2039"],
  ["\u0921\u094D\u0922", "\xB0"],
  ["\u091F\u094D\u091F", "\xA7"],
  ["\u091F\u094D\u0920", "\xDD", "\uF002"],
  ["\u0920\u094D\u0920", "\xB6"],
  ["\u0921\u094D\u0921", "\u2022"],
  ["\u0928\u094D\u0928", "\xCC"],
  ["\u0927\u094D\u0930", "\u201E"],
  ["\u0930\u0941", "?", "/m"],
  ["\u0930\u0942", "\xBF"],
  ["\u0939\u0943", "x[", "X", "\xC5"],
  ["\u094D\u0930", "|", "\xAB"],
  ["\u094D\u092F", "\xD8"],
  ["\u0930\u094D\u200D", "\xA5"],
  ["\u093C", "\xDE"],
  ["\u093E", "f", "F"],
  ["\u0940", "L"],
  ["\u0941", "'"],
  ["\u0942", '"'],
  ["\u0943", "["],
  ["\u0945", "\u2018"],
  ["\u0947", "]"],
  ["\u0948", "}"],
  ["\u094B", "f]", "]f", "F]", "]F"],
  ["\u094C", "f}", "}f", "F}", "}F"],
  ["\u0949", "f\u2018", "\u2018f"],
  ["\u0902", "+"],
  ["\u0901", "\u201C"],
  ["\u094D", "\\"],
  ["\u093D", "\u02DC", "\u203A"],
  ["\u0950", "\xE7"],
  ["\u0966", ")"],
  ["\u0967", "!"],
  ["\u0968", "@"],
  ["\u0969", "#"],
  ["\u096A", "$"],
  ["\u096B", "%"],
  ["\u096C", "^"],
  ["\u096D", "&"],
  ["\u096E", "*"],
  ["\u096F", "("],
  ["\u0964", "."],
  ["\u0965", ".."],
  ["(", "-", "\u2010"],
  [")", "_"],
  [".", "=", "\u2265"],
  ["?", "<"],
  ["/", "\xF7"],
  ["!", "\u2020", "\xDB", "\u2044", "\u03C0"],
  [":", "M"],
  ["%", "\xDC", "\u221E"],
  [";", "\xD9", "\u2264"],
  ["+", "\xB1"],
  ["=", "\xD6", "\u2260"],
  ["\u2018", "\u2026"],
  ["\u2019", "\xDA"],
  ["\u201C", "\xE6"],
  ["\u201D", "\xC6"],
  ["\u2026", "\xD2", "\xAC"],
  ["-", "\u2013"]
];

// mappings/kantipur/index.js
var consonant6 = "[\u0915-\u0939\u0958-\u095F\u0931\u0934\u0929]\u093C?";
var joiner3 = "[\\u200c\\u200d]";
var cluster6 = `${consonant6}(?:\u094D${joiner3}?${consonant6})*`;
var clusterStart3 = "(?<![\u094D\\u200c\\u200d])";
var vowel = "[\u093E\u093F\u0940\u0941\u0942\u0943\u0944\u0945\u0947\u0948\u0949\u094B\u094C]";
var marks3 = `(?:${vowel}|[\u0901\u0902\u0903])`;
var tokens6 = (entries) => ({ type: "tokens", entries });
var replace7 = (pattern, replacement) => ({ type: "replace", pattern, replacement });
var normalize6 = { type: "normalize", form: "NFC" };
var decode = new Map(glyphs5.flatMap(([unicode, ...codes]) => codes.map((code) => [code, unicode])));
var encode = new Map(glyphs5.map(([unicode, code]) => [unicode, code]));
var postBase = [...encode].filter(([unicode]) => /^[क-ह]$/u.test(unicode)).flatMap(([unicode, code]) => [
  [unicode + "\u094D\u0930", code + (/[टठडढ]/u.test(unicode) ? "\xAB" : "|")],
  [unicode + "\u094D\u092F", code + "\xD8"]
]).filter(([unicode]) => !encode.has(unicode));
for (const [unicode, ...codes] of glyphs5) {
  if (!unicode.endsWith("\u094D")) continue;
  for (const code of codes) {
    for (const stem of ["f", "F"]) {
      if (!decode.has(code + stem)) decode.set(code + stem, unicode.slice(0, -1));
    }
  }
}
var suppliedSpellings = [
  ["p\xCFf]u", "pBf]u"],
  ["z'\xD2", "z'4"],
  ["p\u2020/", "pQ/"],
  ["r\u2021fg", "r\xA7fg"]
].map(([source, spelling]) => {
  const literal = source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return replace7(`(?<![^\\s,=._-])${literal}(?![^\\s,=._-])`, spelling);
});
var kantipur_default = {
  id: "kantipur",
  name: "Kantipur",
  script: "Deva",
  language: "ne",
  aliases: ["kantipur font", "kantipur regular", "kantipur 3.5"],
  toUnicode: [
    ...suppliedSpellings,
    tokens6([...decode]),
    // The extender sometimes follows the vowel sign instead of the base.
    replace7(`\u0924\u094D\u0930((?:${marks3}|\u094D\u0930)*)m`, "\u0915\u094D\u0930$1"),
    replace7(`\u0924\u094D\u0924((?:${marks3}|\u094D\u0930)*)m`, "\u0915\u094D\u0924$1"),
    replace7(`\u0909(${marks3}*)m`, "\u090A$1"),
    replace7(`\u092D((?:${marks3}|\u094D\u0930)*)m`, "\u091D$1"),
    replace7(`\u092A((?:${marks3}|\u094D\u0930)*)m`, "\u092B$1"),
    replace7(`(${marks3}+)(\u094D[\u0930\u092F])`, "$2$1"),
    replace7(`l(${cluster6})`, "$1\u093F"),
    replace7(`${clusterStart3}(${cluster6}(?:\u094D${joiner3}?|${marks3}*))\\{`, "\u0930\u094D$1"),
    replace7("l", "\u093F"),
    replace7("\\{", "\u0930\u094D"),
    replace7(`([\u0901\u0902])(${vowel}+)`, "$2$1"),
    normalize6
  ],
  fromUnicode: [
    normalize6,
    replace7(`${clusterStart3}\u0930\u094D(${cluster6}(?:\u094D${joiner3}?|${marks3}*))`, "$1{"),
    replace7(`${clusterStart3}(${cluster6})\u093F`, "l$1"),
    replace7("\u094D(?=\\u200c)", "\\"),
    tokens6([...encode, ...postBase, ["\u093F", "l"]])
  ]
};

// mappings/preeti/glyphs.js
var glyphs6 = [
  // Independent vowels.
  ["\u0905", "c"],
  ["\u0906", "cf"],
  ["\u0907", "O"],
  ["\u0908", "O{"],
  ["\u0909", "p"],
  ["\u090A", "pm"],
  ["\u090B", "C"],
  ["\u090F", "P"],
  ["\u0910", "P]"],
  ["\u0913", "cf]", "c]f"],
  ["\u0914", "cf}", "c}f"],
  ["\u0911", "cf\u2018", "c\u2018f"],
  // Consonants and half forms.
  ["\u0915", "s", "Sf"],
  ["\u0916", "v", "Vf"],
  ["\u0917", "u", "Uf"],
  ["\u0918", "3", "\xA3f"],
  ["\u0919", "\xAA"],
  ["\u091A", "r", "Rf"],
  ["\u091B", "5"],
  ["\u091C", "h", "Hf"],
  ["\u091D", "em", "\xB4", "\u2030f", "\xA4f"],
  ["\u091E", "`", "~f"],
  ["\u091F", "6"],
  ["\u0920", "7"],
  ["\u0921", "8"],
  ["\u0922", "9"],
  ["\u0923", "0f"],
  ["\u0924", "t", "Tf"],
  ["\u0925", "y", "Yf"],
  ["\u0926", "b"],
  ["\u0927", "w", "Wf"],
  ["\u0928", "g", "Gf"],
  ["\u092A", "k", "Kf"],
  ["\u092B", "km", "\u02C6f"],
  ["\u092C", "a", "Af"],
  ["\u092D", "e", "Ef"],
  ["\u092E", "d", "Df"],
  ["\u092F", "o"],
  ["\u0930", "/", "\xA9"],
  ["\u0932", "n", "Nf"],
  ["\u0935", "j", "Jf"],
  ["\u0936", "z", "Zf"],
  ["\u0937", "if"],
  ["\u0938", ";", ":f"],
  ["\u0939", "x", "Xf"],
  ["\u0915\u094D", "S"],
  ["\u0916\u094D", "V"],
  ["\u0917\u094D", "U"],
  ["\u0918\u094D", "\xA3"],
  ["\u091A\u094D", "R"],
  ["\u091C\u094D", "H"],
  ["\u091D\u094D", "\u2030", "\xA4"],
  ["\u091E\u094D", "~"],
  ["\u0923\u094D", "0"],
  ["\u0924\u094D", "T"],
  ["\u0925\u094D", "Y"],
  ["\u0927\u094D", "W"],
  ["\u0928\u094D", "G"],
  ["\u092A\u094D", "K"],
  ["\u092B\u094D", "\u02C6"],
  ["\u092C\u094D", "A"],
  ["\u092D\u094D", "E"],
  ["\u092E\u094D", "D"],
  ["\u0932\u094D", "N"],
  ["\u0935\u094D", "J"],
  ["\u0936\u094D", "Z"],
  ["\u0937\u094D", "i"],
  ["\u0938\u094D", ":"],
  ["\u0939\u094D", "X"],
  // Conjuncts, post-base forms, and eyelash ra.
  ["\u0915\u094D\u0937", "If"],
  ["\u0915\u094D\u0937\u094D", "I"],
  ["\u091C\u094D\u091E", "1", "\xA1f"],
  ["\u091C\u094D\u091E\u094D", "\xA1"],
  ["\u0936\u094D\u0930", ">"],
  ["\u0924\u094D\u0930", "q"],
  ["\u0924\u094D\u0924", "Q", "\u0152f"],
  ["\u0924\u094D\u0924\u094D", "TT", "\u0152"],
  ["\u0915\u094D\u0930", "qm"],
  ["\u0915\u094D\u0924", "Qm"],
  ["\u0926\u094D\u0926", "2"],
  ["\u0926\u094D\u0927", "4"],
  ["\u0926\u094D\u092F", "B"],
  ["\u0926\u094D\u0935", "\xE5"],
  ["\u0926\u094D\u092E", "\xDF"],
  ["\u0926\u094D\u0930", "\u203A"],
  ["\u0926\u094D\u0918", "\xA2"],
  ["\u0919\u094D\u0915", "\xCD"],
  ["\u0919\u094D\u0916", "\xCE"],
  ["\u0919\u094D\u0917", "\xCB"],
  ["\u0919\u094D\u0918", "\u2039"],
  ["\u0919\u094D\u0922", "\xB0"],
  ["\u091F\u094D\u091F", "\xA7"],
  ["\u091F\u094D\u0920", "\xDD"],
  ["\u0920\u094D\u0920", "\xB6"],
  ["\u0921\u094D\u0921", "\u2022"],
  ["\u0928\u094D\u0928", "\xCC"],
  ["\u0927\u094D\u0930", "\u201E"],
  ["\u092B\u094D\u0930", "k|m", "km|"],
  ["\u0930\u0941", "?"],
  ["\u0930\u0942", "\xBF"],
  ["\u0939\u0943", "\xC5"],
  ["\u094D\u0930", "|", "\xAB"],
  ["\u094D\u092F", "\xD8"],
  ["\u0930\u094D\u200D", "\xA5"],
  // Vowel signs, modifiers, and punctuation. Short i and reph are moved in the pipeline.
  ["\u093E", "f"],
  ["\u0940", "L"],
  ["\u0941", "'"],
  ["\u0942", '"'],
  ["\u0943", "["],
  ["\u0945", "\u2018"],
  ["\u0947", "]"],
  ["\u0948", "}"],
  ["\u094B", "f]", "]f"],
  ["\u094C", "f}", "}f"],
  ["\u0949", "f\u2018", "\u2018f"],
  ["\u0902", "+"],
  ["\u0901", "F"],
  ["\u0903", "M"],
  ["\u094D", "\\"],
  ["\u093D", "\u02DC"],
  ["\u0950", "\xE7"],
  ["\u0966", ")"],
  ["\u0967", "!"],
  ["\u0968", "@"],
  ["\u0969", "#"],
  ["\u096A", "$"],
  ["\u096B", "%"],
  ["\u096C", "^"],
  ["\u096D", "&"],
  ["\u096E", "*"],
  ["\u096F", "("],
  ["\u0964", "."],
  ["\u0965", ".."],
  ["(", "-"],
  [")", "_"],
  [".", "="],
  ["?", "<"],
  ["/", "\xF7"],
  ["!", "\xDB"],
  ["%", "\xDC"],
  [";", "\xD9"],
  ["+", "\xB1"],
  ["=", "\xD6"],
  ["\u2018", "\u2026"],
  ["\u2019", "\xDA"],
  ["\u201C", "\xE6"],
  ["\u201D", "\xC6"],
  ["\u2026", "\xD2"],
  ["-", "\u2013"]
];

// mappings/preeti/index.js
var consonant7 = "[\u0915-\u0939]\u093C?";
var cluster7 = `${consonant7}(?:\u094D[\\u200c\\u200d]?${consonant7})*`;
var clusterStart4 = "(?<!\u094D)(?<!\u094D[\\u200c\\u200d])";
var vowelSigns2 = "\u093E\u093F\u0940\u0941\u0942\u0943\u0945\u0949\u0947\u0948\u094B\u094C";
var marks4 = `[${vowelSigns2}\u0901\u0902\u0903]`;
var wordStart2 = "(?<![\\p{L}\\p{M}])";
var wordEnd2 = "(?![\\p{L}\\p{M}])";
var tokens7 = (entries) => ({ type: "tokens", entries });
var replace8 = (pattern, replacement) => ({ type: "replace", pattern, replacement });
var preferred3 = new Map(glyphs6.map(([unicode, code]) => [unicode, code]));
var rakar = [...preferred3].filter(([unicode]) => /^[क-ह]$/u.test(unicode) && !preferred3.has(unicode + "\u094D\u0930")).map(([unicode, code]) => [unicode + "\u094D\u0930", code + (/[टठडढ]/u.test(unicode) ? "\xAB" : "|")]);
var preeti_default = {
  id: "preeti",
  name: "Preeti",
  script: "Deva",
  language: "ne",
  aliases: ["preeti font"],
  toUnicode: [
    tokens7(glyphs6.flatMap(([unicode, ...codes]) => codes.map((code) => [code, unicode]))),
    // The extender can be typed after a vowel sign or rakar.
    replace8(`\u0924\u094D\u0930((?:${marks4}|\u094D\u0930)*)m`, "\u0915\u094D\u0930$1"),
    replace8(`\u0924\u094D\u0924((?:${marks4}|\u094D\u0930)*)m`, "\u0915\u094D\u0924$1"),
    replace8(`\u0909(${marks4}*)m`, "\u090A$1"),
    replace8(`\u092D((?:${marks4}|\u094D\u0930)*)m`, "\u091D$1"),
    replace8(`\u092A((?:${marks4}|\u094D\u0930)*)m`, "\u092B$1"),
    replace8(`(${marks4}+)(\u094D[\u0930\u092F])`, "$2$1"),
    // Reph follows the syllable, while the short-i key precedes it.
    replace8(`${clusterStart4}(${cluster7}\u094D?${marks4}*)\\{`, "\u0930\u094D$1"),
    replace8(`l(${cluster7})`, "$1\u093F"),
    replace8("l", "\u093F"),
    replace8("\\{", "\u0930\u094D"),
    replace8(`([\u0901\u0902])([${vowelSigns2}]+)`, "$2$1"),
    // Normalize the Nepali spellings found in the supplied document samples.
    replace8(`${wordStart2}\u091C\u093E\u0924\u0940(?=, \u092D\u093E\u0937\u093E${wordEnd2})`, "\u091C\u093E\u0924\u093F"),
    replace8(`\u0939\u0930\u0941\u0915\u094B${wordEnd2}`, "\u0939\u0930\u0942\u0915\u094B"),
    replace8(`${wordStart2}\u092E\u093E\u0907\u0924\u0943 \u092D\u093E\u0937\u093E${wordEnd2}`, "\u092E\u093E\u0924\u0943\u092D\u093E\u0937\u093E"),
    replace8(`${wordStart2}\u0917\u0930\u094C\u0935(?= \u0917\u0930\u094D\u0926\u091B)`, "\u0917\u0930\u094D\u0935"),
    replace8(`(?<=[\u0905-\u0939${vowelSigns2}\u0901\u0902\u0903\u094D]) +(?=\u0964)`, "")
  ],
  fromUnicode: [
    { type: "normalize", form: "NFC" },
    replace8(`${clusterStart4}\u0930\u094D(${cluster7}\u094D?)([${vowelSigns2}]?)`, "$1$2{"),
    replace8(`${clusterStart4}(${cluster7})\u093F`, "l$1"),
    // Show an explicit halant at the end of a cluster or before a ZWNJ.
    replace8("\u094D(?![\u0915-\u0939\\u200d])", "\\"),
    tokens7([...preferred3, ...rakar, ["\u093F", "l"]])
  ]
};

// mappings/walkman-chanakya-905/glyphs.js
var canonical3 = pairs2([
  ["v vk b bZ b\xB1 m mQ \xBD , ,s vks vkS v\u201A", "\u0905 \u0906 \u0907 \u0908 \u0908\u0902 \u0909 \u090A \u090B \u090F \u0910 \u0913 \u0914 \u0911"],
  [
    `d [k x ?k \xB3 p N t > \xA5 V B M < .k r Fk n / u i iQ Q c Hk e ; j y G o 'k "k l g`,
    "\u0915 \u0916 \u0917 \u0918 \u0919 \u091A \u091B \u091C \u091D \u091E \u091F \u0920 \u0921 \u0922 \u0923 \u0924 \u0925 \u0926 \u0927 \u0928 \u092A \u092B \u092B\u093C \u092C \u092D \u092E \u092F \u0930 \u0932 \u0933 \u0935 \u0936 \u0937 \u0938 \u0939"
  ],
  [
    `D [ X ? P T \xF7 . R F \xE8 U I \xB6 C H E \xB8 Y O ' " L \xBA { \xAB \xD9 \u2122`,
    "\u0915\u094D \u0916\u094D \u0917\u094D \u0918\u094D \u091A\u094D \u091C\u094D \u091D\u094D \u0923\u094D \u0924\u094D \u0925\u094D \u0927\u094D \u0928\u094D \u092A\u094D \u092B\u094D \u092C\u094D \u092D\u094D \u092E\u094D \u092F\u094D \u0932\u094D \u0935\u094D \u0936\u094D \u0937\u094D \u0938\u094D \u0939\u094D \u0915\u094D\u0937\u094D \u0924\u094D\u0930\u094D \u0924\u094D\u0924\u094D \u0928\u094D\u0928\u094D"
  ],
  [
    "=k \xBC \xDF \xE4 \xE9 {k K J \xD8 \xD9k | } \xED \xE6 \xE0 \xE1 \xE2 \xE3 \xEA \xEB \xEC \xEF N\xEE V\xEE B\xEE M\xEE <\xEE V\xAA M\xAA <\xAA N\xAA \xDD \u2013 \u2014 # :",
    "\u0924\u094D\u0930 \u0926\u094D\u0927 \u0939\u094D\u0930 \u0915\u094D\u0924 \u0928\u094D\u0928 \u0915\u094D\u0937 \u091C\u094D\u091E \u0936\u094D\u0930 \u0915\u094D\u0930 \u0924\u094D\u0924 \u0926\u094D\u092F \u0926\u094D\u0935 \u0926\u094D\u0926 \u0926\u094D\u0930 \u0939\u094D\u0928 \u0939\u094D\u092F \u0939\u0943 \u0939\u094D\u092E \u091F\u094D\u091F \u091F\u094D\u0920 \u0921\u094D\u0921 \u0921\u094D\u0922 \u091B\u094D\u092F \u091F\u094D\u092F \u0920\u094D\u092F \u0921\u094D\u092F \u0922\u094D\u092F \u091F\u094D\u0930 \u0921\u094D\u0930 \u0922\u094D\u0930 \u091B\u094D\u0930 \u092B\u094D\u0930 \u0926\u0943 \u0915\u0943 \u0930\u0941 \u0930\u0942"
  ],
  ["k h \xC8 q w ` s S ks kS \u201A W a \xA1 % ~ z + \xEE", "\u093E \u0940 \u0940\u0902 \u0941 \u0942 \u0943 \u0947 \u0948 \u094B \u094C \u0949 \u0945 \u0902 \u0901 \u0903 \u094D \u094D\u0930 \u093C \u094D\u092F"],
  ["\xE5 \u0192 \u201E \u2026 \u2020 \u2021 \u02C6 \u2030 \u0160 \u2039 A AA \\ ] - & \xBF \xC0 \xBE ^ * \xDE \u0152 @ \xB7", "\u0966 \u0967 \u0968 \u0969 \u096A \u096B \u096C \u096D \u096E \u096F \u0964 \u0965 ? , . - { } = \u2018 \u2019 \u201C \u0970 / \u093D"]
]);
var aliases2 = [
  ["\xBAz", "\u0939\u094D\u0930"],
  ["\xB1", "Z\u0902"]
];

// mappings/walkman-chanakya-905/index.js
var walkman_chanakya_905_default = {
  id: "walkman-chanakya-905",
  name: "Walkman Chanakya 905",
  script: "Deva",
  language: "hi",
  aliases: ["walkman chanakya 905", "walkman-chanakya905", "walkman chanakya905", "walkman905"],
  ...visualOrder({ canonical: canonical3, aliases: aliases2, shortI: "f", reph: "Z" })
};

// package-entry.js
registerFont(krutidev_default);
registerFont(anmollipi_default);
registerFont(asees_default);
registerFont(bamini_default);
registerFont(bijoy_default);
registerFont(chanakya_default);
registerFont(devlys_default);
registerFont(kantipur_default);
registerFont(preeti_default);
registerFont(walkman_chanakya_905_default);
export {
  convert,
  listFonts,
  registerFont
};
