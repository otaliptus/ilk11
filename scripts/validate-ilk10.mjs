#!/usr/bin/env node

import fs from "node:fs/promises";

function getOption(name, fallback = null) {
  const args = process.argv.slice(2);
  const idx = args.indexOf(name);
  if (idx === -1) return fallback;
  const value = args[idx + 1];
  if (!value || value.startsWith("--")) return "true";
  return value;
}

function hasFlag(name) {
  return process.argv.slice(2).includes(name);
}

function printUsage() {
  console.log(
    [
      "Usage:",
      "  node scripts/validate-ilk10.mjs [--file <path>] [--max-list <n>]",
      "",
      "Examples:",
      "  node scripts/validate-ilk10.mjs",
      "  node scripts/validate-ilk10.mjs --file data/ilk10/questions.json",
    ].join("\n")
  );
}

if (hasFlag("--help")) {
  printUsage();
  process.exit(0);
}

const filePath = getOption("--file", "data/ilk10/questions.json");
const maxList = Number(getOption("--max-list", "10"));

const VALID_STATUSES = new Set(["live", "draft", "retired"]);

let questions;
try {
  questions = JSON.parse(await fs.readFile(filePath, "utf8"));
} catch (error) {
  console.error(`[validate-ilk10] failed to read ${filePath}: ${error.message}`);
  process.exit(1);
}

const errors = [];
const warnings = [];

if (!Array.isArray(questions)) {
  errors.push(`${filePath} is not a JSON array`);
} else if (questions.length === 0) {
  errors.push(`${filePath} contains no questions`);
}

const seenIds = new Map();

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function candidates(question) {
  return question.answers.flatMap((answer) => [
    answer,
    ...(Array.isArray(answer?.cutoffAlternatives) ? answer.cutoffAlternatives : []),
  ]);
}

const rows = Array.isArray(questions) ? questions : [];

for (let index = 0; index < rows.length; index += 1) {
  const question = rows[index];
  const where = `${filePath}[${index}]${question && question.id ? ` id=${question.id}` : ""}`;

  if (!question || typeof question !== "object") {
    errors.push(`${where} is not an object`);
    continue;
  }

  if (typeof question.id !== "string" || question.id.trim() === "") {
    errors.push(`${where} has an empty id`);
  } else if (seenIds.has(question.id)) {
    errors.push(`${where} duplicate id (first seen at index ${seenIds.get(question.id)})`);
  } else {
    seenIds.set(question.id, index);
  }

  if (typeof question.prompt !== "string" || question.prompt.trim() === "") {
    errors.push(`${where} has an empty prompt`);
  }
  if (typeof question.shortLabel !== "string" || question.shortLabel.trim() === "") {
    errors.push(`${where} has an empty shortLabel`);
  }
  if (typeof question.entityType !== "string" || question.entityType.trim() === "") {
    errors.push(`${where} has an empty entityType`);
  }
  if (typeof question.category !== "string" || question.category.trim() === "") {
    errors.push(`${where} has an empty category`);
  }

  if (typeof question.status !== "string") {
    warnings.push(`${where} has no status (assumed live)`);
  } else if (!VALID_STATUSES.has(question.status)) {
    errors.push(`${where} has invalid status "${question.status}"`);
  }

  if (question.designExample && question.status === "live") {
    errors.push(`${where} is a design example but marked live`);
  }

  if (!Array.isArray(question.answers)) {
    errors.push(`${where} has no answers array`);
    continue;
  }
  if (question.answers.length !== 10) {
    errors.push(`${where} has ${question.answers.length} answers (expected 10)`);
  }

  const tieRows = question.answers.filter((answer) => answer?.cutoffAlternatives !== undefined);
  if (tieRows.length > 1) errors.push(`${where} has multiple cutoff groups`);
  for (const { cutoffAlternatives: extras } of tieRows) {
    if (!Array.isArray(extras) || extras.length === 0 || extras.some((extra) => extra?.cutoffAlternatives !== undefined)) {
      errors.push(`${where} must have one flat, non-empty list of cutoff alternatives`);
    }
  }

  const results = candidates(question);
  if (question.belowCutoff !== undefined) {
    const { entries, zeroLabel } = question.belowCutoff ?? {};
    if (!Array.isArray(entries) || !hasText(zeroLabel) || !hasText(question.answers.at(-1)?.scoreLabel)) {
      errors.push(`${where} needs a cutoff score, a zero label and below-cutoff entries`);
    } else {
      for (const entry of entries) {
        if (!hasText(entry?.scoreLabel) || !hasText(entry?.entityId) || entry.cutoffAlternatives !== undefined) {
          errors.push(`${where} has an invalid below-cutoff entry`);
        }
        results.push(entry);
      }
    }
  }

  const values = new Set();
  const ids = new Set();
  for (const answer of results) {
    if (!answer || typeof answer.value !== "string" || answer.value.trim() === "") {
      errors.push(`${where} contains an empty answer value`);
      continue;
    }
    const value = answer.value.replace(/ı/g, "i").normalize("NFD").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (values.has(value) || (answer.entityId && ids.has(answer.entityId))) {
      errors.push(`${where} contains a duplicate answer: ${answer.value}`);
    }
    values.add(value);
    if (answer.entityId) ids.add(answer.entityId);
  }

  if (question.status === "live") {
    if (typeof question.sourceUrl !== "string" || question.sourceUrl.trim() === "") {
      warnings.push(`${where} is live without a sourceUrl`);
    }
    if (typeof question.note !== "string" || question.note.trim() === "") {
      warnings.push(`${where} is live without a note`);
    }
  }
}

// Duplicate and near-duplicate detection across live questions.
const liveQuestions = rows.filter((question) => question?.status === "live" && Array.isArray(question.answers));
const liveSets = liveQuestions.map((question) => ({
  id: question.id,
  set: new Set(candidates(question).map((answer) => answer?.value)),
}));

const exactDuplicates = [];
for (let i = 0; i < liveSets.length; i += 1) {
  for (let j = i + 1; j < liveSets.length; j += 1) {
    const a = liveSets[i];
    const b = liveSets[j];
    if (a.set.size === b.set.size && [...a.set].every((value) => b.set.has(value))) {
      exactDuplicates.push([a.id, b.id]);
    }
  }
}
for (const [a, b] of exactDuplicates) {
  warnings.push(`live questions "${a}" and "${b}" share the exact same answer set`);
}

const nearDuplicates = [];
for (let i = 0; i < liveSets.length; i += 1) {
  for (let j = i + 1; j < liveSets.length; j += 1) {
    const a = liveSets[i];
    const b = liveSets[j];
    let overlap = 0;
    for (const value of a.set) {
      if (b.set.has(value)) overlap += 1;
    }
    if (overlap >= 8 && !exactDuplicates.some(([x, y]) => x === a.id && y === b.id)) {
      nearDuplicates.push([overlap, a.id, b.id]);
    }
  }
}
nearDuplicates.sort((a, b) => b[0] - a[0]);

const statusCounts = rows.reduce((counts, question) => {
  const status = question && typeof question.status === "string" ? question.status : "live";
  counts[status] = (counts[status] ?? 0) + 1;
  return counts;
}, {});

console.log(`[validate-ilk10] file=${filePath}`);
console.log(
  `[validate-ilk10] questions=${rows.length} live=${statusCounts.live ?? 0} draft=${statusCounts.draft ?? 0} retired=${statusCounts.retired ?? 0}`
);
console.log(
  `[validate-ilk10] exact_live_duplicates=${exactDuplicates.length} near_live_duplicates_8plus=${nearDuplicates.length}`
);
if (nearDuplicates.length > 0) {
  for (const [overlap, a, b] of nearDuplicates.slice(0, maxList)) {
    console.log(`  ~ ${overlap} shared answers: ${a} <> ${b}`);
  }
  if (nearDuplicates.length > maxList) {
    console.log(`  ~ ... ${nearDuplicates.length - maxList} more`);
  }
}

if (warnings.length > 0) {
  console.log(`[validate-ilk10] warnings=${warnings.length}`);
  const warningLimit = 50;
  for (const warning of warnings.slice(0, warningLimit)) {
    console.log(`  - ${warning}`);
  }
  if (warnings.length > warningLimit) {
    console.log(`  - ... ${warnings.length - warningLimit} more`);
  }
}

if (errors.length > 0) {
  console.error(`[validate-ilk10] errors=${errors.length}`);
  for (const error of errors) {
    console.error(`  - ${error}`);
  }
  process.exit(1);
}

console.log("[validate-ilk10] OK");
