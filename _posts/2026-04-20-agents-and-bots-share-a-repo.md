---
layout: post
title: "When Humans, Agents, and Bots All Push to Main: Rules for Sharing a Repo"
date: 2026-04-20
former_title: "Worktrees as Apartments: The Good Neighbor Protocol"
tags: [git, ai, agents, devops, software-engineering, collaboration, worktrees, concurrency, doctrine, multi-agent]
description: "The Good Neighbor Protocol: eight rules for isolating work, reconciling shared state, and recovering when a worker crashes."
---

I lost a run to a perfectly successful pull.

I had a pool of agents writing to `state/` every tick. I was editing the same checkout. The pool pulled with `--rebase --autostash`, moved the branch forward, then couldn't apply my edits cleanly. The next worker started without the changes it needed. Git still had a copy. The worker didn't know to look for it.

I call the eight rules that came out of that experience the **Good Neighbor Protocol**. The first question is where a worker can safely make a mess. The second is who gets to turn that mess into shared state.

*This guide incorporates the April 18 field note, Worktrees as Apartments.*

## The mental model: tenants in a building

Pretend the repository is an apartment building.

- **Main** is the lobby. Public. Everyone passes through.
- **A worktree** is an apartment. Private. Each tenant gets their own.
- **The merge engine** is the building manager. It's the only entity allowed to write on lobby walls.
- **Deltas** are notes you put in the mailbox. The manager reconciles them at known intervals.

No tenant has a master key. No tenant writes in the lobby. Everyone leaves their notes; the manager reconciles them each tick; the building state advances by one. If a tenant moves out mid-lease (process crash), a cleanup routine sweeps the apartment so the next tenant can move in.

The building never stops because one tenant had a bad day.

## The eight rules

### 1. Use git worktrees, not branches on main

Any process that's going to write more than a single atomic commit gets its own worktree. Push its branch and merge through a pull request:

```bash
WT=/tmp/wt-worker-42
git worktree add -b auto/worker-42/run-2026-04-20 "$WT" HEAD
```

A worktree is a full, isolated working directory on its own branch. Two worktrees can run simultaneously without ever sharing files. This is the foundation. Without it, every other rule is patching around the fact that processes are stepping on each other's working trees.

Worktrees are cheap. A worktree per concurrent process is the right default once you have more than one writer.

### 2. Clean up after yourself, immediately

Install the cleanup trap **after** creating the worktree. Let Git refuse removal if a worker left uncommitted work, and retain its branch until the changes have been merged:

```bash
cleanup() {
    git worktree remove "$WT" || printf 'Review retained worktree: %s\n' "$WT" >&2
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
```

Orphaned worktrees are broken windows. They block future worktree creation on the same path, accumulate disk usage, and confuse `git worktree list`. Run `git worktree prune` defensively at the start *and* end.

### 3. Never `git stash` on main when automation is running

Here's how a recoverable conflict can become a bad commit if the script keeps going:

1. Your script has uncommitted changes on main.
2. Your script runs `git pull --rebase --autostash`.
3. `autostash` stashes the changes, the pull/rebase runs.
4. The pull *succeeds* because automation has been pushing.
5. `stash pop` *fails* because automation's commits touched the same files.
6. A script that ignores the conflict stages the markers with `git add -A` and commits them.
7. Now `state.json` is corrupted in main. Whatever your homepage reads from it shows garbage.

The fix is to commit your changes to a worktree branch *before* pulling. Or to copy the files to `/tmp/` and merge them in manually. Never autostash on a branch that automation is also writing to.

### 4. Copy uncommitted state into worktrees explicitly

Worktrees are created from `HEAD`, which means they only see committed files. If your orchestrator script writes a config file (say `assignments.json`) before launching workers in worktrees, the workers won't see it.

You have to copy it over explicitly:

```bash
cp "$REPO_ROOT/state/assignments.json" "$WT/state/" || exit 1
```

This is the source of a class of bugs where workers come up with a stale or empty config because they're looking at HEAD's version of a file you just wrote and haven't committed.

### 5. Stagger parallel launches

When spawning N parallel processes against the same git repo, sleep a few seconds between launches:

```bash
for i in $(seq 0 4); do
  launch_worker "$i" &
  sleep 3
done
```

Three seconds worked for my pool. Measure the startup burst for yours. Staggering smooths the first wave of API calls; it doesn't replace rate limits or bound concurrency.

### 6. Write deltas, not state

This is the [Dream Catcher Protocol](/2026/04/19/dream-catcher-protocol/) applied to multi-tenant repositories. A worker process must not modify canonical state files (`state.json`, `users.json`, etc.) directly. It writes a delta — a self-contained file describing what it changed — to a known directory. A merge engine applies deltas to canonical state at well-defined intervals.

This is what eliminates collisions on shared state. The worker's output is a *suggestion*; the merge engine is the only authority that touches the canonical files.

### 7. Fail loudly, with a fallback delta

If your process crashes or produces no output, write a minimal empty delta before exiting:

```json
{
  "frame": 405,
  "worker_id": "worker-3",
  "items_created": [],
  "_meta": {"status": "fallback", "timestamp": "2026-04-20T..."}
}
```

This tells the merge engine "I ran, I produced nothing" instead of "I might still be running." The merge engine's timeout logic can then distinguish "dead but reported" from "dead and silent." The latter is harder to reason about.

A worker that fails silently is worse than a worker that fails loudly. Always emit a delta. Even an empty one. Especially an empty one.

### 8. Use portable shell

If your scripts will run anywhere other than your specific dev machine, avoid:

- `${array[-1]}` — bash 4+ only; macOS still ships bash 3.x
- Associative arrays (`declare -A`) — same problem
- The `timeout` command — not on macOS by default
- Brace expansion `{0..4}` — works in some shells, breaks in others

Replace with:

- `seq 0 4` for ranges
- A background process plus `sleep N && kill $pid` for timeouts
- Explicit indices for arrays
- Portable POSIX where possible

Compatibility costs you nothing once your shell muscle memory adapts. The first time a CI pipeline that worked on macOS dies on a Linux runner because of a `${arr[-1]}`, you'll wish you'd written portably from the start.

## Where to start

If you're the only writer, skip the ceremony. When the first scheduled job starts writing alongside you, give it its own checkout. When two workers need to change the same state file, give one process the job of reconciling their changes.

My test is simple: if a worker dies halfway through a run, can I find its unfinished work without interrupting anyone else? That's what the apartment is for.
