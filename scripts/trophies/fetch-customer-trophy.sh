#!/usr/bin/env bash
# Descarga una imagen generada y la deja limpia en public/customer-trophies/<id>.webp
# Uso: scripts/trophies/fetch-customer-trophy.sh <id> <url>
set -e
id="$1"; url="$2"
key=$(node -e "const j=require('./scripts/trophies/customer-prompts.json');const it=j.items.find(i=>i[0]===process.argv[1]);if(!it)process.exit(1);console.log(it[1])" "$id")
raw="${TEMP:-/tmp}/logros-raw/$id.png"
curl -sSL "$url" -o "$raw"
node scripts/trophies/process-trophy.cjs "$raw" "public/customer-trophies/$id.webp" "$key"
echo "ok $id $(stat -c %s public/customer-trophies/$id.webp) bytes"
