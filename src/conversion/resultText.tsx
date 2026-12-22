import type { ReactNode } from "react";
import type { QualityPreset } from "../core/FormatHandler/FormatHandler.ts";
import { CONVERT_QUALITY_CHOICES } from "../components/store/store.ts";
import { shortenFileName } from "../components/utils/index.ts";

/**
 * The one sentence the success modal says about what just happened.
 *
 * Pulled out of the click handler so it can be read and tested on its own -
 * the handler around it needs a format graph, live handlers and a popup to
 * reach this point, which is why the copy went unverified for so long.
 */
export function conversionResultText(opts: {
    /** Files the user dropped. */
    fileCount: number;
    /** Files produced. Not always the same number. */
    outCount: number;
    firstInputName: string;
    /** Target format, upper-cased. */
    format: string;
    /** "converted" / "compressed", from the active mode. */
    verb: string;
    /** Level the route ran at, Automatic already resolved. Null when none ran. */
    applied: QualityPreset | null;
    /** What the *setting* says, so Automatic can be named as Automatic. */
    requested: string;
    /**
     * Whether the target format's engine reads the quality argument at all.
     * False for containers like ZIP and for the ~35 handlers that ignore it.
     * Defaults to true so existing callers keep their behaviour.
     */
    qualityApplies?: boolean;
}): ReactNode {
    const { fileCount, outCount, firstInputName, verb, applied, requested } = opts;
    const qualityApplies = opts.qualityApplies ?? true;
    const fmt = opts.format;
    const first = <b>{shortenFileName(firstInputName, 32)}</b>;

    // How many went in, and how many came out.
    //
    // These are not always the same number, and this used to report the output
    // count as though it were the input one - so a single 3-page PDF converted
    // to EPS, which the format requires to be one file per page, announced
    // "3 files converted". The user converted one. Where they differ, say
    // both: the second number is the surprising one, and is the whole reason
    // this release had to document the behaviour.
    let text: ReactNode;
    if (outCount > fileCount) {
        const subject = fileCount === 1 ? first : `${fileCount} files`;
        text = <>{subject} became <b>{`${outCount} ${fmt} files`}</b>, one per page, zipped up and ready to download.</>;
    } else if (outCount > 1) {
        text = <>{`${outCount} files ${verb} to `}<b>{fmt}</b> and zipped up, ready to download.</>;
    } else {
        text = <>{first}{` has been ${verb} to `}<b>{fmt}</b> and is ready to download.</>;
    }

    // One clause when the conversion also compressed, and nothing at all when
    // it did not.
    //
    // The Converter defaults to Original quality, so reaching this at any
    // other level means the user went to the settings menu and asked for it.
    // Confirming it was honoured is the least the modal can do; until now the
    // only evidence was the file size, on the one operation where the format
    // change moves that anyway.
    //
    // It names the level rather than a saving, deliberately. A PNG -> JPG is
    // smaller because it is a JPEG, and crediting that to the compression dial
    // would be a number the app cannot stand behind. The level is a fact about
    // what was asked for and done. Automatic is named by the tier it resolved
    // to *and* as Automatic, since "Balanced" alone would look like a setting
    // the user never chose.
    if (applied && applied !== "lossless") {
        // Label from the shared menu, so the modal cannot call a level
        // something the settings menu does not.
        const label = CONVERT_QUALITY_CHOICES.find(c => c.value === applied)?.label ?? applied;
        const suffix = requested === "auto" ? " (Automatic)" : "";
        return <>{text} Compressed at <b>{label}</b>{suffix}.</>;
    }
    if (!qualityApplies && requested !== "lossless") {
        // The user went to the settings menu, chose a level, and it did
        // nothing - because this target has no quality knob to turn. Saying so
        // costs one clause and answers the question they are about to ask,
        // which is why the file did not get smaller. Naming the format matters:
        // "doesn't apply here" invites "where does it apply, then?".
        // Pluralised rather than written "file(s) was/were": the whole point of
        // this sentence is to be read without decoding.
        const subject = outCount === 1 ? "file was" : "files were";
        return <>{text} Compression is not available for <b>{fmt}</b>{` files, so the converted ${subject} not compressed.`}</>;
    }
    return text;
}
