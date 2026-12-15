/*
 * Hidden Messages section of index.html  (#hidden-messages)
 *
 * Type a message and it is shown ~20 ways: reversed, scrambled, leetspeak, NATO alphabet, alternating casing,
 * a vowel-to-word cipher, an old Nokia phone-keypad (T9 multi-tap) code, ... Ported from the "hidden messages"
 * block of assets/demo.html (the unused reversed-word list and the ASCII phone were left out). The demo only
 * updated on keyup and never filled its "char codes" box; here every output updates on each input event.
 *
 * Layout of this file (edit the numbered parts):
 *   1. CONFIG      - default text and every lookup table (keypad, cipher words, leet, NATO, ...)
 *   2. TRANSFORMS  - pure functions: text in, text out
 *   3. OUTPUTS     - ONE LINE PER BOX: id, label, transform. To add an output, add a line here.
 *   4. DOM         - builds the boxes and listens to typing
 * Colours and sizes live in css/hidden-messages.css. Self-contained IIFE: no globals, no clash with the other scripts.
 */
(function () {
    "use strict";

    /* ============================ 1. CONFIG ============================ */

    const CONFIG = {
        DEFAULT_TEXT: "Hello World",   // pre-filled in the input box
        MAX_LENGTH: 1000,              // longest message accepted
        PUNCTUATION: ".!?,",           // one of these at the end of a word stays at the end when reversing / scrambling
        MAX_SHUFFLE_TRIES: 25,         // attempts to scramble a word into something different from the original
        COPIED_MS: 1200                // how long the "Copied" label stays on a copy button
    };

    // Vowels, accented ones included
    const VOWEL_CHAR_REGEX = /[aeiouáàâãäéèêëíìîïóòôõöúùûü]/gi;

    // Vowel-to-word cipher: each vowel becomes a word, upper/lower case is kept
    const VOWEL_WORDS = { a: "aix", e: "ender", i: "inix", o: "over", u: "ufux" };

    // Leetspeak: digit -> letters it replaces (case-insensitive)
    const LEET_MAP = { "4": "a", "3": "e", "1": "i", "0": "o", "5": "s", "7": "t" };

    // Old phone keypad (T9 multi-tap): key -> its letters. A letter is its key pressed once per position on that key
    const KEYPAD = { "2": "abc", "3": "def", "4": "ghi", "5": "jkl", "6": "mno", "7": "pqrs", "8": "tuv", "9": "wxyz" };
    const T9_LETTER_SEPARATOR = "-";   // between the letters of a word
    const T9_WORD_SEPARATOR = " ";     // between words

    // NATO phonetic alphabet
    const NATO = {
        a: "Alpha", b: "Bravo", c: "Charlie", d: "Delta", e: "Echo", f: "Foxtrot", g: "Golf", h: "Hotel", i: "India",
        j: "Juliet", k: "Kilo", l: "Lima", m: "Mike", n: "November", o: "Oscar", p: "Papa", q: "Quebec", r: "Romeo",
        s: "Sierra", t: "Tango", u: "Uniform", v: "Victor", w: "Whiskey", x: "X-Ray", y: "Yankee", z: "Zulu"
    };

    /* ============================ 2. TRANSFORMS ============================ */

    // Splits text into words and the whitespace between them, so line breaks and spacing survive
    const splitKeepSpaces = (text) => text.split(/(\s+)/);
    const isSpace = (token) => token === "" || /^\s+$/.test(token);

    // Removes accents (á -> a, ç -> c)
    const stripAccents = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

    // Keeps only plain a-z letters and single spaces (anything else becomes a space)
    const lettersAndSpacesOnly = (text) => stripAccents(text).replace(/[^A-Za-z]+/g, " ").trim();

    // Separates ONE trailing punctuation mark: "Hello," -> { core: "Hello", tail: "," }
    function splitTrailingPunctuation(word) {
        const last = word.slice(-1);
        return word && CONFIG.PUNCTUATION.includes(last) ? { core: word.slice(0, -1), tail: last } : { core: word, tail: "" };
    }

    // Applies fn(word) to every word, leaving the whitespace alone
    const mapWords = (text, fn) => splitKeepSpaces(text).map((t) => (isSpace(t) ? t : fn(t))).join("");

    const reverseChars = (text) => Array.from(text).reverse().join("");

    // "Hello World" -> "dlroW olleH"
    const reverseText = (text) => reverseChars(text);

    // "Hello, World!" -> "olleH, dlroW!"   (each word reversed, trailing punctuation stays put)
    const reverseEachWord = (text) => mapWords(text, (word) => {
        const { core, tail } = splitTrailingPunctuation(word);
        return reverseChars(core) + tail;
    });

    // Fisher-Yates shuffle of an array (returns a new one)
    function shuffled(array) {
        const copy = array.slice();
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    }

    // Scrambles the letters inside one word; for 2+ letters (that are not all the same) the result always differs
    function scrambleWord(word) {
        const { core, tail } = splitTrailingPunctuation(word);
        const chars = Array.from(core);
        if (chars.length < 2 || chars.every((c) => c === chars[0])) return word;
        let result = core;
        for (let tries = 0; tries < CONFIG.MAX_SHUFFLE_TRIES && result === core; tries++) result = shuffled(chars).join("");
        if (result === core) result = reverseChars(core);   // astronomically unlikely, but never return the original
        return result + tail;
    }
    const scrambleWords = (text) => mapWords(text, scrambleWord);

    // Every vowel becomes "*"
    const vowelsToAsterisks = (text) => text.replace(VOWEL_CHAR_REGEX, "*");

    // Leetspeak: a->4 e->3 i->1 o->0 s->5 t->7. Accents ignored; "keepCase" leaves the other letters as typed
    function leetspeak(text, keepCase) {
        const letterToDigit = {};
        Object.keys(LEET_MAP).forEach((digit) => { letterToDigit[LEET_MAP[digit]] = digit; });
        const out = Array.from(text).map((ch) => letterToDigit[stripAccents(ch).toLowerCase()] || ch).join("");
        return keepCase ? out : out.toUpperCase();
    }

    // NATO alphabet: one code word per line, a blank line between words
    function natoAlphabet(text) {
        return lettersAndSpacesOnly(text).split(" ").filter(Boolean)
            .map((word) => word.toLowerCase().split("").map((letter) => NATO[letter]).join("\n"))
            .join("\n\n");
    }

    // Alternates lower/upper case on every character (spaces count too, as in the original)
    function alternateCasing(text, startWithLowerCase) {
        let lower = startWithLowerCase;
        return Array.from(text).map((c) => {
            const out = lower ? c.toLowerCase() : c.toUpperCase();
            lower = !lower;
            return out;
        }).join("");
    }

    // Random lower/upper case for every character
    const randomCasing = (text) => Array.from(text).map((c) => (Math.random() < 0.5 ? c.toLowerCase() : c.toUpperCase())).join("");

    // "ab" x2 -> "aabb". Runs of 2+ whitespace characters collapse to one, so doubled spaces do not pile up
    const repeatEachChar = (text, times) => Array.from(text).map((c) => c.repeat(times)).join("").replace(/\s\s+/g, " ");

    // Vowel-to-word cipher (a->aix e->ender i->inix o->over u->ufux), with the key printed above the result
    function vowelWordCipher(text) {
        const key = Object.keys(VOWEL_WORDS)
            .map((v) => v.toUpperCase() + " --> " + VOWEL_WORDS[v].toUpperCase() + " \t" + v + " --> " + VOWEL_WORDS[v])
            .join("\n") + "\n\n";
        const body = Array.from(text).map((ch) => {
            const base = stripAccents(ch).toLowerCase();
            if (!VOWEL_WORDS[base] || !/[a-z]/i.test(stripAccents(ch))) return ch;
            const isUpper = ch !== ch.toLowerCase();
            return isUpper ? VOWEL_WORDS[base].toUpperCase() : VOWEL_WORDS[base];
        }).join("");
        return body ? key + body : "";
    }

    // Phone keypad multi-tap code: "hi" -> "44-444" (on key 4: g = 4, h = 44, i = 444)
    // Letters only (accents removed, everything else is a word break). Letters are joined by "-", words by a space.
    function phoneKeypadCode(text) {
        const letterToCode = {};
        Object.keys(KEYPAD).forEach((key) => {
            KEYPAD[key].split("").forEach((letter, index) => { letterToCode[letter] = key.repeat(index + 1); });
        });
        return lettersAndSpacesOnly(text).toLowerCase().split(" ").filter(Boolean)
            .map((word) => word.split("").map((letter) => letterToCode[letter]).join(T9_LETTER_SEPARATOR))
            .join(T9_WORD_SEPARATOR);
    }

    // "Hi" -> "String.fromCharCode(72,105);"   (the demo's char-code box was never filled; this is what it was meant for)
    function charCodes(text) {
        if (!text) return "";
        return "String.fromCharCode(" + text.split("").map((c) => c.charCodeAt(0)).join(",") + ");";
    }

    /* ============================ 3. OUTPUTS ============================ */
    // id (unique, used for the element id) | label shown above the box | transform | tall box? (for multi-line results)
    const OUTPUTS = [
        { id: "reverse",        label: "Reversed text",                    fn: (t) => reverseText(t) },
        { id: "reverse-words",  label: "Each word reversed",               fn: (t) => reverseEachWord(t) },
        { id: "scramble",       label: "Letters scrambled in each word",   fn: (t) => scrambleWords(t) },
        { id: "vowels",         label: "Vowels to asterisks",              fn: (t) => vowelsToAsterisks(t) },
        { id: "leet",           label: "Leetspeak",                        fn: (t) => leetspeak(t, true) },
        { id: "leet-upper",     label: "Leetspeak (UPPERCASE)",            fn: (t) => leetspeak(t, false) },
        { id: "vowel-words",    label: "Vowels to words (key on top)",     fn: (t) => vowelWordCipher(t), tall: true },
        { id: "phone",          label: "Old phone keypad (T9 multi-tap)",  fn: (t) => phoneKeypadCode(t) },
        { id: "charcodes",      label: "Character codes",                  fn: (t) => charCodes(t) },
        { id: "nato",           label: "NATO alphabet",                    fn: (t) => natoAlphabet(t), tall: true },
        { id: "nato-upper",     label: "NATO alphabet (UPPERCASE)",        fn: (t) => natoAlphabet(t).toUpperCase(), tall: true },
        { id: "double",         label: "Every character twice",            fn: (t) => repeatEachChar(t, 2) },
        { id: "triple",         label: "Every character three times",      fn: (t) => repeatEachChar(t, 3) },
        { id: "alt-lower",      label: "aLtErNaTiNg (lower first)",        fn: (t) => alternateCasing(t, true) },
        { id: "alt-upper",      label: "AlTeRnAtInG (upper first)",        fn: (t) => alternateCasing(t, false) },
        { id: "random-case",    label: "rAnDoM cAsInG",                    fn: (t) => randomCasing(t) },
        { id: "alt-lower-x2",   label: "Alternating (lower first) x2",     fn: (t) => repeatEachChar(alternateCasing(t, true), 2) },
        { id: "alt-upper-x2",   label: "Alternating (upper first) x2",     fn: (t) => repeatEachChar(alternateCasing(t, false), 2) },
        { id: "random-case-x2", label: "Random casing x2",                 fn: (t) => repeatEachChar(randomCasing(t), 2) },
        { id: "alt-lower-x3",   label: "Alternating (lower first) x3",     fn: (t) => repeatEachChar(alternateCasing(t, true), 3) },
        { id: "alt-upper-x3",   label: "Alternating (upper first) x3",     fn: (t) => repeatEachChar(alternateCasing(t, false), 3) },
        { id: "random-case-x3", label: "Random casing x3",                 fn: (t) => repeatEachChar(randomCasing(t), 3) }
    ];

    /* ============================ 4. DOM ============================ */

    const root = document.getElementById("hidden-messages");
    const input = document.getElementById("hm-input");
    const grid = document.getElementById("hm-grid");
    if (!root || !input || !grid) return;   // section not on this page

    // Builds one labelled read-only box (with a copy button) per entry of OUTPUTS
    OUTPUTS.forEach((out) => {
        const box = document.createElement("div");
        box.className = "hm-box";

        const head = document.createElement("div");
        head.className = "hm-box-head";

        const label = document.createElement("label");
        label.className = "hm-label";
        label.htmlFor = "hm-out-" + out.id;
        label.textContent = out.label;

        const copy = document.createElement("button");
        copy.type = "button";
        copy.className = "hm-copy";
        copy.textContent = "Copy";
        copy.setAttribute("aria-label", "Copy: " + out.label);

        const area = document.createElement("textarea");
        area.id = "hm-out-" + out.id;
        area.className = "hm-output" + (out.tall ? " hm-output-tall" : "");
        area.readOnly = true;
        area.rows = out.tall ? 7 : 3;
        area.spellcheck = false;

        copy.addEventListener("click", () => {
            area.select();
            let done = false;
            try { done = document.execCommand("copy"); } catch (e) { /* fall through */ }
            if (!done && navigator.clipboard) navigator.clipboard.writeText(area.value).catch(() => {});
            copy.textContent = "Copied";
            setTimeout(() => { copy.textContent = "Copy"; }, CONFIG.COPIED_MS);
        });

        head.appendChild(label);
        head.appendChild(copy);
        box.appendChild(head);
        box.appendChild(area);
        grid.appendChild(box);
        out.element = area;
    });

    // Recomputes every output from the current text
    function update() {
        const text = input.value;
        OUTPUTS.forEach((out) => { out.element.value = out.fn(text); });
    }

    input.maxLength = CONFIG.MAX_LENGTH;
    input.value = CONFIG.DEFAULT_TEXT;
    input.addEventListener("input", update);
    input.addEventListener("keyup", update);   // as in the demo; harmless duplicate of "input" (re-rolls the random boxes)

    const reroll = document.getElementById("hm-reroll");
    if (reroll) reroll.addEventListener("click", update);

    update();
})();
