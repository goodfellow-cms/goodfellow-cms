cat --version | head -1; tar --version | head -1; bash --version | head -1
mkdir -p t/node_modules/a t/bin o; echo -n kept > t/node_modules/a/index.js; tar -cf a.tar -C t node_modules; ls -l a.tar
printf '#!/bin/bash\ncat "$2"\n' > t/bin/unzip; printf '#!/bin/bash\ncat\n' > t/bin/zstd; chmod +x t/bin/*
: > err.txt
try(){ for i in $(seq 1 300); do eval "$2" 2>>err.txt; echo "${st[*]}"; done | sort | uniq -c | sed "s/^/$1: /"; sort err.txt | uniq -c | head -5; : > err.txt; }
try stubs 't/bin/unzip -p a.tar | t/bin/zstd -dc | tar -xf - -C o node_modules; st=("${PIPESTATUS[@]}")'
try onecat 'cat a.tar | tar -xf - -C o node_modules; st=("${PIPESTATUS[@]}")'
command -v gnucat && try gnucat 'gnucat a.tar | gnucat | tar -xf - -C o node_modules; st=("${PIPESTATUS[@]}")'
command -v zstd; command -v unzip
