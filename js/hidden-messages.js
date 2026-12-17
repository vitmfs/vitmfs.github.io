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
 * It also has two extra ways of hiding a message: Unicode lookalikes, and invisible zero-width characters inside a
 * cover sentence (the zero-width one is pasteable console code). All boxes share the one "original message" input.
 * It also has a "Retro phone" card (ASCII phone with the T9 code under it, copyable as a PNG image).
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

    // Unicode lookalikes (homoglyphs): Latin letter -> visually identical Cyrillic letter (written as \u escapes)
    const HOMOGLYPHS = {
        a: "\u0430", c: "\u0441", e: "\u0435", i: "\u0456", j: "\u0458", o: "\u043E", p: "\u0440", s: "\u0455", x: "\u0445", y: "\u0443",
        A: "\u0410", B: "\u0412", C: "\u0421", E: "\u0415", H: "\u041D", I: "\u0406", J: "\u0408", K: "\u041A", M: "\u041C",
        O: "\u041E", P: "\u0420", S: "\u0405", T: "\u0422", X: "\u0425", Y: "\u0423"
    };

    // Zero-width characters: the innocent sentence shown, and the invisible characters used to hide the message in it
    const ZW_COVER = "Nothing to see here, just a friendly hello.";
    const ZW_ZERO = "\u200B";   // zero-width space      = bit 0
    const ZW_ONE = "\u200C";    // zero-width non-joiner = bit 1
    const ZW_SEP = "\u200D";    // zero-width joiner     = end of one character's bits
    const ZW_BITS = 16;         // bits per character (UTF-16 code unit)

    // Retro phone card: the ASCII phone from the user's standalone encryptor (initializeCellPhoneStr), fed by the
    // shared input and encoded with the T9 multi-tap code. {SCREEN} marks where the screen line goes.
    const PHONE = {
        LABEL: "Retro phone",
        SCREEN_LINE: "|   \u{1F582} TO YOU    |",
        ICON: "\u{1F582}",                       // drawn in a box exactly two characters wide (.hm-phone-icon), so the right border lines up
        DRAWING: [
            " ________________",
            "|                |",
            "|                |",
            "|                |",
            "|                |",
            "|                |",
            "{SCREEN}",
            "|                |",
            "|                |",
            "|                |",
            "|                |",
            "|                |",
            " ________________ ",
            "|1    |2abc|3def |",
            "|4ghi |5jkl|6mno |",
            "|7pqrs|8tuv|9wxyz|",
            "|*    |0   |#    |",
            " ________________"
        ].join("\n"),
        HTML2CANVAS_SRC: "assets/vendor/html2canvas.min.js",   // loaded on the first Copy click
        FILE_NAME: "to_you.png",                     // name used when the image has to be downloaded instead
        IMAGE_BACKGROUND: "#e8d5c7",                 // LCD tint behind the captured image (never transparent)
        IMAGE_SCALE: 2                               // sharper PNG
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

    // First line of the character codes output: a JS comment, so the whole thing can be pasted into the console as is
    const CHAR_CODES_HINT = "/* Press F12, open the browser console, and paste this message. */";

    // "Hi" -> "/* Press F12, ... message. */\nString.fromCharCode(72,105);"   (the demo's char-code box was never filled; this is what it was meant for)
    function charCodes(text) {
        if (!text) return "";
        return CHAR_CODES_HINT + "\n" + "String.fromCharCode(" + text.split("").map((c) => c.charCodeAt(0)).join(",") + ");";
    }

    /* ---------- Two extra ways to hide a message ---------- */

    // Turns an accented letter into its plain form only when that keeps it one character ("á" -> "a", but "ß" stays)
    const plainLetter = (ch) => { const s = stripAccents(ch); return s.length === 1 ? s : ch; };

    // 1) Unicode lookalikes: Latin letters become identical-looking Cyrillic letters; everything else stays as typed.
    //    Accents are dropped first when the plain letter has a lookalike ("á" -> Cyrillic "а").
    function homoglyphs(text) {
        return Array.from(text).map((ch) => HOMOGLYPHS[ch] || HOMOGLYPHS[plainLetter(ch)] || ch).join("");
    }

    // 2) Zero-width characters: the message (accents dropped) is written in invisible bits and slipped in after the
    //    first word of the cover sentence. The output is the hint comment plus one expression that, pasted into the
    //    console, picks the invisible characters out of the cover text and rebuilds the message.
    function zeroWidthHidden(text) {
        if (!text) return "";
        const hidden = Array.from(stripAccents(text)).map((ch) =>
            ch.charCodeAt(0).toString(2).padStart(ZW_BITS, "0").split("").map((bit) => (bit === "0" ? ZW_ZERO : ZW_ONE)).join("")
        ).join(ZW_SEP);
        const cut = ZW_COVER.indexOf(" ") < 0 ? ZW_COVER.length : ZW_COVER.indexOf(" ");
        const cover = ZW_COVER.slice(0, cut) + hidden + ZW_COVER.slice(cut);
        const literal = JSON.stringify(cover);   // the zero-width characters stay raw inside the string literal
        const decode = literal + ".replace(/[^\\u200B-\\u200D]/g, \"\").split(\"\\u200D\")" +
            ".map((b) => String.fromCharCode(parseInt(b.replace(/\\u200B/g, \"0\").replace(/\\u200C/g, \"1\"), 2))).join(\"\")";
        return CHAR_CODES_HINT + "\n" + decode;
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
        { id: "charcodes",      label: "Character codes",                  fn: (t) => charCodes(t) },
        { id: "nato",           label: "NATO alphabet",                    fn: (t) => natoAlphabet(t), tall: true },
        { id: "nato-upper",     label: "NATO alphabet (UPPERCASE)",        fn: (t) => natoAlphabet(t).toUpperCase(), tall: true },
        { id: "double",         label: "Every character twice",            fn: (t) => repeatEachChar(t, 2) },
        { id: "homoglyphs",     label: "Unicode lookalikes",               fn: (t) => homoglyphs(t) },
        { id: "zero-width",     label: "Zero-width characters",            fn: (t) => zeroWidthHidden(t), tall: true },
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

    /* ---------- Retro phone card ---------- */

    // Builds the card: same head (label + Copy button) as the other boxes, then the phone drawing and the encoded words
    function buildPhoneCard() {
        const card = document.createElement("div");
        card.className = "hm-box hm-phone-card";
        card.id = "hm-phone-card";

        const head = document.createElement("div");
        head.className = "hm-box-head";
        const label = document.createElement("span");
        label.className = "hm-label";
        label.textContent = PHONE.LABEL;
        const copy = document.createElement("button");
        copy.type = "button";
        copy.className = "hm-copy";
        copy.id = "hm-phone-copy";
        copy.textContent = "Copy";
        copy.setAttribute("aria-label", "Copy the retro phone as an image");
        head.appendChild(label);
        head.appendChild(copy);

        // the block that gets captured: <pre><code> drawing, then <pre id="hm-phone-encrypted">
        const block = document.createElement("div");
        block.className = "hm-phone";
        block.id = "hm-phone-block";
        const pre = document.createElement("pre");
        const code = document.createElement("code");
        // the emoji is wider than one monospace character but narrower than two, so it gets its own 2ch-wide box
        const [drawingTop, drawingBottom] = PHONE.DRAWING.split("{SCREEN}");
        const [screenLeft, screenRight] = PHONE.SCREEN_LINE.split(PHONE.ICON);
        const icon = document.createElement("span");
        icon.className = "hm-phone-icon";
        icon.textContent = PHONE.ICON;
        code.append(drawingTop + screenLeft, icon, screenRight + drawingBottom);
        pre.appendChild(code);
        const encrypted = document.createElement("pre");
        encrypted.id = "hm-phone-encrypted";
        block.appendChild(pre);
        block.appendChild(encrypted);

        card.appendChild(head);
        card.appendChild(block);

        // last in the grid, so its tall drawing does not break up the rows of the other boxes

        grid.appendChild(card);

        copy.addEventListener("click", () => copyPhoneImage(block, copy));
        return encrypted;
    }

    // Loads html2canvas once, on demand
    let html2canvasPromise = null;
    function loadHtml2Canvas() {
        if (window.html2canvas) return Promise.resolve(window.html2canvas);
        if (!html2canvasPromise) {
            html2canvasPromise = new Promise((resolve, reject) => {
                const script = document.createElement("script");
                script.src = PHONE.HTML2CANVAS_SRC;
                script.onload = () => window.html2canvas ? resolve(window.html2canvas) : reject(new Error("html2canvas did not load"));
                script.onerror = () => { html2canvasPromise = null; reject(new Error("html2canvas failed to load")); };
                document.head.appendChild(script);
            });
        }
        return html2canvasPromise;
    }

    // Draws the phone block onto a canvas and returns it as a PNG blob
    async function phonePngBlob(block) {
        const h2c = await loadHtml2Canvas();
        const canvas = await h2c(block, { backgroundColor: PHONE.IMAGE_BACKGROUND, scale: PHONE.IMAGE_SCALE, logging: false });
        return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("no PNG")), "image/png"));
    }

    // Saves the PNG as a file (fallback when copying an image to the clipboard is not possible)
    function downloadBlob(blob, name) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
    }

    let flashTimer = null;
    function flashButton(button, text) {
        clearTimeout(flashTimer);   // an earlier click's timer must not reset this message
        button.textContent = text;
        flashTimer = setTimeout(() => { button.textContent = "Copy"; }, CONFIG.COPIED_MS * 2);
    }

    // Copy: puts the PNG on the clipboard; if that is unavailable or refused, downloads it as to_you.png.
    // The blob is passed as a Promise so Safari keeps the click's permission while the image is rendered.
    function copyPhoneImage(block, button) {
        const blobPromise = phonePngBlob(block);
        blobPromise.catch(() => {});   // handled below; avoids an unhandled rejection
        const canWriteImage = navigator.clipboard && typeof navigator.clipboard.write === "function" && typeof window.ClipboardItem === "function";
        const fallback = () => blobPromise.then((blob) => { downloadBlob(blob, PHONE.FILE_NAME); flashButton(button, "Saved"); })
            .catch(() => flashButton(button, "Failed"));
        if (!canWriteImage) { fallback(); return; }
        let item;
        try {
            item = new ClipboardItem({ "image/png": blobPromise });
        } catch (e) {
            // older browsers only accept a Blob, not a Promise
            blobPromise.then((blob) => navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]))
                .then(() => flashButton(button, "Copied"), fallback);
            return;
        }
        navigator.clipboard.write([item]).then(() => flashButton(button, "Copied"), fallback);
    }

    const phoneEncrypted = buildPhoneCard();

    // One encoded word per line under the phone
    function updatePhone(text) {
        const encoded = phoneKeypadCode(text);
        phoneEncrypted.textContent = encoded ? encoded.split(T9_WORD_SEPARATOR).join("\n") : "";
    }

    // Recomputes every output from the current text
    function update() {
        const text = input.value;
        OUTPUTS.forEach((out) => { out.element.value = out.fn(text); });
        updatePhone(text);
    }

    input.maxLength = CONFIG.MAX_LENGTH;
    input.value = CONFIG.DEFAULT_TEXT;
    input.addEventListener("input", update);
    input.addEventListener("keyup", update);   // as in the demo; harmless duplicate of "input" (re-rolls the random boxes)

    const reroll = document.getElementById("hm-reroll");
    if (reroll) reroll.addEventListener("click", update);

    update();
})();
