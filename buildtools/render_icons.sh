#!/bin/bash
# Renders assets/iconsheet.svg into PNG sheets beside it; works from any folder
cd "$(dirname "$0")/.." || exit 1
python buildtools/_render_icons.py ./assets
