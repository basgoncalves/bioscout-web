#!/usr/bin/env bash
# Refresh the offline copies the app keeps (build 387), then regenerate sw_offline.js.
#  - assets/vendor/summary_web/: bioscout's summary page code (the app loads it from jsDelivr when online and
#    falls back to this copy offline). Plotly is pointed at the app's own assets/vendor/plotly-2.35.2.min.js.
#  - assets/vendor/pyodide/: Pyodide 0.26.4 core + numpy, scipy (openblas), micropip (packaging). To rebuild it,
#    take those files from the pyodide-0.26.4 release (npm pack pyodide@0.26.4 for the core; the release tarball
#    pyodide-0.26.4.tar.bz2 for the wheels listed in pyodide-lock.json).
set -e
cd "$(dirname "$0")/.."
REF="${1:-main}"
for f in summaryhtml.js sessionhtml.js simfigs.js; do
  curl -sf -o "assets/vendor/summary_web/$f" "https://raw.githubusercontent.com/basgoncalves/bioscout/$REF/bioscout/plot/summary_web/$f"
done
sed -i 's#new URL("./plotly-2.35.2.min.js", import.meta.url)#new URL("../plotly-2.35.2.min.js", import.meta.url)#' assets/vendor/summary_web/summaryhtml.js
python tools/offline_list.py
