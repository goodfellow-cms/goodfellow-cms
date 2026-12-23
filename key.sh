# The name of the copy that fits these files: what npm installs from, and the kind of machine it's for.
cd bench
echo "packages-node22-$RUNNER_OS-$RUNNER_ARCH-${ImageOS:-}-$( (for f in package.json package-lock.json .npmrc; do echo "$f"; [ -f $f ] && sha256sum < $f; done) | sha256sum | cut -c1-40)"
