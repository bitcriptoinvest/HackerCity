#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [ "$#" -ne 1 ]; then echo "Usage: $0 /secure/local/path/creator-program-keypair.json" >&2; exit 1; fi
keypair="$1"
if [ ! -f "$keypair" ]; then echo "Generate the program keypair locally with solana-keygen new -o /secure/local/path/creator-program-keypair.json" >&2; exit 1; fi
program_id="$(solana-keygen pubkey "$keypair")"
python3 - "$program_id" <<'PY'
import re,sys
from pathlib import Path
p=Path("src/lib.rs")
s=p.read_text()
s,n=re.subn(r'declare_id!\("[1-9A-HJ-NP-Za-km-z]{32,44}"\);',f'declare_id!("{sys.argv[1]}");',s)
assert n==1
p.write_text(s)
PY
cargo build-sbf --arch v3 --tools-version v1.57 --manifest-path Cargo.toml
cargo test
echo "Program ID: $program_id"
echo "Build prepared. Verify the binary and test on Devnet before funding. This script does not deploy or transfer funds."
