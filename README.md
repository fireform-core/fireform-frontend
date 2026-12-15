# FireForm

Report once, file everywhere.

[![Digital Public Good](https://img.shields.io/badge/Digital_Public_Good-Recognized-blue.svg)](https://fireform-core.github.io/fireform-website/dpg.html)
[![Research Paper](https://img.shields.io/badge/Research_Paper-PDF-red.svg)](docs/papers/Benchmarking_Local_LLM_Extraction_Pipelines_for_Automated_Emergency_Form_Filling.pdf)

FireForm is an open-source, local-first desktop app for first responders. Describe an incident once, typed or dictated, and FireForm fills your PDF forms from it. You review every form before you use it.

FireForm is recognized as a Digital Public Good by the [Digital Public Goods Alliance](https://fireform-core.github.io/fireform-website/dpg.html). It started at the Reboot the Earth hackathon, hosted by the United Nations and UC Santa Cruz, where it won 1st place.

This repository is the desktop app (Electron, Vite, React). The API and the AI pipeline live in the [FireForm backend repo](https://github.com/fireform-core/FireForm).

- Website: [fireform-core.github.io/fireform-website](https://fireform-core.github.io/fireform-website/)
- Downloads: [Releases](https://github.com/fireform-core/fireform-frontend/releases)

## What it does

- Fills the fields of a PDF form template from one incident description. Fields with no answer in the description stay empty.
- Works with any fillable PDF you add. For flat PDFs, FireForm can suggest fields to make a fillable template; check them before you rely on it.
- Shows the filled PDF so you can review and correct it before you print or send it.
- Keeps a list of the forms you have filled, with the description each one came from.

## Where your data goes

FireForm is local by default, but not everything is offline:

- **AI model:** by default, FireForm uses a local model through [Ollama](https://ollama.com) on your computer. The model is downloaded the first time you run FireForm. On Windows, if Ollama is not installed, FireForm downloads and installs it.
- **Cloud providers (optional):** Gemini, OpenAI and Anthropic are used only if you add an API key. If you choose one of them, your incident text and the form fields are sent to that provider.
- **Weather and address lookups (optional):** these are online. When you use them, the location you enter is sent to Open-Meteo (weather) or OpenStreetMap Nominatim (address).
- Narratives, templates and filled PDFs are stored on your computer.

FireForm is not certified under any privacy or health-data law, such as HIPAA or GDPR.

## Development

### Prerequisites

- Node.js 22 (the version CI uses) and npm
- The backend from the [FireForm repo](https://github.com/fireform-core/FireForm), for anything that calls the API. In development the app does not start a backend; it expects one at `http://127.0.0.1:8000` (`make fireform` in the backend repo starts it with Docker). Packaged builds include the backend.

### Commands

```bash
npm install          # install dependencies
npm run dev          # start electron-vite in development mode
npm run build        # build the app
npm run preview      # run the production build locally
npm run dist         # build and package with electron-builder
npm run typecheck    # TypeScript check
npm run lint         # ESLint
```

## Repository structure

- `src/main/` — Electron main process: `index.ts` (window and backend start-up), `ollama.ts` (finds or starts Ollama), `logs.ts`, `preload.ts`
- `src/renderer/` — React app entry points: `App.tsx`, `main.tsx`, `types.ts`
- `src/renderer/components/` — shared components; `components/ui/` holds the base UI primitives
- `src/renderer/features/` — one folder per screen or tool: `studio`, `templates-list`, `submissions`, `reports`, `settings`, `weather-forecast`, `zipcode-resolver`, plus the older `fill-form` and `template-builder`
- `src/renderer/lib/` — API client, storage, hooks, constants and translations (`lib/i18n/`)
- `src/renderer/store/` — global state (Zustand)
- `src/renderer/styles/` — global CSS
- `resources/` — app icons
- `docs/` — `legal.md` and the research paper (`docs/papers/`)
- `electron.vite.config.ts`, `electron-builder.yml` — build and packaging configuration
- `bin/` — not in git; release builds put the backend binary here
- `electron.js`, `preload.js`, `styles.css` — legacy files from before the electron-vite setup; the build does not use them

## Research paper

[Benchmarking Local LLM Extraction Pipelines for Automated Emergency Form Filling: From Monolithic Schemas to Single-Pass Guided Generation](docs/papers/Benchmarking_Local_LLM_Extraction_Pipelines_for_Automated_Emergency_Form_Filling.pdf)
Marc Vergés Santiago (University of Barcelona), Vincent Harkins (UC Santa Cruz), Abhishek Kumar, Chetan R

The paper compares five extraction pipeline designs on Incident Command System (ICS) forms. In its benchmark, run on local Ollama models, the final single-pass design reached 99.5% factual data fidelity at an average of 15.4 seconds per form. These figures describe that benchmark setup, not every configuration of the app.

If you use FireForm or the benchmark method in your research, please cite the paper:

```bibtex
@article{verges2026benchmarking,
  title={Benchmarking Local LLM Extraction Pipelines for Automated Emergency Form Filling: From Monolithic Schemas to Single-Pass Guided Generation},
  author={Verg{\'e}s Santiago, Marc and Harkins, Vincent and Kumar, Abhishek and R, Chetan},
  year={2026},
  url={https://github.com/fireform-core/fireform-frontend/blob/main/docs/papers/Benchmarking_Local_LLM_Extraction_Pipelines_for_Automated_Emergency_Form_Filling.pdf}
}
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [GOVERNANCE.md](GOVERNANCE.md). Questions are welcome on [Discord](https://discord.gg/GjTvNXTrzP).

## License

MIT. Maintained by FireForm contributors. See [LICENSE](LICENSE) and [docs/legal.md](docs/legal.md).
