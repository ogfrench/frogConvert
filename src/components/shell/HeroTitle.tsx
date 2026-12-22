/** A page heading whose words arrive one after another; `label` is what is read out. */
export function HeroTitle({ id, words, label = words, hidden }: { id: string; words: string; label?: string; hidden?: boolean }) {
    return (
        <h1 id={id} className="page-title" aria-label={label} style={hidden ? { display: "none" } : undefined}>
            {words.split(" ").flatMap((word, i) => [
                " ",
                <span key={i} className="word-entrance" style={{ animationDelay: `${(i + 2) / 20}s` }} aria-hidden="true">{word}</span>,
            ])}
        </h1>
    );
}
