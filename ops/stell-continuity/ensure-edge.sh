set -eu
n=stell-backend-edge
docker network inspect "$n" >/dev/null 2>&1 || docker network create --internal --subnet 172.29.250.0/30 "$n" >/dev/null
test "$(docker network inspect -f '{{.Driver}} {{.Internal}} {{(index .IPAM.Config 0).Subnet}}' "$n")" = 'bridge true 172.29.250.0/30' || { echo 'Invalid Stell backend network' >&2; exit 1; }
