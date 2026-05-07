# Carbon Fiber Vision Lab

Interactive static web demo for visualizing why subtle defects in woven carbon fiber can be difficult to detect with optical inspection. The app renders a simulated carbon fiber sheet, a simplified machine-vision response map, and live metrics while the user adjusts material, camera, and defect parameters.

## Features

- Procedural woven carbon fiber rendering in Canvas
- Adjustable anisotropy, reflectivity, weave variation, and seed
- Camera yaw and pitch controls to show directional glare effects
- Defect strength, defect size, and detection threshold controls
- Clean and hard-case presets for quick comparison
- No build step or external runtime dependencies

## Run Locally

Open `index.html` directly in a browser, or serve the folder with any static file server.

Example with Python:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`.

## Project Structure

```text
.
├── index.html
├── styles.css
├── app.js
└── README.md
```

## Deployment

Because this is a static site, it can be deployed with Vercel, GitHub Pages, or any static hosting provider. For Vercel Web Analytics, enable Analytics in the Vercel project dashboard and redeploy the latest `main` branch. The HTML entry point already includes the Vercel Analytics loader.
