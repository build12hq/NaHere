# NaHere frontend preview

A responsive React/Vite frontend for reviewing NaHere's screens and behavior with synthetic data.

```powershell
npm ci
npm run dev
```

Open the address shown by Vite. Choose **See an example** for a guest view or **Get started → Explore demo** to open the workspace. The mock flows use local browser data. Generated guest links can be opened in another tab of the same browser profile. Use **See an example** to open the bundled guest fixture independently. Use fictitious details and pins. The preview neither makes API requests nor performs real account sign-in. Browser GPS is optional and all map graphics are illustrative.

`npm run build` produces a static build. `npm run test:e2e` runs Chromium UI tests after `npx playwright install chromium`.

- `src/main.jsx` contains the screens and prototype event handlers.
- `src/demo.js` contains fixture state and local persistence.
- `docs/PHILIP_API_HANDOFF.md` maps the screens to the current backend.
- `docs/BACKEND_CONTRACT_REFERENCE.md` is the supplied release contract handbook with all 51 operations.
