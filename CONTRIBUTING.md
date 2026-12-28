## Contributing

Thank you for your interest in contributing to ScreenTime!

### Building locally

To build & test the extension in chrome

1. Run the build script `build.sh`
2. Go to chrome://extensions/
3. Enable Developer Mode
4. Click "Load unpacked"
5. Select the `out` directory
6. The extension should now be loaded in chrome

### Tests

`npm test` covers the logic in `public/core.js`. `npm run test:e2e` drives the built extension in Chrome. See `logic.md` for how tracking and blocking work, and
`docs/feedback.md` for why people uninstall, by version.
