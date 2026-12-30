# Side-by-side comparison harness

Runs this toolkit, axe-core on its own, and the WAVE Chrome extension over the same pages and saves comparable results.
Results of the December 2026 run are in `out/` and written up in `docs/comparison-2026-12.md`.

```
node compare/run.mjs <set>                     # toolkit + axe-core alone  (sets: planted, w3c-bad-before, w3c-bad-after, deque-mars, dlc)
xvfb-run -a node compare/run-wave.mjs <set>    # WAVE extension; needs a display and the unpacked extension (default /tmp/wave/ext)
node compare/analyse.mjs                       # prints the comparison tables
```

WAVE: download the extension from the Chrome Web Store update endpoint (id `jbbplnpkjmmeebjpijfedlgcdilocofh`), unpack the CRX (a zip after its header)
and pass the folder. `run-wave.mjs` starts WAVE through the extension's own start function (the same code as clicking its icon) and reads the
`wave.results` object it builds in the page. For `dlc`, put a list of page addresses in `out/dlc/pages.json` first.
Only run it on sites you may test, politely (it waits half a second between pages on remote sites).
