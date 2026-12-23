/** The content of the generated landing pages. Rendered at build time only. */
import { Fragment } from "react";
import { Faq, type Question } from "./templates.tsx";

const upper = (s: string) => s[0].toUpperCase() + s.slice(1);

export function PairBody(p: {
  from: string; to: string; fromTitle: string; toTitle: string; summary: string; caveat?: string;
  engine: string; namedEngine?: { label: string; wasm: boolean }; hops: number;
  fromMime?: string; toMime?: string; fromBlurb: string; toBlurb: string; questions: Question[];
}) {
  const about = (token: string, name: string, blurb: string) => (
    <>
      <h3>{name}</h3>
      <p>{blurb} <a href={`/formats/${token}/`}>More about {name} files</a>.</p>
    </>
  );
  return (
    <>
      <h1>Convert {p.fromTitle} to {p.toTitle}</h1>
      <p className="lede">{p.summary}</p>
      <a className="cta" href={`/convert?from=${p.from}&to=${p.to}`}>Convert {p.fromTitle} to {p.toTitle} &rarr;</a>

      <div className="card">
        <dl className="facts">
          <dt>Runs on</dt><dd>{p.engine}</dd>
          <dt>Steps</dt><dd>{p.hops === 1 ? "Direct, a single conversion" : `${p.hops} steps, chained automatically`}</dd>
          <dt>Input</dt><dd><code>.{p.from}</code>{p.fromMime !== undefined && ` \u00b7 ${p.fromMime}`}</dd>
          <dt>Output</dt><dd><code>.{p.to}</code>{p.toMime !== undefined && ` \u00b7 ${p.toMime}`}</dd>
          <dt>Uploads</dt><dd>None. The file never leaves your device.</dd>
        </dl>
      </div>

      {p.caveat && <><h2>What to expect</h2><p>{p.caveat}</p></>}

      <h2>Why convert {p.fromTitle} without uploading</h2>
      <p>Most online converters take your file, send it to their servers, convert it there and hand back a download link. That means your document sits on someone else's disk, subject to their retention policy and their breaches. It also means you cannot use them offline, and cannot use them at all for anything confidential.</p>
      <p>{`frogConvert does the conversion in the page itself, with ${p.namedEngine ? p.namedEngine.label : "the conversion engines"}${p.namedEngine && !p.namedEngine.wasm ? "" : " compiled to WebAssembly"}. There is no upload step because there is no server. You can disconnect from the network and it still works.`}</p>

      <h2>About the formats</h2>
      {about(p.from, p.fromTitle, p.fromBlurb)}
      {about(p.to, p.toTitle, p.toBlurb)}

      <Faq items={p.questions} />
    </>
  );
}

type Pair = { from: string; to: string };

export function HubBody(p: {
  name: string; blurb: string; extension: string; mime: string; category: string;
  readable: boolean; writable: boolean; readers: string[]; writers: string[];
  outbound: Pair[]; inbound: Pair[]; title: (token: string) => string; questions: Question[];
}) {
  const via = (engines: string[]) => `Yes${engines.length ? `, via ${engines.join(", ")}` : ""}`;
  const list = (heading: string, pairs: Pair[]) => pairs.length > 0 && (
    <>
      <h2>{heading}</h2>
      <ul className="grid">
        {pairs.map(x => (
          <li key={`${x.from}-${x.to}`}><a href={`/convert/${x.from}-to-${x.to}/`}>{p.title(x.from)} to {p.title(x.to)}</a></li>
        ))}
      </ul>
    </>
  );
  return (
    <>
      <h1>{p.name} files</h1>
      <p className="lede">{p.blurb}</p>

      <div className="card">
        <dl className="facts">
          <dt>Extension</dt><dd><code>.{p.extension}</code></dd>
          <dt>MIME type</dt><dd><code>{p.mime}</code></dd>
          <dt>Category</dt><dd>{p.category}</dd>
          <dt>Can convert from</dt><dd>{p.readable ? via(p.readers) : "No"}</dd>
          <dt>Can convert to</dt><dd>{p.writable ? via(p.writers) : "No, this format is read-only"}</dd>
        </dl>
      </div>

      {list(`Convert ${p.name} to another format`, p.outbound)}
      {list(`Convert another format to ${p.name}`, p.inbound)}

      <h2>Converting {p.name} files privately</h2>
      <p>frogConvert runs the conversion engines in your browser as WebAssembly, so a {p.name} file is read, converted and saved without ever being sent anywhere. That matters most for the files people are least willing to upload: contracts, medical records, unreleased work, anything under an NDA.</p>
      <p>It also means the converter works offline. Once the page has loaded, you can turn off the network and keep converting.</p>

      <Faq items={p.questions} />
    </>
  );
}

export function FormatsIndexBody({ sections }: {
  sections: { category: string; formats: { token: string; title: string }[] }[];
}) {
  return (
    <>
      <h1>Supported file formats</h1>
      <p className="lede">frogConvert reads and writes hundreds of formats, all converted in your browser with no upload. These are the ones people ask for most; the converter itself handles many more.</p>
      <p><a className="cta" href="/convert">Open the converter &rarr;</a></p>

      <h2>How to read this list</h2>
      <p>Each format has its own page listing what it can be converted to, what it can be converted from, and which engine does the work. The engines are FFmpeg for audio and video, ImageMagick for images, Ghostscript for PostScript and PDF, and Pandoc for documents and markup, all compiled to WebAssembly and running in the page rather than on a server.</p>
      <p>A pair does not need a direct converter to work. The router treats the formats as a graph and finds the shortest chain between them, so a conversion with no single tool behind it still runs, one step at a time, without asking you to stage the intermediate files yourself.</p>
      <p>Some formats can be read but not written, because no engine here produces them. HEIC is the common example: an iPhone photo converts to JPEG or PNG, and nothing converts back to HEIC. Where that is true the format page says so rather than offering a conversion that would fail.</p>

      {sections.map(s => (
        <Fragment key={s.category}>
          <h2>{upper(s.category)}</h2>
          <ul className="grid">
            {s.formats.map(f => <li key={f.token}><a href={`/formats/${f.token}/`}>{f.title}</a></li>)}
          </ul>
        </Fragment>
      ))}
    </>
  );
}
