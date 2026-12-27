#!/bin/sh
set -eu
cd /opt/stell-preview
fetch() {
    curl -fsSL "https://registry.npmjs.org/$1/-/$1-$2.tgz" -o package.tgz
    test "$(openssl dgst -sha512 -binary package.tgz | base64 -w0)" = "$3"
    mkdir -p "node_modules/$1"
    tar xzf package.tgz --strip-components=1 -C "node_modules/$1"
}
fetch occt-import-js 0.0.23 RFfYQXYFX5C1mB1Aywm0ShcUKzXOr/VzTnlzhBSDJOR6YCAPt1HYCzeXWg1vwwjn/cUxwqRNhhtf1dlewoZYCQ==
fetch meshoptimizer 0.22.0 IebiK79sqIy+E4EgOr+CAw+Ke8hAspXKzBd0JdgEmPHiAwmvEj2S4h1rfvo+o/BnfEYd/jAOg5IeeIjzlzSnDg==
node -v
