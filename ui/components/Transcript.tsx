import {
  ArrowDown,
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  FileText,
  MessageSquare,
  Mic,
  TriangleAlert,
} from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type Line, labels, type Tip } from '../types';
import { Icon, ToolButton } from './controls';

function CopyLine({ text }: { text: string }) {
  const [state, setState] = useState<'ready' | 'copied' | 'failed'>('ready');
  useEffect(() => {
    if (state === 'ready') return;
    const timeout = window.setTimeout(() => setState('ready'), 1400);
    return () => window.clearTimeout(timeout);
  }, [state]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
  }
  return (
    <ToolButton
      className="tiny"
      title={
        state === 'failed'
          ? 'Нет доступа к буферу обмена'
          : state === 'copied'
            ? 'Скопировано'
            : 'Скопировать'
      }
      onClick={copy}
    >
      {state === 'copied' ? <Check /> : state === 'failed' ? <TriangleAlert /> : <Copy />}
    </ToolButton>
  );
}

function Spoken({ text }: { text: string }) {
  const paragraphs: { text: string; offset: number }[] = [];
  let offset = 0;
  for (const sentence of text.split(/(?<=[а-яёA-Za-z][.!?])\s+(?=[А-ЯЁA-Z])/u)) {
    const last = paragraphs.at(-1);
    if (!last || last.text.length >= 132) paragraphs.push({ text: sentence, offset });
    else last.text += ` ${sentence}`;
    offset += sentence.length + 1;
  }
  return (
    <>
      {paragraphs.map((part) => (
        <span className="spoken" key={part.offset}>
          {part.text}
        </span>
      ))}
    </>
  );
}

function Sources({ tip, mini }: { tip: Tip; mini: boolean }) {
  return (
    <details>
      <summary>
        <FileText size={14} />
        {tip.title}
        <ChevronDown size={14} />
      </summary>
      <div className="unfold">
        {tip.points.map((point) => (
          <p key={point}>{point}</p>
        ))}
        {tip.docs?.map((doc) => (
          <div key={doc.title} className="source">
            <b>Справка 1С · {doc.title}</b>
            <p>{doc.summary}</p>
            {doc.syntax && <code>{doc.syntax}</code>}
          </div>
        ))}
        {!mini &&
          tip.links.map((link) => (
            <button
              type="button"
              key={link.url}
              className="link"
              onClick={() => window.desktop.visit(link.url)}
            >
              {link.title}
              <ArrowUpRight size={13} />
            </button>
          ))}
      </div>
    </details>
  );
}

const Entry = memo(function Entry({ line, mini }: { line: Line; mini: boolean }) {
  const { who, text, tip, time, draft } = line;
  const assistant = who === 'assistant';
  const author = draft
    ? 'Черновик · проверить'
    : assistant && tip?.kind === 'fact'
      ? 'Из профиля'
      : labels[who];
  return (
    <article className={`entry ${who}`}>
      <div className="author">
        {assistant ? (
          <Icon size={mini ? 16 : 21} />
        ) : who === 'me' ? (
          <Mic size={14} />
        ) : (
          <MessageSquare size={14} />
        )}
        <b>{author}</b>
        <time>{time}</time>
        {!mini && text && <CopyLine text={text} />}
      </div>
      <div className="what">
        {text ? (
          assistant ? (
            <Spoken text={text} />
          ) : (
            text
          )
        ) : (
          <span className="throb">Обдумываю вопрос…</span>
        )}
      </div>
      {tip && (tip.points.length > 0 || tip.docs?.length > 0) && <Sources tip={tip} mini={mini} />}
    </article>
  );
});

interface TranscriptProps {
  lines: Line[];
  mini?: boolean;
  thinking?: boolean;
}

export const Lines = memo(function Lines({
  lines,
  mini = false,
  thinking = false,
}: TranscriptProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [pinned, setPinned] = useState(true);
  function follow(next: boolean) {
    following.current = next;
    setPinned(next);
  }
  function jump() {
    const element = scroller.current;
    if (element) element.scrollTop = element.scrollHeight;
    follow(true);
  }
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const resize = new ResizeObserver(() => {
      if (following.current) element.scrollTop = element.scrollHeight;
    });
    resize.observe(element);
    if (element.firstElementChild) resize.observe(element.firstElementChild);
    element.scrollTop = element.scrollHeight;
    return () => resize.disconnect();
  }, []);
  const occurrences = new Map<string, number>();
  return (
    <div className="transcript">
      <div
        ref={scroller}
        className={`lines${mini ? ' little' : ''}`}
        onScroll={(event) => {
          const element = event.currentTarget;
          follow(element.scrollTop + element.clientHeight >= element.scrollHeight - 32);
        }}
      >
        <div className="line-list" role="log" aria-label="Расшифровка и подсказки" aria-live="off">
          {lines.map((line) => {
            const key = [line.time, line.who, line.start, line.turn].join('-');
            const occurrence = occurrences.get(key) ?? 0;
            occurrences.set(key, occurrence + 1);
            return <Entry key={`${key}-${occurrence}`} line={line} mini={mini} />;
          })}
          {thinking && lines.at(-1)?.text && <span className="dim throb">Дополняю ответ…</span>}
        </div>
      </div>
      {!pinned && (
        <button type="button" className="latest" onClick={jump}>
          <ArrowDown />К последней реплике
        </button>
      )}
    </div>
  );
});
