import type { LiveEvent } from './protocol/events';

type ResponseEvent = Extract<LiveEvent, { type: 'response.event' }>;

const MAX_LENGTH = 4000;

export class ExpertAnalysis {
  private requestId = '';
  text = '';
  pending = false;
  sources: { title: string; url: string }[] = [];

  clear() {
    this.requestId = '';
    this.pending = false;
    this.text = '';
    this.sources = [];
  }

  begin(id: string) {
    this.clear();
    this.requestId = id;
    this.pending = true;
  }

  update({ delegation_id: id, event }: ResponseEvent) {
    if (!this.requestId) this.requestId = id;
    if (this.requestId !== id) return;
    switch (event.type) {
      case 'response.created':
        this.pending = true;
        break;
      case 'response.output_text.delta':
        this.text = (this.text + event.delta).slice(0, MAX_LENGTH);
        break;
      case 'response.output_item.done':
        if (event.item.type !== 'message') return;
        for (const part of event.item.content ?? []) {
          if (part.type !== 'output_text') continue;
          if (!this.text) this.text = part.text.slice(0, MAX_LENGTH);
          for (const citation of part.annotations ?? []) {
            if (citation.type === 'url_citation' && citation.url)
              this.addSource(citation.url, citation.title);
          }
        }
        break;
      case 'response.completed':
        this.pending = false;
        break;
      default:
        this.pending = false;
        this.text = 'Дополнительный разбор не завершён.';
    }
  }

  private addSource(url: string, title?: string) {
    if (
      !url.startsWith('https://') ||
      !URL.canParse(url) ||
      this.sources.some((source) => source.url === url)
    )
      return;
    this.sources.push({ title: title || new URL(url).hostname, url });
  }
}
