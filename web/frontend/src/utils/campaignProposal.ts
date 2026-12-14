export const CAMPAIGN_PROPOSAL_LABEL = 'Propuesta de valor en detalle';
export const CAMPAIGN_REWARDS_LABEL = 'Estructura de recompensas';
export const MAX_PROPOSAL_LENGTH = 100_000;

const HEADING = /^ {0,3}#{1,6}[ \t]+/;
const BULLET = /^ {0,3}[-+*][ \t]+/;

export type ProposalFormat = 'bold' | 'heading' | 'bullet';

export function formatProposalSelection(value: string, start: number, end: number, format: ProposalFormat) {
  if (format === 'bold') {
    const selected = value.slice(start, end);
    const wrapped = value.slice(start - 2, start) === '**' && value.slice(end, end + 2) === '**';
    if (wrapped) {
      return { value: value.slice(0, start - 2) + selected + value.slice(end + 2), start: start - 2, end: end - 2 };
    }
    if (!selected) return { value: value.slice(0, start) + '****' + value.slice(end), start: start + 2, end: start + 2 };

    const lines = selected.split('\n');
    const boldLine = /^\*\*(.+)\*\*$/;
    const remove = lines.filter(line => line.trim()).every(line => boldLine.test(line));
    const formatted = lines.map(line => {
      if (!line.trim()) return line;
      return remove ? line.replace(boldLine, '$1') : `**${line}**`;
    }).join('\n');
    return { value: value.slice(0, start) + formatted + value.slice(end), start, end: start + formatted.length };
  }

  const firstLine = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
  const nextBreak = value.indexOf('\n', end > start ? end - 1 : end);
  const lastLine = nextBreak === -1 ? value.length : nextBreak;
  const lines = value.slice(firstLine, lastLine).split('\n');
  const prefix = format === 'heading' ? '## ' : '- ';
  const pattern = format === 'heading' ? HEADING : BULLET;
  const remove = lines.filter(line => line.trim()).every(line => pattern.test(line)) && lines.some(line => pattern.test(line));
  const formatted = lines.map(line => {
    if (!line.trim() && lines.length > 1) return line;
    return remove ? line.replace(pattern, '') : prefix + line.replace(HEADING, '').replace(BULLET, '');
  }).join('\n');
  return {
    value: value.slice(0, firstLine) + formatted + value.slice(lastLine),
    start: start === end ? firstLine + formatted.length : firstLine,
    end: firstLine + formatted.length,
  };
}

type ProposalBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'paragraph' | 'list'; lines: string[] };

export function parseCampaignProposal(value: string): ProposalBlock[] {
  const blocks: ProposalBlock[] = [];
  let current: Extract<ProposalBlock, { lines: string[] }> | undefined;
  for (const line of value.split(/\r?\n/)) {
    if (!line.trim()) {
      current = undefined;
      continue;
    }
    if (HEADING.test(line)) {
      blocks.push({ kind: 'heading', text: line.replace(HEADING, '') });
      current = undefined;
      continue;
    }

    const kind = BULLET.test(line) ? 'list' : 'paragraph';
    if (current?.kind !== kind) {
      current = { kind, lines: [] };
      blocks.push(current);
    }
    current.lines.push(kind === 'list' ? line.replace(BULLET, '') : line);
  }
  return blocks;
}
