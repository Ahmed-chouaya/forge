# Forge memory: finer control (later, only if Phase 1 evidence shows a need)

*   **Author:** Ahmed Chouaya
*   **Status:** Deferred. Built only if the evidence from [dev-services.md](dev-services.md) Phase 1 and Phase 4
    shows the simple protections are not enough.
*   **Date:** 2026-11-28

## What is built instead (dev-services.md)

One `MemoryMax` (total − 4 GiB) with `OOMPolicy=continue` on the `forge-app` service, a memory guard before agents,
pre-merge checks and browser checks, and one machine-wide browser-check lock with a 15-minute bound.

## When to come back to this

Any one of these, seen in the journal or in task notes over normal team work:

*   checks killed for memory that were not the cause (another job filled forge's limit), more than occasionally;
*   systemd-oomd stopping the whole `forge-app` service;
*   the single lock making tasks wait so long that throughput matters (more than one project busy at once), on a
    machine with room for two checks;
*   leftover services from SIGKILLed agent runs seen using memory.

## Ideas kept for then

*   **A systemd scope per agent and per pre-merge step**, inside a `forge.slice`, each with `MemoryMax` from measured
    peaks (1.5 × the 95th percentile per kind). Unit names must be unique (forge-home tag plus start time), failed
    units reset at startup, and `XDG_RUNTIME_DIR`/`DBUS_SESSION_BUS_ADDRESS` passed to `systemd-run` and removed from the
    job.
*   **Measuring inside the scope**: a small `forge-app measure` wrapper that reads `memory.peak`, `memory.events` and
    `shmem` from its own cgroup after the payload exits, because the cgroup is gone once the last process exits.
*   **Blame**: `oom > 0` in the scope's own `memory.events` means it hit its own cap (fail, spend a try); a SIGKILL
    without that (kernel, systemd-oomd, `cgroup.kill`) means outside: retry without a try at most twice per (job,
    commit), then spend it, so a runaway page never loops.
*   **Several browser-check slots** (slot files in a read-only folder, locks on read-only descriptors), a default from
    total memory or measured peaks, an `overflow` place after the bounded wait, and **merge priority** through a
    marker only forge-app writes (stale after 30 s), never a lock agents can hold.
*   **A reaper for leftover services** in an agent's fence: a pidfile in the fence's private `/tmp` with process start
    times, behind a per-checkout lock.
*   **Settings rows** in App settings for slots, waits, guard and caps, after an owner-approved Pyre mockup.

## Evidence and findings from 2026-11-28 (keep)

*   Kernel out-of-memory kills: 09:37 (`claude`), 09:38 (T3 itself), 13:04, 13:20 (`rustc`), 13:48, 13:57 (`claude`).
    systemd-oomd marked T3's agent scope for killing at 13:56 (session memory pressure 84.7 % above its 80 % limit for
    more than 20 s). zram swap of 8 GiB was 6.6 GiB full.
*   A transient scope's cgroup disappears when its last process exits: after `systemd-run --user --scope sleep 1`,
    `LoadState=not-found` and `ControlGroup=` is empty. Anything read from the cgroup must be read from inside.
*   `systemd-run --user --scope -p OOMScoreAdjust=1000 true` fails: "Unknown assignment".
*   An unprivileged process can lower its own `oom_score_adj` again, and Chromium sets its renderers' scores itself;
    T3 runs at 100 and the Claude processes it starts at 800. Inherited scores are not a reliable way to choose the
    kernel's victim.
*   systemd-oomd kills whole cgroups by pressure and ignores scores; tuning `ManagedOOMMemoryPressure` on a forge slice
    could kill an arbitrary agent scope. A kill by systemd-oomd or `cgroup.kill` does not raise `oom_kill`.
*   `MemoryHigh` throttles instead of killing, but raises memory pressure, which is what systemd-oomd watches.

## Approaches dropped, and why

| Approach | Why dropped |
|---|---|
| Choosing the victim with `oom_score_adj` | refused by `systemd-run --user`; can be lowered again; Chromium sets its own |
| Tuning systemd-oomd for a forge slice | ignores scores, picks whole cgroups; could kill any agent |
| Reading the scope's cgroup after the step | the cgroup is already gone |
| Room-based admission instead of slots | checks grow over their first minute, so two starting close together both see room |
| A merge-priority lock agents can also take | any agent could hold it forever |
| Docker, earlyoom | no fence may run Docker; earlyoom picks victims across the whole session, as the kernel did with T3 |
