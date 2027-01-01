# Teacher Ai (`ai-laoshi`)

**Understood the lecture, still got the problem wrong?**

Distill a course into a tutor. Lecture notes on the left, guided practice in the middle, optional AI Q&A on the right.

![Teacher Ai 15-second demo: it asks how you reasoned before showing the answer](docs/assets/demo-15s.gif)

<p align="center">
  <a href="https://ynugyz.github.io/ai-laoshi/">
    <img src="https://img.shields.io/badge/Try%20It%20Now-Open%20in%20Browser-2B62D0?style=for-the-badge" alt="Try It Now - Open in Browser" height="44" />
  </a>
</p>

> Live demo: [https://ynugyz.github.io/ai-laoshi/](https://ynugyz.github.io/ai-laoshi/) | [中文 README](./README.md)

## What It Does

1. **Practice closed-book first.** Pick a section and solve the anchor problem without peeking at the notes. Cloze items accept equivalent phrasings, and numeric items accept fractions, decimals, and percentages.
2. **Get asked how you thought when you miss.** Instead of dumping the solution, the tutor matches known misconceptions from the course pack and asks what reasoning led to your answer.
3. **Prove mastery on a fresh variant.** Reading the explanation is not enough. You unlock completion only after solving a new variant on your own.

This repository open-sources the classroom: the web app and the course-pack validation and build toolchain. Carefully curated course packs can live separately under closed licenses while sharing the same open `ai-laoshi-pack` v2 data format.

## Honest Boundaries

- **Each course covers one chapter only.** The repo ships 12 courses, one chapter each (Probability has two): Calculus, Linear Algebra, Probability Theory (two chapters), Data Structures, Computer Networks, Operating Systems, Microeconomics, Accounting, Corporate Finance, Machine Learning, Discrete Mathematics, and College Physics. 71 sections and 426 items in total.
- **The syllabi are self-compiled and not yet checked against Chinese universities.** Chapter lists follow common subject matter. They have not been reconciled with public Chinese university syllabi or official exam syllabi, so coverage may not match what your school tests.
- **The misconceptions are not backed by real student data yet.** All 142 misconceptions across the 13 packs were written from teaching experience and are marked `pending`. They need real learner feedback to be revised or dropped.
- **No API key is required for the core loop.** Reading notes, solving problems, grading, misconception feedback, follow-up prompts, and variant checks all run locally in the browser. Bringing an API key is optional and only unlocks free-form AI Q&A on the right (currently DeepSeek and OpenAI, full-response rather than token streaming; without a key, the right pane searches the local lecture text).
- **No backend, no telemetry.** This is a static web app with no accounts and no server-side data collection. Any API key and study progress stay in your own browser storage (note: `localStorage` is not an encrypted vault, so avoid saving keys on shared machines; clearing site data removes local progress). You can clear your key or export local mistake statistics anytime in Settings -> Privacy.
- **Misconceptions are not yet backed by real student data.** All 10 misconceptions in the demo pack were authored from teaching experience (`evidence: "pending"`) and still need validation against real learner attempts.

## Turn Your School's Course into a Pack (With Your Name on It)

A course pack is a single JSON file. Once it passes the validator, it loads straight into Teacher Ai with full credit in `meta.authors` and `meta.contributors`.

Want to author an open course pack for a class you know well, or help improve the app and validator? Start here:

- [Contributing Guide (`CONTRIBUTING.md`)](./CONTRIBUTING.md)
- [Good First Issues (`GOOD_FIRST_ISSUES.md`)](./GOOD_FIRST_ISSUES.md)

## Run Locally

Requires Node.js (Node 24 / npm 11 recommended). Browser end-to-end tests require Chrome or Chromium installed locally.

```sh
git clone https://github.com/ynugyz/ai-laoshi.git
cd ai-laoshi
npm ci --ignore-scripts --no-audit --no-fund

# Validate packs/ and start the local dev server (bound to 127.0.0.1)
npm run dev
```

Build the static bundle and serve `dist/` locally (do not open `dist/index.html` directly over `file://`):

```sh
npm run build
python3 -m http.server 8090 --bind 127.0.0.1 --directory dist
# or use Vite preview
npm run preview
```

Validation and test commands:

```sh
# Validate pack schema, license gates, and numeric expressions without writing files
npm run validate-pack

# TypeScript typecheck
npm run typecheck

# Public unit test suite (pack conversion, cloze equivalence, privacy, reflection)
npm test

# Light/dark theme color contrast check
npm run check:contrast

# Browser end-to-end regression (root path, subpath, cloze equivalence)
npm run test:browser

# Full verification pipeline (build + unit tests + browser + reflection)
npm run verify
```

## Directory Structure

```text
.
├── packs/                 # Source ai-laoshi-pack v2 JSON files
│   └── prob-ch01-events-probability.ptpack.json
├── public/packs/          # Generated static packs (.ai-laoshi.json) and index.json
├── scripts/
│   ├── build-ptpacks.mjs  # Validates packs/ and compiles public/packs/
│   └── ptpack2.mjs        # Single-file v2 converter and round-trip checker
├── src/
│   ├── App.tsx            # Main application shell and 3-pane layout
│   ├── components/        # Reader, guided practice, catalog filters, Q&A, and notes
│   ├── lib/               # Pack validator/converter (ptpack.ts), grading (numeric.ts/cloze.ts), follow-up & privacy (reflect.ts/modelLocal.ts)
│   ├── state/             # Application state (XunyeContext.tsx)
│   └── styles/            # Stylesheets and responsive rules (including xunye-style.css)
├── tests/
│   ├── public/            # Public unit and browser tests (npm test / npm run test:browser)
│   └── check-contrast.mjs # Theme contrast check
├── index.html
├── package.json
└── vite.config.ts
```

## License

- **Course packs:** All 13 course packs under `packs/` are licensed under `CC-BY-4.0` with self-authored syllabi. Attribution and a note of changes are required when redistributing or adapting them.
- **Community course pack policy:** Packs submitted to this repository must use a redistribution-friendly license (`MIT`, `CC-BY-4.0`, `CC0-1.0`, or `Apache-2.0`). Syllabus sources with `NC` or `SA` restrictions are not accepted.
- **Application source code:** MIT, see [LICENSE](./LICENSE) in the repository root.
