#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

npm run build

# Chrome rejects extension folders that start with an underscore.
mv out/_next out/next
find out -type f \( -name "*.html" -o -name "*.css" -o -name "*.js" -o -name "*.json" \) \
  -exec sed -i.bak 's#/_next/#/next/#g' {} \;
find out -name "*.bak" -delete

# Store listing images and the Next.js error page aren't part of the extension.
rm -rf out/chromestore out/404.html

rm -f out.zip
(cd out && zip -qr ../out.zip . -x "*.DS_Store")
echo "Built out/ (load unpacked) and out.zip (upload to the Chrome Web Store)"
