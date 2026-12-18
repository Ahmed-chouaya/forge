#!/bin/sh
# Only FORGE_TEST_RUNTIME uses this fixture.
set -eu
if [ "$1" = auth ]; then
    if [ "$2" = export ]; then
        test "$3" = opencode-go
        test "$4" = --standalone
        echo '[{"integrationID":"opencode-go","active":true,"value":{"type":"key","key":"synthetic-go-key"}}]'
        exit 0
    fi
    test "$2" = import
    test "$3" = --standalone
    grep -q synthetic-go-key "$4"
    touch "$HOME/connected"
    exit 0
fi
test "$1" = run
test "$2" = --standalone
test "$4" = json
test "$6" = --model
test "$8" = --
test "$HOME" = /tmp/oc-home
test "$OPENCODE_DISABLE_PROJECT_CONFIG" = 1
test -z "${CLAUDE_SECURESTORAGE_CONFIG_DIR:-}"
test -z "${FAKE_OWNER_CREDENTIAL:-}"
grep -q '"forge"' "$OPENCODE_CONFIG"
case "$7" in
    opencode/fixture-free)
        test -z "${FORGE_OC_KEY:-}"
        test ! -e "$HOME/connected"
        ;;
    opencode-go/fixture) test -e "$HOME/connected" ;;
    *) exit 1 ;;
esac
echo '{"type":"step_start","sessionID":"ses_fixture"}'
echo '{"type":"text","part":{"text":"OpenCode answered in an isolated home."}}'
echo '{"type":"step_finish","part":{"reason":"stop","cost":0,"tokens":{"input":4,"output":3}}}'
