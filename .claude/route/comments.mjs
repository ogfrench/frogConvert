import { execFileSync } from 'node:child_process';

const source = /\.(?:js|mjs|cjs|jsx|ts|tsx|css|py)$/;
const exception = /^(?:\/\/\s*(?:@ts-|eslint-|prettier-ignore|biome-ignore|# sourceMappingURL|SPDX-|Copyright\b)|\/\*\s*(?:!|@license|SPDX-|Copyright\b)|\*\s*(?:SPDX-|Copyright\b)|#(?:!|\s*(?:type:|noqa|pragma:|coding[:=]|SPDX-|Copyright\b)))/;

const tracked = /^(?:\/\/|\/\*|#)\s*(?:workaround|hack|todo|fixme)\b.*(?:#\d+|https?:\/\/\S+\/(?:issues|pull)\/\d+)/i;

export function addedCommentViolations(diff) {
  const findings = [];
  let file = '';
  let lineNumber = 0;
  let inHunk = false;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      file = '';
      inHunk = false;
    } else if (line.startsWith('+++ b/')) {
      file = line.slice(6);
    } else if (line.startsWith('@@')) {
      lineNumber = Number(/\+(\d+)/.exec(line)?.[1] || 0);
      inHunk = true;
    } else if (inHunk && line.startsWith('+') && !line.startsWith('+++')) {
      const added = line.slice(1).trimStart();
      const comment = /^(?:\/\/|\/\*|\*\s)/.test(added) || (file.endsWith('.py') && /^#/.test(added));
      if (source.test(file) && comment && !exception.test(added) && !tracked.test(added)) findings.push(`${file}:${lineNumber}`);
      lineNumber += 1;
    } else if (inHunk && line.startsWith(' ')) {
      lineNumber += 1;
    }
  }
  return findings;
}

export function reportCommentFindings(findings, advisory = false, log = console.error) {
  if (!findings.length) return 0;
  const message = `Review added source comments: ${findings.join(', ')}. Keep only comments that carry indispensable constraints or directives.`;
  log(advisory ? `::warning::${message}` : message);
  return advisory ? 0 : 1;
}

export function runCli(argv) {
  const [base, head, mode] = argv;
  if (!/^[a-f0-9]{40}$/.test(base || '') || !/^[a-f0-9]{40}$/.test(head || '') || (mode && mode !== '--advisory')) {
    console.error('Usage: node scripts/check-added-comments.mjs BASE_SHA HEAD_SHA [--advisory]');
    return 2;
  }
  const diff = execFileSync('git', ['diff', '--no-ext-diff', '--unified=0', base, head, '--'], { encoding: 'utf8', maxBuffer: 16 << 20 });
  return reportCommentFindings(addedCommentViolations(diff), mode === '--advisory');
}

const groups = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
const adrPath = /(?:^|\/)(?:docs\/)?(?:adr|adrs|decisions)\/[^/]+\.md$/i;

export function newDependencies(before, after) {
  const names = (json) => new Set(groups.flatMap((g) => Object.keys(json?.[g] ?? {})));
  const had = names(before);
  return [...names(after)].filter((n) => !had.has(n));
}

export function hasAdr(paths) {
  return paths.some((p) => adrPath.test(p));
}
