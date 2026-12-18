# OpenCode and release checks
18 December 2026 · Linux · OpenCode 2.5.1

## Anonymous model calls

The live test used a separate Forge home, a clean OpenCode data directory and a local sample repository. The machine running the tests offered no Claude binary on its test PATH. The default and each explicit selection were anonymous OpenCode models. Project settings attempted to override HOME, PATH, OPENCODE_CONFIG and a provider variable with dummy values.

| Run | Observed result |
| --- | --- |
| DeepSeek V4.1 Flash Free, read | Read the code in badge.txt correctly. No edits. |
| DeepSeek and MiMo V2.6 Flash Free, chat | Both returned the single sample project name. |
| DeepSeek, Forge tools | Returned all 12 anonymous refs from the model endpoint. A repeat after a catalog change returned all nine then listed. |
| MiMo, edit | Created a one-file commit. The command for checks was missing from PATH. Forge now binds its local CLI into the fence. |
| DeepSeek, repeat after the CLI fix | Wrote hello.txt, passed forge check and ran forge verify --changed. The synthetic project had no affected features. Committed only hello.txt. The original checkout remained unchanged. |
| DeepSeek, send back | Kept the same checkout and first line. Appended Handoff checked and completed successfully. |
| Flint 40B Free | The CLI returned provider.no-route. Forge failed that job. No paid fallback occurred. |
| Flint v1.1 Free | Another anonymous catalog included this newer entry. A standalone CLI call succeeded at zero reported cost. Other catalog reads still listed the older name. |

The isolated Forge recorded 11 anonymous jobs. Ten completed and one hit the unavailable Flint route. The last release binary repeated the DeepSeek tool check and MiMo recalled the sample project in a later chat turn after restart. No job config or key files remained. Successful live model steps reported zero dollars. A provider that rejects a request before a step starts returns no usage. These are CLI reports. No provider invoice was checked.

The screenshot and video show the deterministic browser fixture. The OpenCode Go test imports a synthetic key with a stand-in executable. The real CLI separately exported and imported a dummy Go key between two throwaway homes. A catalog-only run using the installed provider data found 28 Go entries and 12 free entries with zero agent jobs started. No connected model was called.

## Public GitHub sandbox

The authorized repository was empty before it was made public. All files used for this test were synthetic. A separate test Forge used scripted lead, worker and verifier roles with a real GitHub connection. The task added only hello.txt.

[Pull request 1](https://github.com/Ahmed-chouaya/forge-release-sandbox/pull/1) landed after the required ci check passed. The task's verified commit, the pull request head, local main, GitHub main and production branch all matched [532d8ada330e380a684ce9f9cb6afd86634fbd68](https://github.com/Ahmed-chouaya/forge-release-sandbox/commit/532d8ada330e380a684ce9f9cb6afd86634fbd68). CI checked the sandbox repository identity. It did not test application code.

The sandbox's manual shipping action created the production branch. The first health watch saw HTTP 404 while Pages was starting. Repeating the action at the same commit once Pages was ready gave a successful github-pages deployment, HTTP 200 and a good watch after one minute. The [public test site](https://ahmed-chouaya.github.io/forge-release-sandbox/) contains one static heading. The rollback scenario used the simulated host.

## GitHub CLI regression

During a repeated release test, the simulated GitHub CLI rejected a pull request with HTTP 502 before reading the description. Forge returned a broken pipe error instead. A regression with a two-megabyte synthetic body reproduced this before the fix. The test now requires the CLI error in the response, a failure on an incomplete write even when the process exits successfully, and a byte-for-byte count for a complete write. The original release test and this regression both passed after the change.

## Final verification

The release build passed both TypeScript checks and the production web build. The Rust suite passed 290 tests when run serially. Its two separately marked helpers ran through their parent test. The Node suite passed all 87 tests. The final browser suite passed 34 tests across 24 files. The running service matched the built binary and served the same client bundle. No model defaults changed.
