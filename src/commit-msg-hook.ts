#!/usr/bin/env node
import escapeStringRegexp from "escape-string-regexp";
import { readFileSync, writeFileSync } from "fs";
import { exit } from "process";
import { getConfig } from "./config";
import { GitError, activeBranchName } from "./git-interop";

enum RegExpFlag {
  IGNORE_CASE = "i",
}

/** Expand tokens from the template only, never from inserted values. */
function formatCommitSubject(
  format: string,
  branchMatches: RegExpMatchArray,
  commitSubject: string,
): string {
  return format.replace(
    /%(?:b(\d+)|m)(?: \| (upper|lower))?/g,
    (token, branchIndex: string | undefined, casing: string | undefined) => {
      let detail = commitSubject;
      if (branchIndex !== undefined) {
        const index = Number(branchIndex);
        // Keep references to non-existent capture groups unchanged.
        if (String(index) !== branchIndex || index >= branchMatches.length) {
          return token;
        }
        detail = branchMatches[index] ?? "";
      }
      if (casing === "upper") {
        return detail.toUpperCase();
      }
      if (casing === "lower") {
        return detail.toLowerCase();
      }
      return detail;
    },
  );
}

/**
 * Prevent commit subjects that are already in the proper format
 * from being formatted again which would duplicate any matched
 * branch details and non formatting token characters in the final commit subject.
 *
 * This allows amending a commit message to work as expected.
 *
 * @param currentCommitSubject
 * @param commitMsgFormat
 * @param branchMatches
 * @returns The current commit subject removed of any formatting that may have already been applied.
 */
function dedupeCurrentCommitSubject(
  currentCommitSubject: string,
  commitMsgFormat: string,
  branchMatches: RegExpMatchArray,
): string {
  const appliedFormatting = formatCommitSubject(
    commitMsgFormat,
    branchMatches,
    "",
  );
  return currentCommitSubject.replace(
    new RegExp(escapeStringRegexp(appliedFormatting), RegExpFlag.IGNORE_CASE),
    "",
  );
}

let branchName: string;
const commitMsgFilePath = process.argv[process.argv.length - 1];
const commitMsgFileLines = readFileSync(commitMsgFilePath)
  .toString()
  .split(/\r?\n/);
const currentCommitSubject = commitMsgFileLines[0];
const hookConfig = getConfig();

if (hookConfig === undefined) {
  exit(0);
}

try {
  branchName = activeBranchName();
} catch (error) {
  if (!(error instanceof GitError)) {
    throw error;
  }
  exit(0);
}

const branchMatches = branchName.match(
  new RegExp(
    hookConfig.extractPattern,
    hookConfig.extractPatternMatchCase ? undefined : RegExpFlag.IGNORE_CASE,
  ),
);

if (!branchMatches) {
  exit(0);
}

const currentCommitSubjectDeduped = dedupeCurrentCommitSubject(
  currentCommitSubject,
  hookConfig.commitMsgFormat,
  branchMatches,
);

const newCommitSubject = formatCommitSubject(
  hookConfig.commitMsgFormat,
  branchMatches,
  currentCommitSubjectDeduped,
);
commitMsgFileLines[0] = newCommitSubject;

writeFileSync(commitMsgFilePath, commitMsgFileLines.join("\n"));
