import { parseCampaignProposal } from '../utils/campaignProposal';

function boldText(text: string) {
  return text.split(/\*\*([^*\n]+)\*\*/).map((part, index) =>
    index % 2 === 0 ? part : <strong key={index}>{part}</strong>,
  );
}

export function CampaignProposal({
  value,
  className = '',
  headingTag: Heading = 'h4',
}: { value: string; className?: string; headingTag?: 'h3' | 'h4' }) {
  return (
    <div className={`space-y-3 wrap-anywhere ${className}`}>
      {parseCampaignProposal(value).map((block, index) => {
        if (block.kind === 'heading') {
          return <Heading key={index} className="font-bold text-slate-900">{boldText(block.text)}</Heading>;
        }
        if (block.kind === 'list') {
          return (
            <ul key={index} className="list-disc space-y-1 pl-5">
              {block.lines.map((line, item) => <li key={item}>{boldText(line)}</li>)}
            </ul>
          );
        }
        return <p key={index} className="whitespace-pre-wrap">{boldText(block.lines.join('\n'))}</p>;
      })}
    </div>
  );
}
