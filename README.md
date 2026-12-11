# Gamemaster

A chess trainer that teaches one idea at a time and then drills it: tactics motifs and puzzles, endgames, opening
lessons and practice against the computer, timed Rush runs, and game review with the Stockfish engine. It runs in your
web browser on your own Windows computer, and your progress stays in that browser.

It also has an AI coach you can ask about any position, which needs Claude to run: see
[The coach (needs Claude)](#the-coach-needs-claude) below.

## Setup (Windows 10 or 11)

You need about 200 MB of disk space and an internet connection. Nothing else has to be installed first: the setup
offers to install Node.js if it's missing.

**1. Get the code.** Either
- with Git: `git clone https://github.com/cknight0518-oss/Gamemaster.git`, or
- without Git: on the GitHub page, click **Code → Download ZIP**, then right-click the ZIP and choose **Extract All**.

Put the folder wherever you like (your Documents, say), but not inside a OneDrive folder: OneDrive syncing can lock
the files the setup installs.

The repository is private, so you need a GitHub account that has been invited to it. Accept the invitation (it comes
by email, or is shown at https://github.com/notifications) before you clone or download.

**2. Run the setup.** Open the folder and double-click **`Setup.cmd`**. It takes 1-3 minutes and shows each step:

| Step | What it does |
|---|---|
| 1 | Checks for Node.js 18 or newer, and offers to install it (with winget) if it's missing |
| 2 | Installs the packages (`npm ci`, exact versions from `package-lock.json`) into `node_modules\` |
| 3 | Builds the app into `dist\` (`dist\gamemaster.html` plus the Stockfish engine files) |
| 4 | Puts a **Gamemaster** shortcut on your Desktop and in the Start menu |

If Windows warns about an unrecognised app when you double-click `Setup.cmd`, choose **More info → Run anyway**.

**3. Play.** Double-click the **Gamemaster** shortcut (or `Start-Gamemaster.cmd` in the folder). A small black window
opens and Gamemaster opens in your browser at http://127.0.0.1:8770/. Keep the black window open while you play;
closing it stops Gamemaster.

Your progress is saved in the browser for that address. Use the same browser each time, and don't clear its site
data for `127.0.0.1`, or your progress starts over.

Gamemaster needs an internet connection while it runs: the board and chess libraries and the fonts load from the web.

### Updating
Get the new code (`git pull`, or download the ZIP again and replace the old folder), then double-click
**`Setup.cmd`** again. Your progress is in the browser, so updating doesn't touch it.

### Setup options
```powershell
powershell -ExecutionPolicy Bypass -File setup.ps1 -Yes          # no questions (installs Node.js if missing)
powershell -ExecutionPolicy Bypass -File setup.ps1 -NoShortcut   # no Desktop / Start menu shortcut
```
To use another port, set `GM_APP_PORT` before starting (progress is kept per address, so it starts fresh there).

### If something goes wrong
- **"Node.js was installed but this window cannot see it yet":** close the window and double-click `Setup.cmd` again.
- **"Gamemaster isn't built yet":** run `Setup.cmd` first.
- **"Something is already using port 8770":** Gamemaster is probably already running; the browser tab still opens.
  If another program uses that port, set `GM_APP_PORT` to a free one.
- **The page says "Gamemaster did not start":** reload it. If it keeps happening, check the internet connection.

### The coach (needs Claude)
Gamemaster has an **Ask the coach** chat, and it's one of the most useful parts of the app. It's on every motif
lesson and on the **Review a game** screen. Ask it why a move was a mistake, what the idea behind a position is, or
what to look for next time, by typing or, where your device allows it, by voice; it can read its answers aloud. The
coach checks its chess facts with the board and the Stockfish engine rather than answering from memory.

The coach is powered by Claude, Anthropic's AI, and only works when Gamemaster is opened inside Claude (the Claude
app or claude.ai), where it was first built as a Claude artifact. Run from this folder, the panel is still there but
says **"Coach unavailable here"**; everything else works the same.

To use the coach:
- **Open the Claude version.** Ask the owner of this repository to share the Gamemaster artifact with you, and open
  it while signed in to Claude. Progress there is kept in your Claude account, separately from the copy on your
  computer.
- **Or connect another AI yourself.** The coach talks to the AI in one place, `src/ui/coach.js` (the `sample`
  capability it asks for). A developer, or an AI coding assistant, could change that file to call another model or
  service instead, with your own account and key for it. That's not built in, and the app won't ask for a key.

Progress in the copy on your computer isn't synced to an account either; it stays in the browser.

---

# For developers

Read [CLAUDE.md](CLAUDE.md) first: it explains the layout, the rules for the chess content, the look and feel, and
how the app is published. [SPEC.md](SPEC.md) is the product plan; [BRIEF.md](BRIEF.md) the original build contracts.

## Layout
| Path | What |
|---|---|
| `src/core/` | Game-agnostic shell: storage, scheduler, sessions (no DOM) |
| `src/chess/` | The chess module: board, drills, engine (Stockfish), openings, review, play the computer |
| `src/ui/` | Screens, styles and app wiring; `src/main.js` is the entry |
| `content/` | Chess content (puzzles, lessons, endgames, openings, repertoire) as JSON |
| `checker/` | A small Python chess checker used to validate content |
| `tools/` | Content builders and checks, the gap report, and `serve.mjs` (the local server) |
| `tests/` | Unit tests (`node:test`) and browser smoke tests (Playwright, Python) |
| `build.mjs` | Bundles everything into one page: `dist/gamemaster.html` and `dist/engine/stockfish.{js,wasm}` |

## Commands
```powershell
npm ci                     # install packages
npm run build              # build dist\
npm test                   # unit tests
npm run check              # validate every bundled chess position and line (about 11 minutes; needs Python)
node tools\serve.mjs       # serve dist\ at http://127.0.0.1:8770/ (add --open to open the browser)
```
The browser smoke tests use Playwright from a Python virtual environment in `.venv` (not committed):
```powershell
python -m venv .venv
.venv\Scripts\python -m pip install playwright
.venv\Scripts\python -m playwright install chromium
$env:PYTHONIOENCODING = 'utf-8'
.venv\Scripts\python tests\ui\smoke.py
```

## Credits and licences
- [Stockfish](https://stockfishchess.org/) (GPLv3), [chess.js](https://github.com/jhlywa/chess.js) and
  [cm-chessboard](https://github.com/shaack/cm-chessboard).
- Puzzles from the [Lichess puzzle database](https://database.lichess.org/#puzzles) (CC0).
- Opening text from [Wikibooks: Chess Opening Theory](https://en.wikibooks.org/wiki/Chess_Opening_Theory)
  (CC BY-SA), credited in the app where it's used.
