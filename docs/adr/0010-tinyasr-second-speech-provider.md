# TinyASR is a second speech provider; Whisper stays the default and the backup

The worker ([ADR 0003](0003-processing-worker.md)) reads recordings with Whisper large-v3-turbo over an OpenAI-compatible API. Whisper picks one language for a whole chunk, so it can write a Spanish phrase in Russian letters (`docs/research/code-switching-asr.md`). We add [TinyASR](https://github.com/dkaraush/tinyasr), an offline Rust engine, as a second provider. It runs inside the worker, needs no network and costs nothing per minute.

**Decision:**

- The Team picks the provider in the Team Console ("Настройки"). Whisper is the default. A missing setting means Whisper.
- The engine is a Cargo dependency of `apps/worker`, pinned to one commit of the engine repository. The speech code sits behind one port (`apps/worker/src/asr.rs`) with two adapters: Whisper there and TinyASR in `apps/worker/src/offline.rs`.
- The job carries the provider and the Profile language. TinyASR reads in that language, since the Profile has one. Serbian is read in Latin, the script of the stored texts.
- The models are not in the repository. `apps/worker/scripts/install-tinyasr-models.sh` downloads the models of the pinned commit and checks the SHA-256 sum of each file.
- In production the models reach the worker through a volume, not through the image. `deploy/compose.yaml` has the volume `airepetitor-tinyasr` and the one-shot service `tinyasr-init`. The service runs the same install script into the volume. The script checks the SHA-256 sums and downloads nothing when the models of the pinned commit are there already. The worker mounts the volume read-only and reads it through `TINYASR_MODELS`. The worker waits for `tinyasr-init` to finish successfully, so the first start needs the network. The volume is not in the backup, because the service fills it again. The worker Dockerfile does not change.
- The cost of TinyASR is zero, and the API records it as zero.

**Fallback rule:** when TinyASR cannot read a chunk, Whisper reads it, and the Learner still gets a text ([`fallbacks.md`](../../.claude/rules/fallbacks.md)). TinyASR cannot read a chunk when its models are not installed, the Profile language has no model, or the engine fails. A failure that may pass is tried again, up to 2 more times, before Whisper reads. A failure that cannot pass goes to Whisper at once. If Whisper fails too, the error names both engines, and the Learner can press «Повторить». When Whisper read a chunk that the Team gave to TinyASR, the Chat says «Запись расшифрована запасным способом — в тексте возможны неточности.» The job record shows which engine read the text.

**Licence:** TinyASR and its models are GPL-3.0-or-later. The code of this project is PolyForm Noncommercial 1.0.0 (`LICENSE`), which does not fit the GPL. The worker binary links the engine, so it is a combined work. The GPL duties start when the binary is given to someone else: we would have to offer its source under the GPL, and the PolyForm terms could not stay on the worker code. Today the worker runs only on the machine of the product owner ([ADR 0009](0009-production-on-the-owners-mac.md)), and giving a binary to no one brings no duty. So the worker is not shared with anyone: not as a binary, not as a Docker image, not as a download. Before sharing it, a person must decide to open the worker source under the GPL or to remove TinyASR from the build. The models are downloaded by each owner from the engine repository and are never stored here.

**Considered option:**

- A separate HTTP service for TinyASR. It would keep the GPL code in another program, but it adds a service to run and to secure. The Team chose the engine inside the worker.

**Consequences:**

- A Team that never switches pays nothing and sees no change.
- The worker needs the models on disk to use TinyASR. Without them, every recording goes to Whisper, and the worker log says so at start.
- The worker build takes longer, because the engine is compiled with it.
- Operator step after the merge that brings this route: pull, run `mise run prod:up`, and wait until `tinyasr-init` has exited with code 0 (`mise run prod:status`). A new release of the models (a new commit in the script) needs the same step.
- A new Docker image or release of the worker is a distribution. Check this ADR first.
- The measurement of both engines on real recordings is a separate report. Advise the switch only when single-language speech is no worse than with Whisper.
