# BugReplay AI

[简体中文](README.md) · **English**

Replay the same JSON test case on Android, iOS, or OHOS. Compare the values shown by the original and candidate builds, then review the results in HTML, Markdown, or JSON.

## Install the skill

Use BugReplay AI in any project. A harness that supports [Agent Skills](https://agentskills.io/client-implementation/adding-skills-support) and can run local commands can load the skill through `SKILL.md`. Other harnesses, terminals, and CI jobs can [run the CLI directly](#run-from-a-terminal).

Install [Node.js](https://nodejs.org/) 22.18 or later. Download the [skill ZIP](https://github.com/15566lala-hub/bugreplay-ai/releases/download/v0.2.0/bugreplay-ai-v0.2.0.zip) and its [SHA-256 checksum](https://github.com/15566lala-hub/bugreplay-ai/releases/download/v0.2.0/bugreplay-ai-v0.2.0.zip.sha256).

Choose where the skill should be available. These are common locations. If your harness scans a different directory, set `SKILLS_DIR` to that path.

| Scope | Example directory |
| --- | --- |
| All projects for your user account | `~/.agents/skills/` |
| One project | `<project-root>/.agents/skills/` |

Open a terminal in the download directory. The commands below install the skill for your user account. For one project, replace the first line with `SKILLS_DIR="/absolute/path/to/project/.agents/skills"`.

```bash
SKILLS_DIR="$HOME/.agents/skills"
shasum -a 256 -c bugreplay-ai-v0.2.0.zip.sha256 &&
  mkdir -p "$SKILLS_DIR" &&
  unzip -nq bugreplay-ai-v0.2.0.zip -d "$SKILLS_DIR"
```

You can also extract the ZIP manually and move the entire `bugreplay-ai` folder into the chosen directory. Check that it contains both `bugreplay-ai/SKILL.md` and `bugreplay-ai/scripts/bugreplay.mjs`. Move the old folder aside before upgrading.

## Use the skill in your harness

Open your project and refresh the skills list or start a new session. Select `bugreplay-ai` using your harness’s skill controls, then try this prompt.

> Use bugreplay-ai to run the offline demo on all three platforms. Summarize the original and candidate readings and give me a link to the report.

The offline demo uses a simulated counter and requires no connected devices. Each run resets the counter to 0 and taps the increment button once. The original build shows 2 and the candidate shows 1. Each build runs three times per platform, for 18 runs in total.

## Run from a terminal

Switch to any project directory and reuse the `SKILLS_DIR` value from installation. If you opened a new terminal or extracted the ZIP manually, set it to the absolute path of the directory containing the `bugreplay-ai` folder.

```bash
BR="$SKILLS_DIR/bugreplay-ai/scripts/bugreplay.mjs"
node "$BR" demo
node "$BR" help
```

You can also run the CLI directly from source without installing the skill.

```bash
git clone https://github.com/15566lala-hub/bugreplay-ai.git
cd bugreplay-ai
BR="$PWD/apps/cli/index.ts"
node "$BR" demo
```

## Record and replay a case

In the same terminal, start the recorder with the built-in counter template. Choose a new filename for each recording.

```bash
node "$BR" record --platform ios --offline --out my-case.json
```

Enter one command at a time. The recorder executes each step as you type it. Enter `save` to write the case to disk.

```text
tap reset
check count 0
tap add
save
```

Compare both builds offline across all three platforms using the saved case.

```bash
node "$BR" compare my-case.json --offline --all
```

## Verify a fix on a device

Install [agent-device](https://github.com/callstack/agent-device) and the tools for your platform. Run `node "$BR" doctor` to check your setup.

| Platform | Required tools | Find the device ID |
| --- | --- | --- |
| Android | ADB | `node "$BR" devices --platform android` |
| iOS | macOS, Xcode, simctl | `node "$BR" devices --platform ios` |
| OHOS | HDC and a HarmonyOS plugin compatible with agent-device | `node "$BR" devices --platform ohos` |

1. Save the [sample case](examples/counter.json) as `case.json`. Set the app IDs, control selectors, steps, known bug value, and expected value. See the [case format guide in Chinese](docs/development.md#写一条用例) for details.
2. Install both builds on the same test device. The `compare` command requires distinct app IDs. Replay restarts the target app and closes it when the session ends.
3. Replace `DEVICE_ID` with the ID from the device list. For other platforms, replace `ios` with `android` or `ohos`.

```bash
node "$BR" compare case.json --platform ios --device "DEVICE_ID" --rounds 3
```

If the builds share an app ID, install them one at a time. Run `replay` after each installation and compare the two reports manually.

```bash
node "$BR" replay case.json --platform ios --device "DEVICE_ID" --variant original
```

## Read the report

Open the `index.html` path printed in the terminal. Expand a run to inspect its steps, readings, and device screenshots. The comparison reports **验证通过** (passed) when every original run reproduces the known bug, every candidate run matches the expected value, and the evidence is complete.

- Add `--output-dir ./reports` to a replay or comparison command to choose where to save reports.
- Add `--json` for structured results and paths to all three report files.
- On macOS, add `--show` to open the report when the run finishes.
