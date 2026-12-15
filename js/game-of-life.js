/*
 * Game of Life section of index.html  (#game-of-life)
 *
 * Conway's Game of Life on a retro "Nokia screen" LCD, with "God's hand": move the pointer (or drag a finger
 * sideways) over the screen and the cells under it come alive. Adapted from assets/grid.html, behaviour kept:
 *   - the grid is filled at random (4 in 9 cells alive) when the page loads,
 *   - one generation per second, standard rules (survive on 2 or 3 neighbours, birth on exactly 3),
 *   - cells on the outer edge of the grid do not follow the rules: each generation they come alive at random (1 in 9),
 *   - cells touched by the pointer come alive immediately.
 * Differences: it draws on one <canvas> (sharp on high-DPI screens) instead of thousands of <div>s, fits any width,
 * only runs while the section is on screen and the tab is visible, and the colours come from css/game-of-life.css.
 *
 * Self-contained: no globals, no libraries, no clash with mock-interview.js or certificates-page.js.
 */
(function () {
    "use strict";

    /* ============================ 1. Settings ============================ */

    // Grid geometry (CSS pixels)
    const CELL_SIZE = 20;            // side of one cell
    const CELL_SIZE_SMALL = 14;      // used on narrow screens so the grid is still detailed
    const SMALL_SCREEN_WIDTH = 576;  // container width at or under which CELL_SIZE_SMALL is used
    const CELL_GAP = 2;              // space between cells (the original used 1px margin on every side)
    const SCREEN_HEIGHT_RATIO = 0.62;// screen height as a share of the window height ...
    const SCREEN_HEIGHT_MIN = 240;   // ... but never less than this
    const SCREEN_HEIGHT_MAX = 560;   // ... and never more than this

    // Simulation
    const TICK_MS = 1000;            // one generation per second, like the original
    const SEED_CHANCE = 4 / 9;       // chance that a cell starts alive
    const EDGE_BIRTH_CHANCE = 1 / 9; // chance that an edge cell is alive after each generation

    // Colours: the CSS custom properties win (see css/game-of-life.css); these are only the fallbacks.
    const COLOR_FALLBACKS = {
        background: "#e8d5c7",   // screen background
        off: "#dfc6b4",          // dead cell
        on: "#3a1c10",           // live cell
        hand: "#bd5d38"          // cell just drawn by God's hand
    };

    // Cell states
    const DEAD = 0;
    const ALIVE = 1;

    /* ============================ 2. Start-up ============================ */

    function init() {
        const root = document.getElementById("game-of-life");
        const canvas = document.getElementById("gol-canvas");
        if (!root || !canvas || !canvas.getContext) return;

        const screen = canvas.parentElement;
        const device = document.getElementById("gol-device");
        const genOut = document.getElementById("gol-generation");
        const aliveOut = document.getElementById("gol-alive");
        const ctx = canvas.getContext("2d");

        const state = {
            cols: 0, rows: 0,           // grid size in cells
            cell: CELL_SIZE,            // current cell side (CSS px)
            cells: new Uint8Array(0),   // current generation, row after row
            hand: new Uint8Array(0),    // 1 = drawn by God's hand since the last generation
            generation: 0,
            dpr: 1,
            offsetX: 0,                 // left margin that centres the grid inside the canvas (CSS px)
            lastPointerCell: -1,        // last cell touched by the pointer, to fill gaps on fast moves
            timer: null,                // setInterval id while running
            wantRun: false,             // asked to start (sidebar link, URL hash, scrolled into view)
            inView: false               // the section is on screen
        };
        let colors = readColors();

        /* ============================ 3. Colours ============================ */

        function readColors() {
            const style = getComputedStyle(device || root);
            const pick = function (name, fallback) { return style.getPropertyValue(name).trim() || fallback; };
            return {
                background: pick("--gol-lcd-background", COLOR_FALLBACKS.background),
                off: pick("--gol-lcd-off", COLOR_FALLBACKS.off),
                on: pick("--gol-lcd-on", COLOR_FALLBACKS.on),
                hand: pick("--gol-hand", COLOR_FALLBACKS.hand)
            };
        }

        /* ============================ 4. Grid ============================ */

        function randomCell(chance) { return Math.random() < chance ? ALIVE : DEAD; }

        // Fit the grid to the screen. Cells that survive a resize keep their state; new cells are seeded at random.
        function resizeGrid() {
            const width = Math.floor(screen.clientWidth);
            if (width < 40) return;                                 // section hidden or not laid out yet
            const cell = width <= SMALL_SCREEN_WIDTH ? CELL_SIZE_SMALL : CELL_SIZE;
            const pitch = cell + CELL_GAP;
            const targetHeight = Math.min(SCREEN_HEIGHT_MAX, Math.max(SCREEN_HEIGHT_MIN, window.innerHeight * SCREEN_HEIGHT_RATIO));
            const cols = Math.max(3, Math.floor((width - CELL_GAP) / pitch));
            const rows = Math.max(3, Math.floor((targetHeight - CELL_GAP) / pitch));
            const dpr = window.devicePixelRatio || 1;

            if (cols !== state.cols || rows !== state.rows) {
                const cells = new Uint8Array(cols * rows);
                for (let r = 0; r < rows; r++) {
                    for (let c = 0; c < cols; c++) {
                        const kept = r < state.rows && c < state.cols;
                        cells[r * cols + c] = kept ? state.cells[r * state.cols + c] : randomCell(SEED_CHANCE);
                    }
                }
                state.cells = cells;
                state.hand = new Uint8Array(cols * rows);
                state.cols = cols;
                state.rows = rows;
                state.lastPointerCell = -1;
            }

            state.cell = cell;
            state.dpr = dpr;
            state.offsetX = Math.floor((width - (cols * pitch - CELL_GAP)) / 2);

            const cssHeight = rows * pitch + CELL_GAP;
            canvas.style.height = cssHeight + "px";
            canvas.width = Math.round(width * dpr);
            canvas.height = Math.round(cssHeight * dpr);
            draw();
            report();
        }

        /* ============================ 5. Rules ============================ */

        function countAlive() {
            let total = 0;
            for (let i = 0; i < state.cells.length; i++) total += state.cells[i];
            return total;
        }

        // Live neighbours of an interior cell (edge cells never call this).
        function countNeighbours(cells, cols, row, col) {
            const i = row * cols + col;
            return cells[i - cols - 1] + cells[i - cols] + cells[i - cols + 1] +
                   cells[i - 1] + cells[i + 1] +
                   cells[i + cols - 1] + cells[i + cols] + cells[i + cols + 1];
        }

        function nextGeneration() {
            const cols = state.cols, rows = state.rows;
            const current = state.cells;
            const next = new Uint8Array(current.length);
            for (let row = 0; row < rows; row++) {
                for (let col = 0; col < cols; col++) {
                    const i = row * cols + col;
                    const onEdge = row === 0 || col === 0 || row === rows - 1 || col === cols - 1;
                    if (onEdge) {
                        next[i] = randomCell(EDGE_BIRTH_CHANCE);
                        continue;
                    }
                    const neighbours = countNeighbours(current, cols, row, col);
                    const survives = current[i] === ALIVE && (neighbours === 2 || neighbours === 3);
                    const isBorn = current[i] === DEAD && neighbours === 3;
                    next[i] = survives || isBorn ? ALIVE : DEAD;
                }
            }
            state.cells = next;
            state.hand.fill(0);
            state.generation++;
            draw();
            report();
        }

        /* ============================ 6. Drawing ============================ */

        function draw() {
            if (!state.cols) return;
            const dpr = state.dpr;
            const pitch = state.cell + CELL_GAP;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.fillStyle = colors.background;
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            for (let row = 0; row < state.rows; row++) {
                for (let col = 0; col < state.cols; col++) {
                    const i = row * state.cols + col;
                    ctx.fillStyle = state.cells[i] === ALIVE ? (state.hand[i] ? colors.hand : colors.on) : colors.off;
                    // snap to whole device pixels so the squares stay crisp at any zoom / devicePixelRatio
                    const left = Math.round((state.offsetX + col * pitch) * dpr);
                    const top = Math.round((CELL_GAP + row * pitch) * dpr);
                    const right = Math.round((state.offsetX + col * pitch + state.cell) * dpr);
                    const bottom = Math.round((CELL_GAP + row * pitch + state.cell) * dpr);
                    ctx.fillRect(left, top, right - left, bottom - top);
                }
            }
        }

        // Update the readout and the data-* attributes (handy for tests and debugging).
        function report() {
            const alive = countAlive();
            genOut.textContent = String(state.generation);
            aliveOut.textContent = String(alive);
            canvas.dataset.generation = String(state.generation);
            canvas.dataset.alive = String(alive);
            canvas.dataset.cols = String(state.cols);
            canvas.dataset.rows = String(state.rows);
            canvas.dataset.running = state.timer ? "true" : "false";
        }

        /* ============================ 7. God's hand (pointer) ============================ */

        // Cell index under a pointer event, or -1 when it is in a gap or outside the grid.
        function cellAt(event) {
            const box = canvas.getBoundingClientRect();
            const pitch = state.cell + CELL_GAP;
            const x = event.clientX - box.left - state.offsetX;
            const y = event.clientY - box.top - CELL_GAP;
            const col = Math.floor(x / pitch);
            const row = Math.floor(y / pitch);
            if (x < 0 || y < 0 || col >= state.cols || row >= state.rows) return -1;
            return row * state.cols + col;
        }

        function giveLife(index) {
            if (state.cells[index] === ALIVE && state.hand[index]) return;
            state.cells[index] = ALIVE;
            state.hand[index] = 1;
        }

        // Bring the touched cell to life, plus every cell between it and the previous one (a fast hand skips cells).
        function touch(index) {
            if (index < 0) return;
            const from = state.lastPointerCell;
            if (from < 0) {
                giveLife(index);
            } else {
                let c0 = from % state.cols, r0 = Math.floor(from / state.cols);
                const c1 = index % state.cols, r1 = Math.floor(index / state.cols);
                const dc = Math.abs(c1 - c0), dr = -Math.abs(r1 - r0);
                const sc = c0 < c1 ? 1 : -1, sr = r0 < r1 ? 1 : -1;
                let err = dc + dr;
                for (;;) {                                  // Bresenham line between the two cells
                    giveLife(r0 * state.cols + c0);
                    if (c0 === c1 && r0 === r1) break;
                    const e2 = 2 * err;
                    if (e2 >= dr) { err += dr; c0 += sc; }
                    if (e2 <= dc) { err += dc; r0 += sr; }
                }
            }
            state.lastPointerCell = index;
            draw();
            report();
        }

        function onPointerDownOrMove(event) { touch(cellAt(event)); }
        function onPointerEnd() { state.lastPointerCell = -1; }

        canvas.addEventListener("pointerdown", onPointerDownOrMove);
        canvas.addEventListener("pointermove", onPointerDownOrMove);
        canvas.addEventListener("pointerleave", onPointerEnd);
        canvas.addEventListener("pointerup", onPointerEnd);
        canvas.addEventListener("pointercancel", onPointerEnd);

        /* ============================ 8. Run / pause ============================ */

        // Run only while it was asked for, the section is on screen and the tab is visible.
        function sync() {
            const shouldRun = state.wantRun && state.inView && !document.hidden;
            if (shouldRun && !state.timer) {
                state.timer = window.setInterval(nextGeneration, TICK_MS);
            } else if (!shouldRun && state.timer) {
                window.clearInterval(state.timer);
                state.timer = null;
            }
            report();
        }

        function requestStart() { state.wantRun = true; sync(); }

        document.addEventListener("visibilitychange", sync);
        Array.prototype.forEach.call(document.querySelectorAll('a[href="#game-of-life"]'), function (link) {
            link.addEventListener("click", requestStart);
        });
        window.addEventListener("hashchange", function () { if (location.hash === "#game-of-life") requestStart(); });
        if (location.hash === "#game-of-life") state.wantRun = true;

        if ("IntersectionObserver" in window) {
            new IntersectionObserver(function (entries) {
                entries.forEach(function (entry) {
                    state.inView = entry.isIntersecting;
                    if (entry.isIntersecting) state.wantRun = true;   // scrolling here is enough to start
                });
                sync();
            }, { threshold: 0.15 }).observe(screen);
        } else {
            state.inView = true;      // very old browsers: just play
            state.wantRun = true;
        }

        /* ============================ 9. Layout changes ============================ */

        function refit() { colors = readColors(); resizeGrid(); }
        if ("ResizeObserver" in window) new ResizeObserver(refit).observe(screen);
        window.addEventListener("resize", refit);   // also catches zoom / devicePixelRatio changes

        // first paint: a random grid is already on the screen before the section is scrolled to
        resizeGrid();
        sync();
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();
