# One command line for the UX model: `uxmodel <command>`

## Goal

- `buildtools/uxmodel/main.ts` becomes a master command line with subcommands, parsed by a real arguments parser.
- Today `args.ts` parses the run's flags by hand, and `init.ts` has a second hand-written parser. The two share no code, and each carries its own help text, which can drift from what the parser accepts.
- After this plan, each command declares its options once. The parser, the validation and the help text all read that declaration.

## Decisions

- **The parser is `parseArgs` from `node:util`.**
  - It has no dependency. A consumer's path.ux checkout may never have run an install, so `commander` or `yargs` could be missing there.
  - Node 24 is already required, for type stripping.
  - It has no subcommands and no optional values. The first is handled by reading the command word before parsing. The second is handled by one normalizer, below.
- **The command comes first, then its options.** `commandOf(argv)` is exact:
  - `argv[0]` of `--help`, `-h` or `help` is the master help. `help <command>` is that command's help, and `help` with more than one word, or an unknown one, is a usage error.
  - `argv[0]` of `run` or `init` selects that command, and the rest is its options.
  - Any other `argv[0]` that does not start with `-`, including an empty string and a case change such as `RUN`, is an unknown command, exit 2.
  - An empty list, or one that starts with `-`, is `run` with the whole list. So `pnpm run uxmodel --traces` and `--config x` keep working, and `--config x --help` is still the run help.
  - A command word after an option, as in `--update run`, is a positional and so a usage error. `--config` belongs to `run`, and there are no global options.
- **Commands.**
  - `run`: the checker, as today. It is the default.
  - `init`: as today.
  - `help [command]`: prints the master usage, or one command's usage.
  - Not in this plan: `export`, `check` and `version`. They are the next step, once there is something for them to do.
- **No `bin` entry.** Node does not strip types from files under `node_modules`, so a `bin` pointing at a `.ts` file fails once path.ux is npm-installed. A `bin` belongs to the plan for npm-installed consumers.
- **`--only` keeps its list rules.** The option can repeat. Each element is split on commas, trimmed and checked against `PARTS`, and the results are merged and put in `PARTS` order. `--only=` is an error naming `""`.
- **`--traces` keeps its optional value.**
  - `node:util` cannot take `--traces` bare and `--traces=all` with a value.
  - A normalizer rewrites a bare `--traces` to `--traces=desktop` before parsing.
  - It is the only rewrite, and it is covered by a test.
- **Exit codes are unchanged:** 0 passed, 1 a test failed or a view is stale, 2 a usage error, 3 could not run, 130 interrupted.
- **Errors keep their wording, and the engine decides them from the spec, not from Node's errors.**
  - `node:util` gives one code, `ERR_PARSE_ARGS_INVALID_OPTION_VALUE`, for a missing value, a value on a boolean and a value that looks like an option. An unknown option carries its flag only inside the message text.
  - So `parseOptions` calls `parseArgs` with `tokens: true` and `strict: false`, and judges the tokens itself:
    - an option token that is not in the spec: `unknown argument "<raw>"`;
    - a boolean option with an inline value: `<flag> takes no value`;
    - a string option with no value: `<flag> needs a value`. In non-strict mode `node:util` takes the next argument as the value whatever it looks like, so the engine refuses a next argument that starts with `--`, as the old parser did. A value that starts with one dash is a value, so `--port -1` still says `--port takes a port number`;
    - a positional token, or the `--` terminator: `unknown argument "<raw>"`. Neither `run` nor `init` takes a positional, which also settles `--traces all`.
  - Each row of the table in `args.test.ts` runs through the engine.

## Design

- **`buildtools/uxmodel/options.ts`** is the engine.
  - An option declares its name, whether it takes a value, its value name for the help, its summary, whether it can repeat, and an optional `check` that turns the text into a value or throws.
  - `parseOptions(spec, argv)` returns the values and throws `UsageError`.
  - `optionsHelp(spec)` returns the aligned option lines of a usage text.
- **`buildtools/uxmodel/commands.ts`** is the table.
  - A command has a name, a summary, its option spec and a runner.
  - It also says whether it needs the app's config loaded first.
  - `commandOf(argv)` picks the command and the rest of the arguments.
- **`args.ts` keeps its public names.** `parseArgs`, `usage`, `configArg`, `PARTS`, `UsageError` and the `RunOptions` type stay, because `cli.ts` and the tests import them. Their bodies use the engine.
- **`init.ts` keeps `parseInitArgs` and `initUsage`.** They are built from the same engine, so the help is generated.
- **`main.ts` shrinks to dispatch.** It reads the command word, loads the config only for a command that needs it, and runs it.
- **Help never loads the config.**
  - `usage(name)` takes an optional app name and says "the app" without one. The run help prints that, since the name is only a courtesy.
  - `main.ts --help`, `-h` and `help` print the master usage, which lists the commands.
  - `main.ts run --help` and `help run` print the run usage, and `init --help` and `help init` the init usage.
- **Parsing now comes before the config load.**
  - `main.ts` parses a `run` command line first, so a usage error exits 2 whether or not a config exists. Today it loads the config first and exits 3 when there is none.
  - `cli.ts` still parses again when it runs, so `runCli`'s own signature is unchanged.
- **`configArg` stays a hand-written pre-scan.** It must return null for an unknown flag or a missing value rather than throw, which `args.test.ts` pins. When `--config` repeats, the last one wins in both `configArg` and the engine, which is also `node:util`'s rule. A test pins that.
- **Visible changes, all listed in the docs:**
  - a bare `--help` prints the master usage instead of the run usage;
  - `init` accepts `-h`, as every command does;
  - an unknown option in `init` reads `unknown argument "--x"`, where it read `unknown option --x`.

## Stages

- [x] 1. The engine, and `run` on it (done 2026-12-27)
  - `options.ts` with `parseOptions` and `optionsHelp`.
  - `args.ts` rewritten on it. The existing `args.test.ts` passes without edits, and a test fixes the `--traces` normalizer.
  - A test table of the argument lists that the docs and scripts use: none, `--config <file>`, `--config <file> --only model`, `--traces`, `--update`, and `init --name X --pathux Y`. Each is pinned to its result.
  - The `--traces` normalizer is checked with `--dry-run --traces`, which needs a config and the built tools, so it is run from the repo root after `pnpm run build`.
  - Gate: `tests/buildtools` passes, including `plan.test.ts`, `planConsumer.test.ts` and `planGolden.test.ts`, which read `RunOptions`.
- [x] 2. `init` on it (done 2026-12-27)
  - `parseInitArgs` and `initUsage` come from the engine. `init.test.ts` passes without edits.
- [x] 3. The command table and `main.ts` (done 2026-12-27)
  - `commands.ts`, `help`, an unknown command (exit 2, listing the commands) and the master usage.
  - Tests for dispatch: the empty list, `--help`, `-h`, `--update --help`, `--config x --help`, `run`, `run run`, `run init`, `--update run`, `init`, `init run`, `init foo`, `init --help --bogus`, `help`, `help run`, `help init`, `help help`, `help init extra`, `help nonsense`, `RUN`, an empty string, `--traces all` and a `--` terminator.
  - Gate: a real `main.ts --help`, `main.ts init --bogus` and `main.ts run --help` with no config in the folder, and `pnpm run uxmodel --dry-run` from the repo root after a build.
- [x] 4. Docs and the gate (done 2026-12-27; the gate passed in 4 m 56 s, and the fixture and its model step passed through `run`)
  - `running.md` gets the command list and the visible changes above, and its and `consumers.md`'s bare `main.ts --config …` examples take the `run` form.
  - The `init` "Next" text prints the `run` form, and `init.test.ts` is checked for a match on it.
  - `initUsage` stays an exported constant, now built from the spec. `todos.md` is updated.
  - Gate: `pnpm run typecheck`, `pnpm run lint:check`, `pnpm run test`, and `pnpm run uxmodel` with `UXMODEL_WORKERS=4`.
  - The fixture and the scratch consumer run through `main.ts` again.

## Not changing

- The flags of `run`, their names, values and meanings.
- `uxmodel.config.ts` and what `defineUxModelConfig` accepts.
- The `package.json` scripts `uxmodel`, `uxmodel:init` and `uxmodel:fixture`.
- Any file under `scripts/`, so there is no barrel change.

## Risks

- **`node:util`'s `parseArgs` differs from the hand parser in places.** The engine decides each error from the tokens, so the differences are the ones listed under the visible changes and nothing else. The old parser is deleted, so the table of argument lists in Stage 1 is the oracle.
- **A later positional argument.** Neither command takes one, so any positional is an error. A command that wants one has to say so in its spec.
- **Node's `parseArgs` stays experimental-adjacent across versions.** The engine reads only `tokens`, which is documented, and a test fails if a Node upgrade changes what they hold.

## Migration record

- **None needed.** The command line is a script run by path (`node <path.ux>/buildtools/uxmodel/main.ts …`), not a barrel name, a file under `scripts/`, or a `behaviour`, `dom`, `theme` or `struct` surface. `args.ts`, `init.ts`, `main.ts`, `options.ts` and `commands.ts` are not in `package.json`'s `exports`.
- The visible changes are told to a reader in `running.md`.

## Pressure test

A fresh-context review found 5 high, 5 medium and 3 low findings. Each is folded in above:

- **The error mapper cannot key on `err.code`.** The engine now judges `tokens`.
- **`--traces all` and `init foo` slip through as positionals.** Every positional is an error.
- **The dispatch rules contradicted each other.** `commandOf` is exact.
- **`run --help` needed a config.** Help never loads it, and parsing precedes the config load.
- **Leading-dash values change behaviour.** Not so: the review assumed strict mode. Non-strict mode keeps a one-dash value, and the engine refuses a `--` one as before. Tests pin both.
- **`configArg` and the engine disagree on a repeated flag.** The last wins in both.
- **`--only`'s list rules and `init -h`.** Both stated.
- **There is no old parser to compare against.** A table of argument lists is the oracle.
- **Missing doc and test items.** Added to stages 3 and 4.
- **No migration record.** Confirmed, with the reason written down.

## Findings while building

- **`node:util` in non-strict mode takes the next argument as a value whatever it is.** `--config --update` gave `--config` the value `--update`. The engine refuses a next argument that starts with `--`.
- **A short option declared with `short: undefined` throws,** so the key is left out when there is none.
- **`parseArgs` of `node:util` reports the `index` of each token,** so an error can quote the argument as it was typed, with its `=value`.
