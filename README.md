# 🐝 Spelling Bee Buzzer! (K–5 Local Wi-Fi Edition)

A zero-dependency, offline-ready local Wi-Fi multiplayer picture-spelling buzzer game for Grades K–5.

## Features

- **Zero-Install Local Wi-Fi Multiplayer**: Runs completely offline on your home network with real-time Server-Sent Events (SSE) sync and atomic first-buzz lockout.
- **188 Illustrated K–5 Words**: Curated vocabulary across Grades **K**, **1**, **2**, **3**, **4**, **5**, and **K–5 Mix** in `data/words.json`, paired with large illustrations and 18 themed scenery backdrops.
- **Anti-Autocorrect On-Screen Keyboard**: Players buzz in on their phone or tablet and spell using a built-in QWERTY touch keyboard (with zero OS autocorrect/spellcheck spoilers), or type with a physical keyboard (`Space` to buzz, `A–Z`, `Backspace`, `Enter`).
- **Steal Mechanic & Scoring**:
  - **Correct spelling**: `+1` point and streak bonus
  - **Wrong spelling**: `-1` point, player is locked out for that word, and **🔥 BUZZ TO STEAL!** opens for remaining players
- **Configurable Rules & Scaffolding**: Choose **First to 5, 10, 15, or Endless**, toggle **Letter Blanks (`_ _ _`)** and **Word Clues**, and use the built-in **🔊 Say Word** Web Speech API pronunciation button.
- **Synthesized Audio & Offline QR**: 8 silly Web Audio buzzers, victory/wrong SFX, and built-in SVG QR code joining.

## Views

- **TV Board (`/board` or `/`)**: Lobby with QR join code, Grade Level & Win Goal selectors, Letter Blanks / Clue toggles, shared illustrated word stage, live letter tiles updating as players type, and leaderboard.
- **Player Phone (`/play`)**: Profile setup (name, 8 emoji avatars, 8 silly buzzer sounds), illustrated picture card with `🔊 Say Word`, giant **🐝 BUZZ IN!** button, and anti-autocorrect QWERTY keyboard.
- **Host Remote (`/host`)**: Privately displays the target spelling word, clue, and live player typing, with **🔊 Pronounce**, **👀 Reveal on TV**, manual **Mark Right / Wrong** overrides, and score controls.

## Getting Started

No `npm install`, `pip install`, or build step is required. Requires **Node.js** or **Python 3**.

### Option 1: Launcher Script (macOS / Linux)

```bash
./start.sh
```

*(Uses Node.js if installed, or falls back to Python 3 automatically.)*

### Option 2: Run Directly with Node.js or Python (Windows / macOS / Linux)

```bash
node server.js
```

or

```bash
python3 server.py
```

*(On Windows, use `python server.py` if `python3` is not aliased.)*

Then open [http://localhost:3003](http://localhost:3003) on your TV or computer, scan the QR code from player phones/tablets, and optionally open `/host` on a parent or teacher device.

To run on a different port:

```bash
PORT=4003 node server.js
```

## Project Structure

```text
spelling-game/
├── README.md
├── package.json              # Zero-dependency Node metadata (`npm start`)
├── start.sh                  # Cross-runtime launcher (Node.js -> Python 3)
├── server.js                 # Zero-dependency Node.js HTTP/SSE server
├── server.py                 # Zero-dependency Python 3 HTTP/SSE server
├── data/
│   └── words.json            # 188 illustrated K–5 words with themes & clues
└── public/
    ├── index.html            # SPA shell, navigation menu, QR modal
    ├── css/styles.css        # Spelling-bee theme, scenery backdrops & touch keyboard
    └── js/
        ├── app.js            # TV Board, Player Keyboard & Host Remote views
        ├── qrcode.js         # Self-contained offline SVG QR code generator
        └── soundEngine.js    # Synthesized Web Audio buzzers & game SFX
```
