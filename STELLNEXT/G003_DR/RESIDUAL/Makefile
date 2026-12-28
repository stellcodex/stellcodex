# Only the independent synthetic local laboratory; no package install/network.
.PHONY: local-drill
local-drill:
	@set -eu; \
	parent=$$(readlink /proc/self/ns/net); \
	home=$$(mktemp -d); \
	trap 'rm -rf "$$home"' EXIT HUP INT TERM; \
	py=$$(command -v python); \
	unshare --user --map-root-user --net --fork env -i PATH="$$PATH" HOME="$$home" LANG=C.UTF-8 G003_TEST_MODE=synthetic-free-local G003_PARENT_NETNS="$$parent" "$$py" -B "$(CURDIR)/local_drill.py"
