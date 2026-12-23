cat --version | head -1; tar --version | head -1; bash --version | head -1
mkdir -p t/node_modules/a t/bin o; echo -n kept > t/node_modules/a/index.js; tar -cf a.tar -C t node_modules; ls -l a.tar
printf '#!/bin/bash\ncat "$2"\n' > t/bin/unzip; printf '#!/bin/bash\ncat\n' > t/bin/zstd; chmod +x t/bin/*
: > err.txt
try(){ for i in $(seq 1 300); do eval "$2" 2>>err.txt; echo "${st[*]}"; done | sort | uniq -c | sed "s/^/$1: /"; sort err.txt | uniq -c | head -5; : > err.txt; }
try before 't/bin/unzip -p a.tar | t/bin/zstd -dc | tar -xf - -C o node_modules; st=("${PIPESTATUS[@]}")'
try after 't/bin/unzip -p a.tar | t/bin/zstd -dc | { tar -xf - -C o node_modules && cat > /dev/null; }; st=("${PIPESTATUS[@]}")'
head -c 5000 a.tar > cut.tar; echo rubbish > bad.tar
for f in cut bad; do try $f "t/bin/unzip -p $f.tar | t/bin/zstd -dc | { tar -xf - -C o node_modules && cat > /dev/null; }; st=(\"\${PIPESTATUS[@]}\")"; done
