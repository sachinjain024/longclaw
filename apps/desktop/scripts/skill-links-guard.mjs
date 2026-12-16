#!/usr/bin/env node
/**
 * The agent-skills guard (LC-297b).
 *
 * Every skill lives once, in `.agents/skills/<name>/`, which Codex, Antigravity
 * and Gemini CLI read directly. Claude Code reads `.claude/skills/` and Grok
 * reads `.grok/skills/`, so each of those holds one relative link per skill
 * (`../../.agents/skills/<name>`) and nothing else (AGENTS.md, _The website_).
 * A skill added without both links is invisible to two of the agents that work
 * here, and nothing else goes red: the agent that wrote it can see it, and the
 * one that cannot just does the job from memory.
 *
 * The same paragraph makes `skills-lock.json` the rule for what is vendored: a
 * skill is either first-party or has a lockfile entry naming its upstream. The
 * `skills` CLI writes the entry when it installs, and has once left an entry
 * behind when it removed the skill (`qa`, LC-297b), so both directions are read.
 *
 * Findings:
 *
 *   1. a skill folder with no `SKILL.md`;
 *   2. a skill missing its link in `.claude/skills/` or `.grok/skills/`, or a
 *      link there that is not a link, points somewhere else, or does not
 *      resolve;
 *   3. anything in `.claude/skills/` or `.grok/skills/` that is not a skill's
 *      link;
 *   4. a skill that is neither first-party nor in `skills-lock.json`, and a
 *      lockfile entry whose skill is not in `.agents/skills/`.
 *
 * Usage: node scripts/skill-links-guard.mjs               (non-zero on a finding)
 *        node scripts/skill-links-guard.mjs --self-test   (plants each defect
 *                                                          and fails if any goes
 *                                                          unreported)
 */

import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { report } from "./guard.mjs";

const repo = execFileSync("git", ["rev-parse", "--show-toplevel"], {
  cwd: dirname(fileURLToPath(import.meta.url)),
  encoding: "utf8",
}).trim();

/** The agents that need a link per skill, by the folder they read. */
const LINK_DIRS = [".claude/skills", ".grok/skills"];

/**
 * First-party skills: the `proj-` prefix, and the four website skills AGENTS.md
 * names in its table. A new first-party skill without the prefix belongs in
 * that table and here; a vendored one belongs in the lockfile.
 */
const FIRST_PARTY = new Set([
  "website-change",
  "product-docs",
  "changelog-entry",
  "roadmap-update",
]);
const isFirstParty = (name) =>
  name.startsWith("proj-") || FIRST_PARTY.has(name);

function scan(root) {
  const findings = [];
  const skillsDir = join(root, ".agents/skills");
  if (!existsSync(skillsDir)) return { findings, checked: 0 };

  const skills = readdirSync(skillsDir)
    .filter((name) => !name.startsWith("."))
    .filter((name) => statSync(join(skillsDir, name)).isDirectory())
    .sort();

  for (const name of skills) {
    if (!existsSync(join(skillsDir, name, "SKILL.md"))) {
      findings.push(`.agents/skills/${name} has no SKILL.md`);
    }
  }

  for (const linkDir of LINK_DIRS) {
    const dir = join(root, linkDir);
    const expected = new Set(skills);
    for (const name of skills) {
      const link = join(dir, name);
      const want = `../../.agents/skills/${name}`;
      let stat;
      try {
        stat = lstatSync(link);
      } catch {
        findings.push(
          `${linkDir}/${name} is missing — the skill is invisible there`,
        );
        continue;
      }
      if (!stat.isSymbolicLink()) {
        findings.push(`${linkDir}/${name} is a copy, not a link to ${want}`);
      } else if (readlinkSync(link) !== want) {
        findings.push(
          `${linkDir}/${name} points to ${readlinkSync(link)}, not ${want}`,
        );
      } else if (!existsSync(link)) {
        findings.push(`${linkDir}/${name} does not resolve`);
      }
    }
    if (existsSync(dir)) {
      for (const entry of readdirSync(dir).sort()) {
        if (!expected.has(entry)) {
          findings.push(
            `${linkDir}/${entry} is not a skill in .agents/skills — remove it, or move the skill there and link it`,
          );
        }
      }
    }
  }

  const lockPath = join(root, "skills-lock.json");
  const locked = existsSync(lockPath)
    ? new Set(
        Object.keys(JSON.parse(readFileSync(lockPath, "utf8")).skills ?? {}),
      )
    : new Set();
  for (const name of skills) {
    if (!isFirstParty(name) && !locked.has(name)) {
      findings.push(
        `.agents/skills/${name} is neither first-party nor in skills-lock.json — untracked`,
      );
    }
  }
  for (const name of [...locked].sort()) {
    if (!skills.includes(name)) {
      findings.push(
        `skills-lock.json lists ${name}, which is not in .agents/skills`,
      );
    }
  }

  return { findings, checked: skills.length };
}

/**
 * The red half, run rather than remembered: a tree carrying every defect must
 * report every one.
 */
function selfTest() {
  const base = mkdtempSync(join(tmpdir(), "skill-links-guard-"));
  const skill = (name, withSkillMd = true) => {
    mkdirSync(join(base, ".agents/skills", name), { recursive: true });
    if (withSkillMd)
      writeFileSync(join(base, ".agents/skills", name, "SKILL.md"), "---\n");
  };
  const link = (dir, name, target = `../../.agents/skills/${name}`) => {
    mkdirSync(join(base, dir), { recursive: true });
    symlinkSync(target, join(base, dir, name));
  };
  try {
    skill("proj-good");
    link(".claude/skills", "proj-good");
    link(".grok/skills", "proj-good");
    // A skill with no Grok link, and no SKILL.md.
    skill("proj-unlinked", false);
    link(".claude/skills", "proj-unlinked");
    // A copy where a link belongs, and a link pointing elsewhere.
    skill("proj-copied");
    mkdirSync(join(base, ".claude/skills/proj-copied"), { recursive: true });
    link(".grok/skills", "proj-copied", "../../somewhere/proj-copied");
    // A vendored skill with no lockfile entry.
    skill("vendored");
    link(".claude/skills", "vendored");
    link(".grok/skills", "vendored");
    // A stray link, and a lockfile entry with no skill.
    link(".grok/skills", "gone", "../../.agents/skills/gone");
    writeFileSync(
      join(base, "skills-lock.json"),
      JSON.stringify({ version: 1, skills: { removed: { source: "x/y" } } }),
    );

    const { findings } = scan(base);
    const missed = [
      ["a skill with no SKILL.md", /proj-unlinked has no SKILL\.md/],
      ["a missing link", /\.grok\/skills\/proj-unlinked is missing/],
      [
        "a copy where a link belongs",
        /\.claude\/skills\/proj-copied is a copy/,
      ],
      ["a link to the wrong place", /\.grok\/skills\/proj-copied points to/],
      [
        "an untracked vendored skill",
        /vendored is neither first-party nor in skills-lock/,
      ],
      ["a stray entry", /\.grok\/skills\/gone is not a skill/],
      ["a lockfile entry with no skill", /lists removed, which is not/],
    ].filter(
      ([, pattern]) => !findings.some((finding) => pattern.test(finding)),
    );
    if (missed.length > 0) {
      console.error(
        `skill-links-guard --self-test: ${missed.length} planted defects went unreported\n` +
          missed.map(([what]) => `  ${what}`).join("\n") +
          `\nwhat it did report:\n` +
          (findings.map((finding) => `  ${finding}`).join("\n") || "  nothing"),
      );
      process.exit(1);
    }
    console.log(
      `skill-links-guard --self-test: all 7 planted defects reported — the guard still reads the skills`,
    );
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

if (process.argv.includes("--self-test")) {
  selfTest();
} else {
  const { findings, checked } = scan(repo);
  report({
    name: "skill-links-guard",
    findings,
    checked,
    noun: "skills",
    remedy:
      "skill layout defects. A skill lives in .agents/skills/<name>, with a link " +
      "../../.agents/skills/<name> in .claude/skills/ and .grok/skills/, and is either " +
      "first-party or in skills-lock.json (AGENTS.md):",
    clean:
      "each is linked for Claude Code and Grok, and each is first-party or in skills-lock.json",
  });
}
